# Rated outfits

`data/outfit-ratings.json` holds outfits people have rated good, OK or bad. It is the test set for Kloset's outfit rules: `npm run eval:outfits` scores every outfit with the engine's rules (no likes or history) and reports how often the rules agree with the people.

No photos go in this file, only a written description of each piece. This repository is public, so leave out names, faces and anything else that identifies someone.

## One outfit

```json
{
  "id": "r001",
  "rating": "bad",
  "occasion": "work",
  "weather": "warm",
  "gender": "feminine",
  "reasons": ["colour clash", "too casual"],
  "notes": "Fine for a weekend, not a client meeting.",
  "items": [
    { "category": "tops", "subcategory": "graphic t-shirt", "colour": ["lime"], "pattern": "geometric", "fit": "oversized" },
    { "category": "bottoms", "subcategory": "shorts", "colour": ["orange"], "material": "cotton" },
    { "category": "shoes", "subcategory": "sneakers", "colour": ["white"] }
  ]
}
```

| Field | Values |
|-------|--------|
| `rating` | `good`, `ok`, `bad` |
| `occasion` | `work`, `casual`, `formal`, `date-night`, `weekend`, `travel`, `gym`, `special-event` |
| `setting` | optional, for trip looks: `beach`, `city`, `cold`, `festive` or `active` |
| `weather` | `hot`, `warm`, `cool`, `cold`, `rainy` (default `warm`) |
| `gender` | optional: `feminine`, `masculine`, `androgynous` |
| `reasons` | short tags for why: these show up next to the outfits the rules get wrong |
| `source` | optional: where the outfit came from, e.g. `kloset-suggestion` for a look Kloset suggested |
| `items[].category` | `tops`, `bottoms`, `dresses`, `outerwear`, `shoes`, `accessories` |
| `items[].colour` | main colour first, using Kloset's palette (the names photo tagging uses): `Black`, `White`, `Navy`, `Charcoal`, `Camel`, `Tan`, `Cream`, `Beige`, `Blush`, `Dusty Rose`, `Burgundy`, `Forest Green`, `Olive`, `Sage`, `Rust`, `Terracotta`, `Cobalt`, `Sky Blue`, `Lavender`, `Plum`, `Gold`, `Silver`, `Brown`, `Grey`. Other names get no colour-harmony score, so the check refuses them |
| `items[].pattern` | `solid` (default), `striped`, `checked`, `floral`, `abstract`, `animal-print`, `geometric`, `other` |
| `items[]` optional | `name`, `subcategory`, `material`, `fit`, `formality` (`casual`, `smart casual`, `formal`, `ethnic/festive`), `seasons`, `occasions` |

Rate the outfit for the occasion given: the same look can be good for a weekend and bad for work. Include Indian wear (kurtas, sarees, lehengas) and outfits from every occasion so the check covers them.

## Reading the report

- **Agreement**: of every pair of outfits for the same occasion where one was rated better, how often the rules also scored it higher. 50% is chance; aim to raise it each time the rules change.
- **Good outfits a hard rule would never allow**: a rule that is too strict.
- **Bad outfits the rules liked most** and **Good outfits the rules liked least**: start fixing from these, using their reasons.
