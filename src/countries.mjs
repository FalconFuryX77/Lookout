// The country list lives with the code the window shares (public/countries.mjs), so the server, the window and the
// extension read places the same way.
export * from '../public/countries.mjs';
/** Each country's three-letter code (ISO 3166), which some careers sites ask for in place of its name. */
export const ISO3 = {
  'United States': 'USA', Canada: 'CAN', 'United Kingdom': 'GBR', India: 'IND', Germany: 'DEU', France: 'FRA', Netherlands: 'NLD', Ireland: 'IRL', Spain: 'ESP', Portugal: 'PRT', Italy: 'ITA',
  Poland: 'POL', Sweden: 'SWE', Switzerland: 'CHE', Austria: 'AUT', Belgium: 'BEL', Denmark: 'DNK', Norway: 'NOR', Finland: 'FIN', 'Czech Republic': 'CZE', Romania: 'ROU', Greece: 'GRC', Hungary: 'HUN', Estonia: 'EST',
  Lithuania: 'LTU', Latvia: 'LVA', Luxembourg: 'LUX', Slovakia: 'SVK', Slovenia: 'SVN', Croatia: 'HRV', Bulgaria: 'BGR', Cyprus: 'CYP', Malta: 'MLT', Iceland: 'ISL', Serbia: 'SRB', Ukraine: 'UKR', Georgia: 'GEO', Armenia: 'ARM',
  Australia: 'AUS', 'New Zealand': 'NZL', Singapore: 'SGP', Japan: 'JPN', 'South Korea': 'KOR', China: 'CHN', 'Hong Kong': 'HKG', Taiwan: 'TWN', Israel: 'ISR', UAE: 'ARE', 'Saudi Arabia': 'SAU', Qatar: 'QAT',
  Pakistan: 'PAK', Bangladesh: 'BGD', 'Sri Lanka': 'LKA', Nepal: 'NPL', Philippines: 'PHL', Malaysia: 'MYS', Indonesia: 'IDN', Vietnam: 'VNM', Thailand: 'THA',
  Brazil: 'BRA', Mexico: 'MEX', Argentina: 'ARG', Colombia: 'COL', Chile: 'CHL', Peru: 'PER', Uruguay: 'URY', 'Costa Rica': 'CRI',
  Nigeria: 'NGA', Kenya: 'KEN', 'South Africa': 'ZAF', Egypt: 'EGY', Turkey: 'TUR', Morocco: 'MAR', Kazakhstan: 'KAZ', Albania: 'ALB', Moldova: 'MDA', 'North Macedonia': 'MKD',
  Montenegro: 'MNE', 'Bosnia and Herzegovina': 'BIH', Belarus: 'BLR', Azerbaijan: 'AZE', Uzbekistan: 'UZB',
};
