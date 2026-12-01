ALTER TABLE ai_credentials ADD COLUMN sharing_confirmed INTEGER NOT NULL DEFAULT 0 CHECK(sharing_confirmed IN (0,1));
