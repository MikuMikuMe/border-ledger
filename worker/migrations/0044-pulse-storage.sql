CREATE TABLE category_identities (
  ledger_id TEXT NOT NULL REFERENCES ledgers(id) ON DELETE CASCADE,
  category_id TEXT NOT NULL CHECK(length(category_id) BETWEEN 1 AND 64),
  name TEXT CHECK(name IS NULL OR length(trim(name)) BETWEEN 1 AND 120),
  backfill_version INTEGER NOT NULL CHECK(backfill_version=1),
  PRIMARY KEY(ledger_id,category_id),
  UNIQUE(ledger_id,name)
);

-- A prior Worker can redirect a label without moving its ID. Detach it, never transfer the icon by name.
CREATE TRIGGER category_identity_redirect AFTER INSERT ON category_aliases
BEGIN UPDATE category_identities SET name=NULL WHERE ledger_id=NEW.ledger_id AND name=NEW.name; END;
CREATE TRIGGER category_identity_redirect_update AFTER UPDATE OF name,target ON category_aliases
BEGIN UPDATE category_identities SET name=NULL WHERE ledger_id=NEW.ledger_id AND name=NEW.name; END;

-- Legacy creation materializes existing layout first. A new row without layout may reuse a vanished import label.
CREATE TRIGGER category_identity_fresh_create AFTER INSERT ON categories
WHEN NOT EXISTS (SELECT 1 FROM category_layout WHERE ledger_id=NEW.ledger_id AND name=NEW.name)
BEGIN UPDATE category_identities SET name=NULL WHERE ledger_id=NEW.ledger_id AND name=NEW.name; END;

CREATE TABLE category_icon_assets (
  ledger_id TEXT NOT NULL,
  category_id TEXT NOT NULL,
  asset_id TEXT NOT NULL CHECK(length(asset_id) BETWEEN 1 AND 64),
  side INTEGER NOT NULL CHECK(typeof(side)='integer' AND side BETWEEN 1 AND 256),
  alpha_mask BLOB NOT NULL CHECK(typeof(alpha_mask)='blob' AND length(alpha_mask)=side*side),
  PRIMARY KEY(ledger_id,category_id,asset_id),
  FOREIGN KEY(ledger_id,category_id) REFERENCES category_identities(ledger_id,category_id) ON DELETE CASCADE
);

CREATE TABLE category_icons (
  ledger_id TEXT NOT NULL,
  category_id TEXT NOT NULL,
  fallback_key TEXT NOT NULL CHECK(length(fallback_key) BETWEEN 1 AND 64 AND fallback_key NOT GLOB '*[^a-z0-9_-]*'),
  choice TEXT NOT NULL CHECK(choice IN ('manual','suggested','custom')),
  asset_id TEXT CHECK(length(asset_id) BETWEEN 1 AND 64),
  revision INTEGER NOT NULL CHECK(typeof(revision)='integer' AND revision BETWEEN 1 AND 9007199254740991),
  PRIMARY KEY(ledger_id,category_id),
  FOREIGN KEY(ledger_id,category_id) REFERENCES category_identities(ledger_id,category_id) ON DELETE CASCADE,
  FOREIGN KEY(ledger_id,category_id,asset_id) REFERENCES category_icon_assets(ledger_id,category_id,asset_id),
  CHECK((choice='custom')=(asset_id IS NOT NULL))
);

CREATE UNIQUE INDEX ledgers_owner_pair_idx ON ledgers(id,user_id);

CREATE TABLE pulse_settings (
  ledger_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  default_screen TEXT NOT NULL DEFAULT 'chart' CHECK(default_screen IN ('chart','quick_look')),
  learning_paused INTEGER NOT NULL DEFAULT 1 CHECK(learning_paused IN (0,1)),
  reminders_disabled INTEGER NOT NULL DEFAULT 1 CHECK(reminders_disabled IN (0,1)),
  forget_generation INTEGER NOT NULL DEFAULT 0 CHECK(typeof(forget_generation)='integer' AND forget_generation BETWEEN 0 AND 9007199254740991),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(typeof(revision)='integer' AND revision BETWEEN 1 AND 9007199254740991),
  PRIMARY KEY(ledger_id,user_id),
  FOREIGN KEY(ledger_id,user_id) REFERENCES ledgers(id,user_id) ON DELETE CASCADE
);

