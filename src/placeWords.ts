/* The console's places a sentence names — only those whose plugin is there (a plugin alone names no other one).
 * « Les paramètres, l’accueil et les vidéos affichent… » with NovaHome and MediaDeck; « La console affiche… » alone.
 * No import: Node runs this file in the tests. */
type Words = (fr: string, en: string) => string;
/** The places other than the settings, in the order of the main menu, by the plugin that draws them. */
export const PLACES_BY_PLUGIN: [string, string, string][] = [
  ['NovaHome', 'l’accueil', 'Home'], ['MediaDeck', 'les vidéos', 'Videos'], ['GameDeck', 'le Catalogue', 'the Catalog'],
];
const list = (items: string[], and: string) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} ${and} ${items[items.length - 1]}`);

/** « Les paramètres, l’accueil, les vidéos et le Catalogue affichent une notification à la fois, pour la durée choisie. »
 * for the plugins there (`present`: their names), « La console affiche une notification à la fois… » for ConsoleDeck alone. */
export function oneAtATime(present: readonly string[], tr: Words): string {
  const there = PLACES_BY_PLUGIN.filter(([name]) => present.includes(name));
  if (!there.length) return tr('La console affiche une notification à la fois, pour la durée choisie.', 'The console shows one notification at a time, for as long as you choose.');
  const fr = list(['Les paramètres', ...there.map((p) => p[1])], 'et'), en = list(['Settings', ...there.map((p) => p[2])], 'and');
  return tr(`${fr} affichent une notification à la fois, pour la durée choisie.`, `${en} show one notification at a time, for as long as you choose.`);
}

/** The web remote's description: the other plugins' pages for the phone named only when they are there. */
export function remoteWords(present: readonly string[], tr: Words): string {
  const fr: string[] = [], en: string[] = [];
  if (present.includes('MediaDeck')) { fr.push('envoyer une vidéo aux Vidéos et directs'); en.push('send a video to Videos & live'); }
  if (present.includes('GameDeck')) { fr.push('une étape du Catalogue'); en.push('follow a Catalog step'); }
  const pages = fr.length ? tr(` La même adresse ouvre aussi les pages des autres plugins (${list(fr, 'et')}).`, ` The same address also opens the other plugins’ pages (${list(en, 'and')}).`) : '';
  return tr(`Un téléphone de la maison pilote la console : croix, A, B, X, Y, menus, volume, repos, derniers jeux.${pages} Rien ne sort du réseau local.`,
    `A phone at home controls the console: D-pad, A, B, X, Y, menus, volume, rest, recent games.${pages} Nothing leaves the local network.`);
}
