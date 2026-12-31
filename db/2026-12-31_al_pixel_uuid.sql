-- 2026-12-31: a pixel read straight from the AudienceLab API (no pixel sheet) gets its own pin,
-- so the Client Access board can show it as connected. Clients with this set keep pixel_file_id empty.
ALTER TABLE client_platform_ids ADD COLUMN al_pixel_uuid TEXT;