CREATE TABLE pulse_memory (
  ledger_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  item_id TEXT NOT NULL CHECK(length(item_id) BETWEEN 1 AND 64),
  kind TEXT NOT NULL CHECK(kind IN ('preference','question')),
  origin TEXT NOT NULL CHECK(origin IN ('explicit','approved')),
  value_json TEXT NOT NULL CHECK(length(value_json) BETWEEN 2 AND 1024 AND json_type(value_json)='object'),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  last_used_at INTEGER,
  expires_at INTEGER NOT NULL CHECK(typeof(expires_at)='integer' AND expires_at>created_at),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(typeof(revision)='integer' AND revision BETWEEN 1 AND 9007199254740991),
  PRIMARY KEY(ledger_id,user_id,item_id),
  FOREIGN KEY(ledger_id,user_id) REFERENCES pulse_settings(ledger_id,user_id) ON DELETE CASCADE
);

CREATE TRIGGER pulse_memory_limit AFTER INSERT ON pulse_memory
WHEN (SELECT count(*) FROM pulse_memory WHERE ledger_id=NEW.ledger_id AND user_id=NEW.user_id)>64
BEGIN SELECT RAISE(ABORT,'memory limit reached'); END;

CREATE UNIQUE INDEX ai_credentials_revision_idx ON ai_credentials(ledger_id,user_id,provider,revision);

CREATE TABLE pulse_permissions (
  ledger_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  configuration_revision TEXT NOT NULL CHECK(length(configuration_revision)>0),
  purpose TEXT NOT NULL CHECK(purpose IN ('merchant_summary','transaction_details','transfers','budget','memory','image_generation','web_search','text')),
  decision_hash TEXT NOT NULL CHECK(length(decision_hash)=64 AND decision_hash NOT GLOB '*[^0-9a-f]*'),
  expires_at INTEGER NOT NULL CHECK(typeof(expires_at)='integer'),
  consumed_at INTEGER,
  PRIMARY KEY(ledger_id,user_id,decision_hash,purpose),
  FOREIGN KEY(ledger_id,user_id) REFERENCES ledgers(id,user_id) ON DELETE CASCADE,
  FOREIGN KEY(ledger_id,user_id,provider,configuration_revision) REFERENCES ai_credentials(ledger_id,user_id,provider,revision) ON DELETE CASCADE
);

CREATE TRIGGER pulse_revoke_provider AFTER UPDATE OF revision,endpoint,model,ciphertext,iv ON ai_credentials
BEGIN DELETE FROM pulse_permissions WHERE ledger_id=OLD.ledger_id AND user_id=OLD.user_id AND provider=OLD.provider; END;

CREATE TRIGGER pulse_memory_forget AFTER DELETE ON pulse_memory
BEGIN UPDATE pulse_settings SET forget_generation=forget_generation+1,revision=revision+1 WHERE ledger_id=OLD.ledger_id AND user_id=OLD.user_id; DELETE FROM pulse_permissions WHERE ledger_id=OLD.ledger_id AND user_id=OLD.user_id AND decision_hash IN (SELECT decision_hash FROM pulse_permissions WHERE ledger_id=OLD.ledger_id AND user_id=OLD.user_id AND purpose='memory'); END;

CREATE TABLE pulse_review_operations (
  ledger_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  operation_id TEXT NOT NULL CHECK(length(operation_id) BETWEEN 1 AND 128),
  kind TEXT NOT NULL CHECK(kind IN ('alias','category','duplicate','merge','keep_separate')),
  preview_hash TEXT NOT NULL CHECK(length(preview_hash)=64 AND preview_hash NOT GLOB '*[^0-9a-f]*'),
  before_revision TEXT NOT NULL CHECK(length(before_revision)>0),
  after_revision TEXT NOT NULL CHECK(length(after_revision)>0),
  undo_json TEXT NOT NULL CHECK(length(undo_json) BETWEEN 2 AND 65536 AND json_type(undo_json)='object'),
  applied_at INTEGER NOT NULL DEFAULT (unixepoch()),
  undone_at INTEGER,
  PRIMARY KEY(ledger_id,user_id,operation_id),
  FOREIGN KEY(ledger_id,user_id) REFERENCES ledgers(id,user_id) ON DELETE CASCADE
);
