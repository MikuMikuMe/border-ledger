CREATE TABLE category_tree_state (
  ledger_id TEXT PRIMARY KEY REFERENCES ledgers(id),
  version TEXT NOT NULL DEFAULT '0'
);

CREATE TABLE category_layout (
  ledger_id TEXT NOT NULL REFERENCES ledgers(id),
  name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 120),
  name_key TEXT NOT NULL,
  parent TEXT,
  position INTEGER CHECK(position IS NULL OR position >= 0),
  archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1)),
  removal_token TEXT,
  inherited_removed_from TEXT,
  PRIMARY KEY(ledger_id,name),
  CHECK(parent IS NULL OR parent<>name)
);
CREATE INDEX category_layout_parent_order_idx ON category_layout(ledger_id,parent,position,name);
