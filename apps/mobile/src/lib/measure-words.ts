/**
 * "1 clove", "2 cloves": the measures a recipe counts in, for one and for more.
 *
 * The word itself comes from the recipe and stays in its language, whatever the
 * app speaks. It only changes when somebody cooks for more or fewer people than
 * the recipe says: "2 cloves" for half of them is "1 clove". A word that is not
 * here stays as it was written.
 */

/** More than one takes the second form: "1½ cups". */
const ABOVE_ONE =
  'teaspoon teaspoons,tablespoon tablespoons,cup cups,clove cloves,slice slices,sprig sprigs,stick sticks,stalk stalks,' +
  'rasher rashers,rib ribs,leaf leaves,can cans,tin tins,jar jars,pack packs,packet packets,package packages,pinch pinches,' +
  'dash dashes,handful handfuls,bunch bunches,head heads,bulb bulbs,pint pints,strip strips,wedge wedges,drop drops,' +
  'Zehe Zehen,Scheibe Scheiben,Zweig Zweige,Stange Stangen,Dose Dosen,Glas Gläser,Packung Packungen,Prise Prisen,' +
  'Tasse Tassen,Knolle Knollen,Blatt Blätter,Kopf Köpfe,Messerspitze Messerspitzen,Tropfen Tropfen,' +
  'cucharada cucharadas,cucharadita cucharaditas,cda cdas,cdta cdtas,diente dientes,rebanada rebanadas,loncha lonchas,' +
  'rodaja rodajas,ramita ramitas,rama ramas,hoja hojas,lata latas,bote botes,sobre sobres,pizca pizcas,puñado puñados,' +
  'vaso vasos,taza tazas,cabeza cabezas,manojo manojos,' +
  'cucchiaio cucchiai,cucchiaino cucchiaini,spicchio spicchi,costa coste,gambo gambi,fetta fette,foglia foglie,' +
  'rametto rametti,mazzetto mazzetti,bustina bustine,scatola scatole,vasetto vasetti,pizzico pizzichi,manciata manciate,' +
  'bicchiere bicchieri,tazza tazze';

/** Two or more takes it: "1½ cuillère", "1½ eetlepel". */
const FROM_TWO =
  'cuillère cuillères,gousse gousses,pincée pincées,poignée poignées,sachet sachets,pot pots,botte bottes,boîte boîtes,' +
  'tranche tranches,brin brins,branche branches,feuille feuilles,tige tiges,verre verres,tasse tasses,dose doses,' +
  'eetlepel eetlepels,theelepel theelepels,teentje teentjes,teen tenen,takje takjes,sneetje sneetjes,plakje plakjes,' +
  'blaadje blaadjes,stengel stengels,snufje snufjes,handje handjes,scheutje scheutjes,blikje blikjes,blik blikken,' +
  'potje potjes,zakje zakjes,bakje bakjes,bosje bosjes,kopje kopjes';

/** 1, then 2 to 4 and every fraction, then 5 and more. */
const POLISH =
  'łyżka łyżki łyżek,łyżeczka łyżeczki łyżeczek,szklanka szklanki szklanek,ząbek ząbki ząbków,szczypta szczypty szczypt,' +
  'garść garści garści,gałązka gałązki gałązek,puszka puszki puszek,słoik słoiki słoików,główka główki główek,' +
  'pęczek pęczki pęczków,opakowanie opakowania opakowań,laska laski lasek,plaster plastry plastrów,listek listki listków,' +
  'ziarno ziarna ziaren,kromka kromki kromek,kostka kostki kostek,torebka torebki torebek';

type Rule = (n: number) => number;
const RULES: [string, Rule][] = [
  [ABOVE_ONE, (n) => (n > 1 ? 1 : 0)],
  [FROM_TWO, (n) => (n >= 2 ? 1 : 0)],
  [
    POLISH,
    (n) => {
      if (n === 1) return 0;
      if (!Number.isInteger(n)) return 1;
      return n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 1 : 2;
    },
  ],
];

const FORMS = new Map<string, { forms: string[]; rule: Rule }>();
for (const [list, rule] of RULES) {
  for (const row of list.split(',')) {
    const forms = row.split(' ');
    for (const form of forms) FORMS.set(form, { forms, rule });
  }
}

/** "cuillères à soupe" → its first word, which is the one that is counted. */
const parted = (word: string): [string, string] => {
  const at = word.indexOf(' ');
  return at < 0 ? [word, ''] : [word.slice(0, at), word.slice(at)];
};
// "Zehen" as written first: "dose" is French, "Dose" is German.
const found = (word: string) => FORMS.get(word) ?? FORMS.get(word.toLowerCase());

/** The same measure, however many there are of it. */
export function measureOf(word: string): string {
  const [counted, rest] = parted(word);
  return (found(counted)?.forms[0] ?? counted.toLowerCase()) + rest.toLowerCase();
}

/** The word as it is said for this many. */
export function measureFor(word: string, n: number): string {
  const [counted, rest] = parted(word);
  const it = found(counted);
  return it ? it.forms[it.rule(n)] + rest : word;
}
