// Manche Einträge (z. B. die Marke BMW, Q796364) haben nur noch ein sprachübergreifendes Label ("mul").
// SPARQL-Abfragen für Wikidata (CC0). Klassen: Q3231690 = Automodell, Q59773381 = Automodellreihe.
export const MODELS_QUERY = `
SELECT ?m ?cls ?en ?de ?mul ?brand ?mfr ?start ?end ?series WHERE {
  VALUES ?cls { wd:Q3231690 wd:Q59773381 }
  ?m wdt:P31 ?cls .
  OPTIONAL { ?m rdfs:label ?en FILTER(LANG(?en)="en") }
  OPTIONAL { ?m rdfs:label ?de FILTER(LANG(?de)="de") }
  OPTIONAL { ?m rdfs:label ?mul FILTER(LANG(?mul)="mul") }
  OPTIONAL { ?m wdt:P1716 ?brand }
  OPTIONAL { ?m wdt:P176 ?mfr }
  OPTIONAL { ?m wdt:P571|wdt:P580|wdt:P729|wdt:P5204|wdt:P2754|wdt:P577 ?start }
  OPTIONAL { ?m wdt:P2669|wdt:P582|wdt:P730|wdt:P576 ?end }
  OPTIONAL { ?m wdt:P179 ?series }
}`;

export const brandsQuery = (ids) => `
SELECT ?e ?en ?de ?mul ?parentLabel WHERE {
  VALUES ?e { ${ids.map(i => "wd:" + i).join(" ")} }
  OPTIONAL { ?e rdfs:label ?en FILTER(LANG(?en)="en") }
  OPTIONAL { ?e rdfs:label ?de FILTER(LANG(?de)="de") }
  OPTIONAL { ?e rdfs:label ?mul FILTER(LANG(?mul)="mul") }
  OPTIONAL { ?e wdt:P749 ?parent . ?parent rdfs:label ?parentLabel FILTER(LANG(?parentLabel)="en") }
}`;

// Herkunftsland, in absteigender Verlässlichkeit: Ursprungsland, Staat, Gründungsort, Hauptsitz.
export const COUNTRY_PATHS = ["wdt:P495", "wdt:P17", "wdt:P740/wdt:P17", "wdt:P159/wdt:P17"];
export const countryQuery = (ids, path) => `
SELECT ?e ?countryCode WHERE {
  VALUES ?e { ${ids.map(i => "wd:" + i).join(" ")} }
  ?e ${path} ?country . ?country wdt:P297 ?countryCode .
}`;
