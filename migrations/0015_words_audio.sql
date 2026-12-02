-- A word's spoken clip (SPEC §6.11): the name of its file in R2 (`words/<hash>.mp3`), or NULL when it has none.
-- Existing words have no clip.
ALTER TABLE words ADD COLUMN audio TEXT;
