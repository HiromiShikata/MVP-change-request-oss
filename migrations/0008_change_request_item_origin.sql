ALTER TABLE change_request_items ADD COLUMN origin TEXT NOT NULL DEFAULT 'ai' CHECK(origin IN ('ai','manual'));
