-- The shared dictionary now counts accounts instead of internet addresses (see
-- _shared/lexicon.ts). What was counted before cannot be added to that: the
-- same person would be there twice, once as each.
--
-- Nothing has been published yet, so nobody loses a word.
delete from item_lexicon_sightings;
update item_lexicon set sightings = 0 where not published and sightings <> 0;

-- And the pictures that were simply wrong, before anybody else sees them:
-- ginger and cloves as garlic, okra as broccoli, pumpkin and peas as corn.
update item_lexicon l
set emoji = v.emoji, category = v.category::item_category
from (values
  ('ginger',        '🌿', 'fruit_veg'),
  ('adrak',         '🌿', 'fruit_veg'),
  ('ginger paste',  '🫙', 'pantry'),
  ('cloves',        '🌿', 'pantry'),
  ('okra',          '🥬', 'fruit_veg'),
  ('bhindi',        '🥬', 'fruit_veg'),
  ('pumpkin',       '🎃', 'fruit_veg'),
  ('pea',           '🥬', 'fruit_veg'),
  ('peas',          '🥬', 'fruit_veg'),
  ('frozen pea',    '🧊', 'frozen'),
  ('frozen peas',   '🧊', 'frozen'),
  ('guava',         '🥭', 'fruit_veg'),
  ('amrud',         '🥭', 'fruit_veg'),
  ('kurkure',       '🍟', 'pantry'),
  ('doritos',       '🍟', 'pantry'),
  ('corn flour',    '🌾', 'pantry'),
  ('pepe nero',     '🧂', 'pantry'),
  ('hummus',        '🫙', 'pantry'),
  ('hamus',         '🫙', 'pantry')
) as v(term, emoji, category)
where l.term = v.term and not l.published;
