CREATE UNIQUE INDEX IF NOT EXISTS sync_nodes_unique_slot ON sync_nodes (node_slot);

CREATE TABLE sync_node_sequence_state (
  sequence_name text PRIMARY KEY,
  node_id uuid NOT NULL REFERENCES sync_nodes (node_id),
  node_slot smallint NOT NULL CHECK (node_slot IN (0, 1)),
  configured_at timestamptz NOT NULL DEFAULT now()
);