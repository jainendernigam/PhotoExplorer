-- Version 15: a manually chosen place (index into the offline gazetteer's
-- places list in places/world.json), set from the viewer or in bulk.
-- NULL means automatic: the nearest town to the photo's GPS coordinates.
-- The photo file itself is never changed.
ALTER TABLE media ADD COLUMN place_id INTEGER;
