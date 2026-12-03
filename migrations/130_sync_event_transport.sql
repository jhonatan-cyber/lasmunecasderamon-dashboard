CREATE TABLE sync_nodes (
  node_id uuid PRIMARY KEY,
  node_name varchar(80) NOT NULL,
  is_local boolean NOT NULL DEFAULT false,
  node_slot smallint NOT NULL CHECK (node_slot IN (0, 1)),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz
);

CREATE UNIQUE INDEX sync_nodes_single_local
  ON sync_nodes (is_local)
  WHERE is_local;

CREATE TABLE sync_node_sequence_allocations (
  singleton_key smallint PRIMARY KEY DEFAULT 1 CHECK (singleton_key = 1),
  node_id uuid NOT NULL UNIQUE REFERENCES sync_nodes (node_id),
  node_slot smallint NOT NULL CHECK (node_slot IN (0, 1)),
  configured_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sync_outbox (
  local_sequence bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id uuid NOT NULL UNIQUE,
  origin_node_id uuid NOT NULL REFERENCES sync_nodes (node_id),
  entity_type varchar(80) NOT NULL,
  entity_id varchar(160) NOT NULL,
  operation varchar(16) NOT NULL CHECK (operation IN ('create', 'update', 'delete')),
  schema_version integer NOT NULL CHECK (schema_version > 0),
  occurred_at timestamptz NOT NULL,
  device_date date NOT NULL,
  idempotency_key varchar(160) NOT NULL,
  base_version varchar(512),
  event_payload jsonb NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'acknowledged', 'conflict')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_attempt_at timestamptz,
  acknowledged_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sync_outbox_origin_idempotency UNIQUE (origin_node_id, idempotency_key)
);

CREATE INDEX sync_outbox_pending_sequence
  ON sync_outbox (local_sequence)
  WHERE status = 'pending';

CREATE TABLE sync_inbox (
  event_id uuid PRIMARY KEY,
  origin_node_id uuid NOT NULL REFERENCES sync_nodes (node_id),
  source_sequence bigint NOT NULL CHECK (source_sequence > 0),
  entity_type varchar(80) NOT NULL,
  entity_id varchar(160) NOT NULL,
  operation varchar(16) NOT NULL CHECK (operation IN ('create', 'update', 'delete')),
  schema_version integer NOT NULL CHECK (schema_version > 0),
  occurred_at timestamptz NOT NULL,
  device_date date NOT NULL,
  idempotency_key varchar(160) NOT NULL,
  base_version varchar(512),
  event_payload jsonb NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'received'
    CHECK (status IN ('received', 'applied', 'conflict')),
  received_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sync_inbox_origin_sequence UNIQUE (origin_node_id, source_sequence),
  CONSTRAINT sync_inbox_origin_idempotency UNIQUE (origin_node_id, idempotency_key)
);

CREATE INDEX sync_inbox_pending_received
  ON sync_inbox (received_at, event_id)
  WHERE status = 'received';

CREATE TABLE sync_conflicts (
  conflict_id uuid PRIMARY KEY,
  conflict_type varchar(64) NOT NULL,
  entity_type varchar(80) NOT NULL,
  entity_id varchar(160) NOT NULL,
  event_a_id uuid NOT NULL,
  event_b_id uuid NOT NULL,
  payload_a jsonb NOT NULL,
  payload_b jsonb NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  resolved_by varchar(36),
  resolution jsonb
);

CREATE INDEX sync_conflicts_open_created
  ON sync_conflicts (created_at, conflict_id)
  WHERE status = 'open';

CREATE UNIQUE INDEX sync_conflicts_event_pair
  ON sync_conflicts (conflict_type, event_a_id, event_b_id);

CREATE TABLE sync_peer_cursors (
  peer_node_id uuid PRIMARY KEY REFERENCES sync_nodes (node_id),
  acknowledged_sequence bigint NOT NULL DEFAULT 0 CHECK (acknowledged_sequence >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);