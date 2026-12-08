-- =====================================================================
-- IDEBA OS — Migration 0000 : droits par défaut des rôles de l'API
--   Rend le schéma indépendant du réglage « exposition automatique des
--   nouvelles tables » du projet Supabase : les objets créés par les
--   migrations sont accessibles aux rôles de l'API comme sur un projet
--   Supabase standard. La sécurité repose ensuite sur la RLS et sur les
--   révocations explicites des migrations suivantes (0006 et au-delà).
-- =====================================================================
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
