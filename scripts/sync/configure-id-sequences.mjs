import 'dotenv/config';
import { Pool } from 'pg';
import { pathToFileURL } from 'node:url';
import { nextSequenceValue, quoteIdentifier } from './sequence-slot.mjs';

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function requiredSetting(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required.`);
  return value;
}

function configuredSlot(name) {
  const value = requiredSetting(name);
  if (value !== '0' && value !== '1') throw new Error(`${name} must be 0 or 1.`);
  return Number(value);
}

function createPool() {
  const host = requiredSetting('DB_HOST');
  const user = requiredSetting('DB_USER');
  const password = requiredSetting('DB_PASSWORD');
  const database = requiredSetting('DB_NAME');
  const port = Number(requiredSetting('DB_PORT'));
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('DB_PORT is invalid.');
  return new Pool({ host, user, password, database, port, max: 1 });
}

export async function configureIdSequences() {
  const nodeId = requiredSetting('SYNC_NODE_ID').toLowerCase();
  const nodeName = (process.env.SYNC_NODE_NAME || 'node').trim().slice(0, 80);
  const nodeSlot = configuredSlot('SYNC_NODE_SLOT');
  const peerId = requiredSetting('SYNC_PEER_NODE_ID').toLowerCase();
  const peerSlot = configuredSlot('SYNC_PEER_NODE_SLOT');
  if (!uuidPattern.test(nodeId) || !uuidPattern.test(peerId) || nodeId === peerId) {
    throw new Error('SYNC_NODE_ID and SYNC_PEER_NODE_ID must be distinct UUIDs.');
  }
  if (nodeSlot === peerSlot) throw new Error('The peer nodes must use different sequence slots.');

  const pool = createPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1::bigint)', ['708394521114']);
    const saved = await client.query(
      `SELECT node_id, node_slot
       FROM sync_node_sequence_allocations
       WHERE singleton_key = 1
       FOR UPDATE`
    );
    const hasAllocation = saved.rows.length > 0;
    if (hasAllocation) {
      const allocation = saved.rows[0];
      if (allocation.node_id !== nodeId || allocation.node_slot !== nodeSlot) {
        throw new Error('This database already has a different node ID or sequence slot.');
      }
    }

    await client.query(
      `INSERT INTO sync_nodes (node_id, node_name, is_local, node_slot)
       VALUES ($1, $2, true, $3)
       ON CONFLICT (node_id) DO NOTHING`,
      [nodeId, nodeName, nodeSlot]
    );
    const localNode = await client.query(
      'SELECT is_local, node_slot FROM sync_nodes WHERE node_id = $1 FOR UPDATE',
      [nodeId]
    );
    if (localNode.rows[0]?.is_local !== true || localNode.rows[0]?.node_slot !== nodeSlot) {
      throw new Error('SYNC_NODE_ID is already registered as a peer node.');
    }

    const sequences = await client.query(
      `SELECT sequence_namespace.nspname AS sequence_schema,
         sequence_relation.relname AS sequence_name,
         table_namespace.nspname AS table_schema,
         table_relation.relname AS table_name,
         table_column.attname AS column_name,
         sequence_definition.seqmin::text AS minimum_value,
         sequence_definition.seqmax::text AS maximum_value
       FROM pg_catalog.pg_class AS sequence_relation
       JOIN pg_catalog.pg_namespace AS sequence_namespace
         ON sequence_namespace.oid = sequence_relation.relnamespace
       JOIN pg_catalog.pg_sequence AS sequence_definition
         ON sequence_definition.seqrelid = sequence_relation.oid
       JOIN pg_catalog.pg_depend AS dependency
         ON dependency.classid = 'pg_catalog.pg_class'::regclass
         AND dependency.objid = sequence_relation.oid
         AND dependency.refclassid = 'pg_catalog.pg_class'::regclass
         AND dependency.deptype IN ('a', 'i')
       JOIN pg_catalog.pg_class AS table_relation
         ON table_relation.oid = dependency.refobjid
       JOIN pg_catalog.pg_namespace AS table_namespace
         ON table_namespace.oid = table_relation.relnamespace
       JOIN pg_catalog.pg_attribute AS table_column
         ON table_column.attrelid = table_relation.oid
         AND table_column.attnum = dependency.refobjsubid
       WHERE sequence_relation.relkind = 'S'
         AND table_relation.relkind IN ('r', 'p')
         AND table_namespace.nspname = 'public'
         AND NOT table_column.attisdropped
       ORDER BY sequence_namespace.nspname, sequence_relation.relname`
    );

    let newlyConfigured = 0;
    for (const sequence of sequences.rows) {
      const sequenceName = `${sequence.sequence_schema}.${sequence.sequence_name}`;
      const savedSequence = await client.query(
        `SELECT node_id, node_slot
         FROM sync_node_sequence_state
         WHERE sequence_name = $1
         FOR UPDATE`,
        [sequenceName]
      );
      if (savedSequence.rows.length > 0) {
        if (
          savedSequence.rows[0].node_id !== nodeId ||
          savedSequence.rows[0].node_slot !== nodeSlot
        ) {
          throw new Error(`Sequence ${sequenceName} is allocated to another node or slot.`);
        }
        continue;
      }

      const qualifiedSequence = `${quoteIdentifier(sequence.sequence_schema)}.${quoteIdentifier(sequence.sequence_name)}`;
      const qualifiedTable = `${quoteIdentifier(sequence.table_schema)}.${quoteIdentifier(sequence.table_name)}`;
      const maximum = await client.query(
        `SELECT max(${quoteIdentifier(sequence.column_name)})::text AS current_maximum FROM ${qualifiedTable}`
      );
      const state = await client.query(`SELECT last_value::text AS last_value, is_called FROM ${qualifiedSequence}`);
      const nextValue = nextSequenceValue({
        currentMaximum: maximum.rows[0].current_maximum,
        lastValue: state.rows[0].last_value,
        wasCalled: state.rows[0].is_called,
        minimumValue: sequence.minimum_value,
        maximumValue: sequence.maximum_value,
        slot: nodeSlot
      });
      await client.query(`ALTER SEQUENCE ${qualifiedSequence} INCREMENT BY 2`);
      await client.query('SELECT pg_catalog.setval($1::regclass, $2::bigint, false)', [
        `${quoteIdentifier(sequence.sequence_schema)}.${quoteIdentifier(sequence.sequence_name)}`,
        nextValue
      ]);
      await client.query(
        `INSERT INTO sync_node_sequence_state (sequence_name, node_id, node_slot)
         VALUES ($1, $2, $3)`,
        [sequenceName, nodeId, nodeSlot]
      );
      newlyConfigured += 1;
    }

    if (!hasAllocation) {
      await client.query(
        `INSERT INTO sync_node_sequence_allocations (singleton_key, node_id, node_slot)
         VALUES (1, $1, $2)`,
        [nodeId, nodeSlot]
      );
    }
    await client.query('COMMIT');
    console.log(`Configured ${newlyConfigured} new sequences for node slot ${nodeSlot}.`);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  configureIdSequences().catch(error => {
    console.error('[Sync sequence configuration]', error instanceof Error ? error.message : 'Unknown error');
    process.exitCode = 1;
  });
}