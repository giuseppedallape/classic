-- Migrazione scritta a mano (drizzle-kit generate --custom).

-- Catalogo personale (SPEC §4.5.1, D-06). Una traccia porta alla musica per una sola via:
-- release_track_works se non ha recording, recording_works altrimenti (D-07).
CREATE VIEW library.owned_work_releases AS
SELECT DISTINCT x.work_id, lr.release_id
FROM library.library_releases lr
JOIN discography.release_media m ON m.release_id = lr.release_id
JOIN discography.release_tracks tr ON tr.release_medium_id = m.id
JOIN LATERAL (
  SELECT rtw.work_id FROM discography.release_track_works rtw WHERE rtw.release_track_id = tr.id
  UNION
  SELECT rw.work_id FROM discography.recording_works rw WHERE rw.recording_id = tr.recording_id
) x ON true;
--> statement-breakpoint
CREATE VIEW library.owned_works AS
SELECT DISTINCT work_id FROM library.owned_work_releases;
