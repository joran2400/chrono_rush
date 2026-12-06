/**
 * Capitals (data for the "flags" mini-game: "capital of X?" and "X is the
 * capital of?" questions). Only well-known, unambiguous capitals: countries with
 * several or disputed capitals (Bolivia, Switzerland, Netherlands, South Africa,
 * Israel, Ivory Coast, Tanzania, Benin, Sri Lanka, Malaysia, Myanmar, Indonesia...)
 * and city-states whose capital has the country's name are left out.
 *
 * `id` matches the flag id when the country has a flag (names are then the same
 * as in flags.ts). Tiers: 1 = famous, 2 = well known, 3 = harder.
 */
export type Region = 'eu' | 'am' | 'af' | 'as' | 'oc';

export interface CapitalDef {
  id: string;
  /** Country name. */
  fr: string;
  en: string;
  /** Capital name. */
  capFr: string;
  capEn: string;
  tier: 1 | 2 | 3;
  region: Region;
}

type Row = [string, string, string, string, string, 1 | 2 | 3, Region];

const ROWS: Row[] = [
  // --- Tier 1 ---
  ['france', 'France', 'France', 'Paris', 'Paris', 1, 'eu'],
  ['united-kingdom', 'Royaume-Uni', 'United Kingdom', 'Londres', 'London', 1, 'eu'],
  ['germany', 'Allemagne', 'Germany', 'Berlin', 'Berlin', 1, 'eu'],
  ['italy', 'Italie', 'Italy', 'Rome', 'Rome', 1, 'eu'],
  ['spain', 'Espagne', 'Spain', 'Madrid', 'Madrid', 1, 'eu'],
  ['portugal', 'Portugal', 'Portugal', 'Lisbonne', 'Lisbon', 1, 'eu'],
  ['belgium', 'Belgique', 'Belgium', 'Bruxelles', 'Brussels', 1, 'eu'],
  ['russia', 'Russie', 'Russia', 'Moscou', 'Moscow', 1, 'eu'],
  ['greece', 'Grèce', 'Greece', 'Athènes', 'Athens', 1, 'eu'],
  ['ireland', 'Irlande', 'Ireland', 'Dublin', 'Dublin', 1, 'eu'],
  ['austria', 'Autriche', 'Austria', 'Vienne', 'Vienna', 1, 'eu'],
  ['poland', 'Pologne', 'Poland', 'Varsovie', 'Warsaw', 1, 'eu'],
  ['sweden', 'Suède', 'Sweden', 'Stockholm', 'Stockholm', 1, 'eu'],
  ['norway', 'Norvège', 'Norway', 'Oslo', 'Oslo', 1, 'eu'],
  ['denmark', 'Danemark', 'Denmark', 'Copenhague', 'Copenhagen', 1, 'eu'],
  ['ukraine', 'Ukraine', 'Ukraine', 'Kiev', 'Kyiv', 1, 'eu'],
  ['usa', 'États-Unis', 'United States', 'Washington', 'Washington, D.C.', 1, 'am'],
  ['canada', 'Canada', 'Canada', 'Ottawa', 'Ottawa', 1, 'am'],
  ['mexico', 'Mexique', 'Mexico', 'Mexico', 'Mexico City', 1, 'am'],
  ['argentina', 'Argentine', 'Argentina', 'Buenos Aires', 'Buenos Aires', 1, 'am'],
  ['brazil', 'Brésil', 'Brazil', 'Brasilia', 'Brasília', 1, 'am'],
  ['japan', 'Japon', 'Japan', 'Tokyo', 'Tokyo', 1, 'as'],
  ['china', 'Chine', 'China', 'Pékin', 'Beijing', 1, 'as'],
  ['india', 'Inde', 'India', 'New Delhi', 'New Delhi', 1, 'as'],
  ['turkey', 'Turquie', 'Turkey', 'Ankara', 'Ankara', 1, 'as'],
  ['south-korea', 'Corée du Sud', 'South Korea', 'Séoul', 'Seoul', 1, 'as'],
  ['egypt', 'Égypte', 'Egypt', 'Le Caire', 'Cairo', 1, 'af'],
  ['morocco', 'Maroc', 'Morocco', 'Rabat', 'Rabat', 1, 'af'],
  ['australia', 'Australie', 'Australia', 'Canberra', 'Canberra', 1, 'oc'],
  // --- Tier 2 ---
  ['czechia', 'Tchéquie', 'Czechia', 'Prague', 'Prague', 2, 'eu'],
  ['hungary', 'Hongrie', 'Hungary', 'Budapest', 'Budapest', 2, 'eu'],
  ['finland', 'Finlande', 'Finland', 'Helsinki', 'Helsinki', 2, 'eu'],
  ['iceland', 'Islande', 'Iceland', 'Reykjavik', 'Reykjavík', 2, 'eu'],
  ['croatia', 'Croatie', 'Croatia', 'Zagreb', 'Zagreb', 2, 'eu'],
  ['romania', 'Roumanie', 'Romania', 'Bucarest', 'Bucharest', 2, 'eu'],
  ['bulgaria', 'Bulgarie', 'Bulgaria', 'Sofia', 'Sofia', 2, 'eu'],
  ['serbia', 'Serbie', 'Serbia', 'Belgrade', 'Belgrade', 2, 'eu'],
  ['cuba', 'Cuba', 'Cuba', 'La Havane', 'Havana', 2, 'am'],
  ['peru', 'Pérou', 'Peru', 'Lima', 'Lima', 2, 'am'],
  ['chile', 'Chili', 'Chile', 'Santiago', 'Santiago', 2, 'am'],
  ['colombia', 'Colombie', 'Colombia', 'Bogota', 'Bogotá', 2, 'am'],
  ['venezuela', 'Venezuela', 'Venezuela', 'Caracas', 'Caracas', 2, 'am'],
  ['jamaica', 'Jamaïque', 'Jamaica', 'Kingston', 'Kingston', 2, 'am'],
  ['kenya', 'Kenya', 'Kenya', 'Nairobi', 'Nairobi', 2, 'af'],
  ['senegal', 'Sénégal', 'Senegal', 'Dakar', 'Dakar', 2, 'af'],
  ['algeria', 'Algérie', 'Algeria', 'Alger', 'Algiers', 2, 'af'],
  ['tunisia', 'Tunisie', 'Tunisia', 'Tunis', 'Tunis', 2, 'af'],
  ['nigeria', 'Nigeria', 'Nigeria', 'Abuja', 'Abuja', 2, 'af'],
  ['ethiopia', 'Éthiopie', 'Ethiopia', 'Addis-Abeba', 'Addis Ababa', 2, 'af'],
  ['vietnam', 'Viêt Nam', 'Vietnam', 'Hanoï', 'Hanoi', 2, 'as'],
  ['thailand', 'Thaïlande', 'Thailand', 'Bangkok', 'Bangkok', 2, 'as'],
  ['iran', 'Iran', 'Iran', 'Téhéran', 'Tehran', 2, 'as'],
  ['iraq', 'Irak', 'Iraq', 'Bagdad', 'Baghdad', 2, 'as'],
  ['saudi-arabia', 'Arabie saoudite', 'Saudi Arabia', 'Riyad', 'Riyadh', 2, 'as'],
  ['lebanon', 'Liban', 'Lebanon', 'Beyrouth', 'Beirut', 2, 'as'],
  ['qatar', 'Qatar', 'Qatar', 'Doha', 'Doha', 2, 'as'],
  ['afghanistan', 'Afghanistan', 'Afghanistan', 'Kaboul', 'Kabul', 2, 'as'],
  ['philippines', 'Philippines', 'Philippines', 'Manille', 'Manila', 2, 'as'],
  ['pakistan', 'Pakistan', 'Pakistan', 'Islamabad', 'Islamabad', 2, 'as'],
  ['north-korea', 'Corée du Nord', 'North Korea', 'Pyongyang', 'Pyongyang', 2, 'as'],
  ['new-zealand', 'Nouvelle-Zélande', 'New Zealand', 'Wellington', 'Wellington', 2, 'oc'],
  // --- Tier 3 ---
  ['slovakia', 'Slovaquie', 'Slovakia', 'Bratislava', 'Bratislava', 3, 'eu'],
  ['slovenia', 'Slovénie', 'Slovenia', 'Ljubljana', 'Ljubljana', 3, 'eu'],
  ['estonia', 'Estonie', 'Estonia', 'Tallinn', 'Tallinn', 3, 'eu'],
  ['latvia', 'Lettonie', 'Latvia', 'Riga', 'Riga', 3, 'eu'],
  ['lithuania', 'Lituanie', 'Lithuania', 'Vilnius', 'Vilnius', 3, 'eu'],
  ['belarus', 'Biélorussie', 'Belarus', 'Minsk', 'Minsk', 3, 'eu'],
  ['moldova', 'Moldavie', 'Moldova', 'Chisinau', 'Chișinău', 3, 'eu'],
  ['albania', 'Albanie', 'Albania', 'Tirana', 'Tirana', 3, 'eu'],
  ['north-macedonia', 'Macédoine du Nord', 'North Macedonia', 'Skopje', 'Skopje', 3, 'eu'],
  ['bosnia', 'Bosnie-Herzégovine', 'Bosnia and Herzegovina', 'Sarajevo', 'Sarajevo', 3, 'eu'],
  ['montenegro', 'Monténégro', 'Montenegro', 'Podgorica', 'Podgorica', 3, 'eu'],
  ['cyprus', 'Chypre', 'Cyprus', 'Nicosie', 'Nicosia', 3, 'eu'],
  ['malta', 'Malte', 'Malta', 'La Valette', 'Valletta', 3, 'eu'],
  ['ecuador', 'Équateur', 'Ecuador', 'Quito', 'Quito', 3, 'am'],
  ['uruguay', 'Uruguay', 'Uruguay', 'Montevideo', 'Montevideo', 3, 'am'],
  ['paraguay', 'Paraguay', 'Paraguay', 'Asuncion', 'Asunción', 3, 'am'],
  ['honduras', 'Honduras', 'Honduras', 'Tegucigalpa', 'Tegucigalpa', 3, 'am'],
  ['nicaragua', 'Nicaragua', 'Nicaragua', 'Managua', 'Managua', 3, 'am'],
  ['haiti', 'Haïti', 'Haiti', 'Port-au-Prince', 'Port-au-Prince', 3, 'am'],
  [
    'dominican-republic',
    'République dominicaine',
    'Dominican Republic',
    'Saint-Domingue',
    'Santo Domingo',
    3,
    'am',
  ],
  ['costa-rica', 'Costa Rica', 'Costa Rica', 'San José', 'San José', 3, 'am'],
  ['ghana', 'Ghana', 'Ghana', 'Accra', 'Accra', 3, 'af'],
  ['mali', 'Mali', 'Mali', 'Bamako', 'Bamako', 3, 'af'],
  ['cameroon', 'Cameroun', 'Cameroon', 'Yaoundé', 'Yaoundé', 3, 'af'],
  ['madagascar', 'Madagascar', 'Madagascar', 'Antananarivo', 'Antananarivo', 3, 'af'],
  ['angola', 'Angola', 'Angola', 'Luanda', 'Luanda', 3, 'af'],
  ['dr-congo', 'RD Congo', 'DR Congo', 'Kinshasa', 'Kinshasa', 3, 'af'],
  ['congo', 'Congo', 'Republic of the Congo', 'Brazzaville', 'Brazzaville', 3, 'af'],
  ['uganda', 'Ouganda', 'Uganda', 'Kampala', 'Kampala', 3, 'af'],
  ['rwanda', 'Rwanda', 'Rwanda', 'Kigali', 'Kigali', 3, 'af'],
  ['zimbabwe', 'Zimbabwe', 'Zimbabwe', 'Harare', 'Harare', 3, 'af'],
  ['mozambique', 'Mozambique', 'Mozambique', 'Maputo', 'Maputo', 3, 'af'],
  ['sudan', 'Soudan', 'Sudan', 'Khartoum', 'Khartoum', 3, 'af'],
  ['libya', 'Libye', 'Libya', 'Tripoli', 'Tripoli', 3, 'af'],
  ['mauritania', 'Mauritanie', 'Mauritania', 'Nouakchott', 'Nouakchott', 3, 'af'],
  ['niger', 'Niger', 'Niger', 'Niamey', 'Niamey', 3, 'af'],
  ['burkina-faso', 'Burkina Faso', 'Burkina Faso', 'Ouagadougou', 'Ouagadougou', 3, 'af'],
  ['guinea', 'Guinée', 'Guinea', 'Conakry', 'Conakry', 3, 'af'],
  ['gabon', 'Gabon', 'Gabon', 'Libreville', 'Libreville', 3, 'af'],
  ['chad', 'Tchad', 'Chad', "N'Djaména", "N'Djamena", 3, 'af'],
  ['togo', 'Togo', 'Togo', 'Lomé', 'Lomé', 3, 'af'],
  ['somalia', 'Somalie', 'Somalia', 'Mogadiscio', 'Mogadishu', 3, 'af'],
  ['zambia', 'Zambie', 'Zambia', 'Lusaka', 'Lusaka', 3, 'af'],
  ['namibia', 'Namibie', 'Namibia', 'Windhoek', 'Windhoek', 3, 'af'],
  ['botswana', 'Botswana', 'Botswana', 'Gaborone', 'Gaborone', 3, 'af'],
  ['georgia', 'Géorgie', 'Georgia', 'Tbilissi', 'Tbilisi', 3, 'as'],
  ['armenia', 'Arménie', 'Armenia', 'Erevan', 'Yerevan', 3, 'as'],
  ['azerbaijan', 'Azerbaïdjan', 'Azerbaijan', 'Bakou', 'Baku', 3, 'as'],
  ['uzbekistan', 'Ouzbékistan', 'Uzbekistan', 'Tachkent', 'Tashkent', 3, 'as'],
  ['mongolia', 'Mongolie', 'Mongolia', 'Oulan-Bator', 'Ulaanbaatar', 3, 'as'],
  ['nepal', 'Népal', 'Nepal', 'Katmandou', 'Kathmandu', 3, 'as'],
  ['bangladesh', 'Bangladesh', 'Bangladesh', 'Dacca', 'Dhaka', 3, 'as'],
  ['laos', 'Laos', 'Laos', 'Vientiane', 'Vientiane', 3, 'as'],
  ['cambodia', 'Cambodge', 'Cambodia', 'Phnom Penh', 'Phnom Penh', 3, 'as'],
  ['oman', 'Oman', 'Oman', 'Mascate', 'Muscat', 3, 'as'],
  ['jordan', 'Jordanie', 'Jordan', 'Amman', 'Amman', 3, 'as'],
  ['syria', 'Syrie', 'Syria', 'Damas', 'Damascus', 3, 'as'],
  ['uae', 'Émirats arabes unis', 'United Arab Emirates', 'Abou Dabi', 'Abu Dhabi', 3, 'as'],
];

export const CAPITALS: CapitalDef[] = ROWS.map(([id, fr, en, capFr, capEn, tier, region]) => ({
  id,
  fr,
  en,
  capFr,
  capEn,
  tier,
  region,
}));

export const CAPITAL_BY_ID: Record<string, CapitalDef> = Object.fromEntries(
  CAPITALS.map((c) => [c.id, c]),
);
