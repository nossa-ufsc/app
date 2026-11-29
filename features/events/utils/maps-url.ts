// Tipo de via seguido do nome e de um número ("Rua Goiabas, 2131", "Rod. Admar Gonzaga, 3401",
// "SC-401, 14525"). Nome solto de lugar ("Atoa na Joa", "Grêmio do HU") cai em resultado errado
// na busca do mapa, então só endereços assim ganham o atalho.
const STREET_WITH_NUMBER =
  /(?:^|[\s,(-])(?:rua|r\.|av\.?|avenida|rod\.?|rodovia|servid[aã]o|travessa|tv\.|estrada|alameda|al\.|pra[cç]a|(?:sc|br)-\d+)\b[^\d]{0,60}?\d+/i;
const CEP = /\b\d{5}-\d{3}\b/;

export function hasMappableAddress(location: string): boolean {
  const text = location.trim();
  if (!text || /https?:\/\//i.test(text)) return false;
  return STREET_WITH_NUMBER.test(text) || CEP.test(text);
}

/**
 * Link de busca no app de mapas do sistema (Apple Maps no iOS, Google Maps no Android).
 * Eventos não têm coordenadas, então a busca usa o texto do local mais a cidade do campus.
 */
export function mapsSearchUrl(location: string, city: string, os: string): string {
  const place = location.trim();
  const query = place.toLowerCase().includes(city.toLowerCase()) ? place : `${place}, ${city} - SC`;
  const q = encodeURIComponent(query);
  return os === 'ios'
    ? `https://maps.apple.com/?q=${q}`
    : `https://www.google.com/maps/search/?api=1&query=${q}`;
}
