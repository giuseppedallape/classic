-- Migrazione scritta a mano (drizzle-kit generate --custom).

-- Crediti effettivi di una recording (SPEC §4.3): quelli della sua performance più quelli propri.
-- Se lo stesso credito compare in entrambi, resta quello della recording (più specifico).
CREATE VIEW discography.recording_effective_credits AS
SELECT rc.recording_id, rc.agent_id, rc.credit_role_id, rc.instrument_id, rc.credited_as,
       rc.position, 'RECORDING'::text AS source
FROM discography.recording_credits rc
UNION ALL
SELECT r.id, pc.agent_id, pc.credit_role_id, pc.instrument_id, pc.credited_as,
       pc.position, 'PERFORMANCE'::text AS source
FROM discography.recordings r
JOIN discography.performance_credits pc ON pc.performance_id = r.performance_id
WHERE NOT EXISTS (
  SELECT 1 FROM discography.recording_credits rc
  WHERE rc.recording_id = r.id
    AND rc.agent_id = pc.agent_id
    AND rc.credit_role_id = pc.credit_role_id
    AND rc.instrument_id IS NOT DISTINCT FROM pc.instrument_id
);
