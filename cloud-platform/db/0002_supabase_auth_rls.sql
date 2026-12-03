-- Supabase-specific migration. Apply after 0001_platform_schema.sql.
-- Connect platform profiles to Supabase Auth identities.
ALTER TABLE platform_users
  DROP CONSTRAINT platform_users_pkey,
  ADD CONSTRAINT platform_users_pkey PRIMARY KEY (id),
  ADD CONSTRAINT platform_users_auth_fk FOREIGN KEY (id)
    REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE bots ENABLE ROW LEVEL SECURITY;
ALTER TABLE bot_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE contact_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE message_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE usage_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_users ENABLE ROW LEVEL SECURITY;

CREATE POLICY platform_users_read_self ON platform_users
  FOR SELECT USING (id = auth.uid());
CREATE POLICY platform_users_insert_self ON platform_users
  FOR INSERT WITH CHECK (id = auth.uid());
CREATE POLICY platform_users_update_self ON platform_users
  FOR UPDATE USING (id = auth.uid()) WITH CHECK (id = auth.uid());

CREATE POLICY bots_owner_all ON bots
  FOR ALL USING (owner_user_id = auth.uid())
  WITH CHECK (owner_user_id = auth.uid());

CREATE POLICY bot_rules_owner_all ON bot_rules
  FOR ALL USING (
    EXISTS (SELECT 1 FROM bots b WHERE b.id = bot_rules.bot_id AND b.owner_user_id = auth.uid())
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM bots b WHERE b.id = bot_rules.bot_id AND b.owner_user_id = auth.uid())
  );

CREATE POLICY consent_owner_read ON contact_consents
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM bots b WHERE b.id = contact_consents.bot_id AND b.owner_user_id = auth.uid())
  );
CREATE POLICY message_events_owner_read ON message_events
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM bots b WHERE b.id = message_events.bot_id AND b.owner_user_id = auth.uid())
  );
CREATE POLICY usage_owner_read ON usage_counters
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM bots b WHERE b.id = usage_counters.bot_id AND b.owner_user_id = auth.uid())
  );
CREATE POLICY audit_owner_read ON audit_events
  FOR SELECT USING (owner_user_id = auth.uid());

-- WhatsApp credentials must never be readable through client APIs.
ALTER TABLE whatsapp_connections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON whatsapp_connections FROM anon, authenticated;
-- Server-side service role/KMS worker owns connection writes and token decryption.
