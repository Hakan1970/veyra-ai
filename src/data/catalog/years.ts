/**
 * Gepflegte Bauzeiten (Europa-Modelle) für Einträge, zu denen weder Wikidata noch die Infobox der deutschen Wikipedia Jahre führt.
 * Format je Marke: "Modellname:von-bis", bis leer = läuft noch oder Ende nicht gepflegt.
 * Wird nur benutzt, wenn catalog.json weder Beginn noch Ende kennt. Aus Allgemeinwissen zusammengestellt,
 * nicht aus einer Quelle übernommen (Stichprobe: 477 von 495 solcher Angaben wichen höchstens ein Jahr von Wikipedia ab); Randjahre können je nach Karosserie um ein Jahr abweichen.
 */
const RAW: Record<string, string> = {
  vw: "Amarok:2010-|Crafter:2006-|Crafter (1st generation):2006-2016|Crafter (2nd generation):2016-|E-Golf:2014-2020|e-up!:2013-2023|Golf:1974-|Golf R32:2002-2008|Passat:1973-|Passat Alltrack:2012-|Sharan:1995-2022|T6 Transorter:2015-|T-Roc:2017-|Teramont:2017-|Tiguan Allspace:2017-|Touareg:2002-|Touran:2003-",
  audi: "A2:1999-2005|A3:1996-|A5:2007-|A7:2010-|Q3:2011-|Q3 Sportback:2019-|Q5:2008-|Q7:2005-|R8:2007-2024|S7:2012-|S8 D2:1996-2002|S8 D3:2006-2010|S8 D4:2012-2017|TT:1998-2023|TT RS:2009-2023",
  bmw: "1er:2004-|1M Coupe:2011-2012|2er:2014-|2er Active Tourer:2014-|2er Gran Coupé:2020-|3er:1975-|4er:2013-|5er:1972-|7er:1977-|E92:2006-2013|F26:2014-2018|F31:2012-2019|i4:2021-|i5:2023-|M4:2014-|M5 (E39):1998-2003|M5 (E60):2005-2010|M5 (F10):2011-2016|X1:2009-|X2:2018-|X3:2003-|X6:2008-|Z4:2002-|2er Coupé:2014-|E86:2006-2008|i7:2022-|iX1:2022-|M3 (E46/2S):2000-2006|M6 (F06):2013-2018|M8:2019-|Mini Coupé (R58):2011-2015|X5:1999-",
  mercedes: "A205:2016-2023|A208:1998-2003|A238:2017-2023|Actros:1996-|Baureihe 167:2018-|Baureihe 236:2023-|C117 (2016):2016-2019|CLA-Klasse:2013-|CLK-Klasse:1997-2010|CLS Shooting Brake:2012-2018|CLS-Klasse:2004-2023|GL:2006-2015|GLA:2013-|GLB-Klasse:2019-|GLC:2015-|GLE Coupé:2015-|GLS-Klasse:2015-|Sprinter (2018):2018-|T-Klasse:2022-|Viano:2003-2014|Vito:1996-|W176 (2015):2015-2018|W901/5:1995-2006|W907/10:2018-",
  skoda: "Citigo-e:2019-2020|Kodiaq:2016-|Octavia RS:2001-",
  seat: "Alhambra I:1996-2010|Alhambra Mk1:1996-2010|Alhambra Mk2:2010-2020|Altea FreeTrack:2007-2015|Cupra Ateca:2018-|Ibiza:1984-|León:1999-|Leon X-PERIENCE:2014-2020|Toledo:1991-2019",
  porsche: "970 Panamera:2009-2016|981:2012-2016|982:2016-|986 Boxster:1996-2004|987:2004-2012|Cayman:2005-|Macan:2014-",
  smart: "Baureihe 451:2007-2014|Crossblade:2002-2003|Forfour (1st gen):2004-2006|Forfour (W453):2014-2021|Fortwo (W450):1998-2007",
  opel: "Astra:1991-|Astra OPC:1999-|Corsa OPC:2007-|Grandland X:2017-2021|Insignia Sports Tourer:2008-|Meriva:2003-2017|Mokka:2012-|Movano A:1998-2010|Movano B:2010-2021|Movano C:2021-|Vectra:1988-2008|Vivaro A:2001-2014|Vivaro B:2014-2019|Vivaro C:2019-|Zafira A:1999-2005|Zafira B:2005-2014|Zafira C:2011-2019",
  ford: "Fiesta:1976-2023|Fiesta ST MK6:2005-2008|Fiesta ST MK7:2013-2017|Focus '04:2004-2010|Focus (dritte Generation):2011-2018|Focus Coupé-Cabriolet:2006-2010|Focus Mk I:1998-2004|Focus Mk III (Facelift):2014-2018|Focus RS:2002-2018|Focus RS Mk I:2002-2003|Focus RS Mk III:2016-2018|Focus ST Mk III:2012-2018|Galaxy third generation:2015-2023|Grand C-Max:2010-2019|Ka Mk II:2008-2016|Kuga (second generation):2012-2019|Ranger (T6, first generation):2011-2022|Ranger (T6, second generation):2022-|S-Max (2nd generation):2015-2023|Tourneo Connect:2002-|Tourneo Connect (2nd generation):2013-2022",
  renault: "Arkana:2019-|Captur:2013-|Clio III RS:2006-2012|Clio V6:2001-2005|Espace:1984-|Fluence Z.E.:2011-2014|Kangoo I:1997-2008|Kangoo II:2008-2021|Kangoo III:2021-|Koleos I:2008-2015|Koleos II:2016-|Laguna:1993-2015|Master III:2010-2024|Master IV:2024-|Mégane:1995-|Mégane II RS:2004-2009|Mégane IV RS:2018-2023|Scénic III:2009-2016|Trafic III:2014-",
  dacia: "Duster II:2018-|Logan II:2012-2020|Logan Pick-Up:2007-2012|Sandero I:2008-2012|Sandero III:2020-|Sandero Stepway I:2009-2012|Sandero Stepway II:2012-2020|Sandero Stepway III:2020-",
  peugeot: "307 SW:2002-2008|308:2007-|406 Coupé:1997-2004|407 Coupé:2005-2011|508:2010-|806:1994-2002|807:2002-2014|2008:2013-|5008 II:2017-|Boxer:1994-|Boxer (second generation):2006-|Expert I:1995-2006|Expert II:2007-2016|Expert III:2016-|iOn:2010-2019|Partner I:1996-2008|Partner II:2008-2018|Partner III:2018-",
  citroen: "Berlingo III:2018-|C-Élysée:2012-|C-Zero:2010-2019|C1 I:2005-2014|C1 II:2014-2021|C3 I:2002-2009|C3 II:2009-2016|C3 III:2016-2024|C3 IV:2024-|C3 Aircross:2017-|C4 (2020):2020-|C4 Picasso (1st generation):2006-2013|C5 I:2001-2008|C5 II:2008-2017|C8:2002-2014|DS3 Cabrio:2013-2019|Évasion:1994-2002|Jumper (second generation):2006-|Jumpy I:1995-2006|Jumpy II:2007-2016|Jumpy III:2016-",
  fiat: "Ducato (third generation):2006-|Fiorino (2007):2007-|Qubo:2008-|Scudo I:1995-2006|Scudo II:2007-2016|Scudo III:2022-|Ulysse I:1994-2002|Ulysse II:2002-2010",
  alfa: "156 Crosswagon Q4:2004-2007|Spider (939):2006-2010",
  volvo: "S40:1995-2012|S60 (2nd generation):2010-2018|XC90 II:2015-",
  landrover: "Freelander 2:2006-2014|Range Rover Evoque (L538):2011-2018|Range Rover Evoque (L551):2018-|Range Rover Sport (L320):2005-2013|Range Rover Sport Series II:2013-2022|Range Rover Sport III:2022-",
  toyota: "Auris Touring Sports:2013-2018|Aygo X:2022-|C-HR (AX10/AX50):2016-2023|C-HR (AX20):2023-|Celica (T230):1999-2006|GR86:2021-|Land Cruiser (J100):1998-2007|Land Cruiser (J200):2007-2021|Land Cruiser (J300):2021-|Land Cruiser Prado (J150):2009-2023|MR2 (W30):1999-2007|Prius (XW11):2000-2003|Prius (XW30):2009-2015|Prius (XW50):2015-2022|Prius Plug-in Hybrid:2012-|ProAce I:2013-2016|ProAce II:2016-|Yaris:1999-",
  lexus: "IS (XE20):2005-2013",
  honda: "Civic:1972-|CR-V (third generation):2006-2012|CR-V (fourth generation):2012-2018",
  nissan: "e-NV200:2014-2021|Leaf (first generation):2010-2017|Micra (K12):2002-2010|Micra C+C:2005-2010|Note (E11):2005-2013|Note (E12):2012-2020|Primera:1990-2007|Qashqai (J10):2006-2013|Qashqai +2:2008-2013",
  mazda: "CX-5 (KE):2012-2017|CX-5 (KF):2017-2025|Mazda2 (DY):2002-2007|Mazda2 (DE):2007-2014|Mazda2 (DJ):2014-|Mazda3 (BL):2008-2013|Mazda3 (BM):2013-2016|Mazda3 (BP):2018-|MX-5 NA:1989-1997|MX-5 NC:2005-2015|MX-5 ND:2015-",
  mitsubishi: "Mitsubishi Lancer Evolution IX:2005-2007|Mitsubishi Lancer Evolution X:2007-2016",
  subaru: "Forester (SF):1997-2002|Forester (SJ):2012-2018|Impreza (GD):2000-2007|Legacy (third generation):1998-2003|Legacy (fourth generation):2003-2009|Legacy (fifth generation):2009-2014|XV (GT):2017-2022",
  suzuki: "Kizashi:2009-2015|Swift 2004:2004-2010",
  hyundai: "Genesis Coupe:2008-2016|i30:2007-|ix35:2009-2015|Tucson (TL):2015-2020",
  kia: "cee’d:2006-|Niro (SG2):2022-",
};

export const CURATED_YEARS = new Map(Object.entries(RAW).flatMap(([brand, list]) => list.split("|").map(e => {
  const [, name, from, to] = e.match(/^(.*):(\d{4})-(\d{4})?$/)!;
  return [`${brand}/${name}`, [+from, to ? +to : undefined]] as [string, [number, number | undefined]];
})));
