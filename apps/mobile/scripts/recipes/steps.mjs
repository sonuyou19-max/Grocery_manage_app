/**
 * Recipes with their steps, and the same steps as a good answer shortens them.
 *
 * All made up for this file: nothing here is from a website. `was` is what a
 * site might write, `now` what Korb may show. check-recipe-steps.mjs holds the
 * rules against them, and then spoils them one at a time.
 */
export const COOKED = {
  en: {
    names: ['Chicken thighs', 'Celery', 'Egg noodles', 'Carrots', 'Onion', 'Garlic', 'Chicken broth', 'Olive oil', 'Parsley'],
    was: [
      'Grab your biggest pot (mine is from my grandmother!) and heat 2 tbsp olive oil over medium heat. Add the chopped onion, carrots and celery and let them soften for about 6 to 8 minutes, stirring every now and then so nothing catches.',
      'Stir in 3 cloves of minced garlic and cook for 1 more minute, just until you can smell it. Don’t let it brown or the soup will taste bitter.',
      'Pour in 1.5 litres of chicken broth, add the chicken thighs and bring everything to a boil. Turn down to low heat, cover, and simmer for 25-30 minutes until the chicken is cooked through and no longer pink inside.',
      'Lift out the chicken, shred it with two forks and return it to the pot. Add 200 g egg noodles and cook for 7 minutes.',
      'Scatter over some parsley, ladle into bowls and enjoy! Tag me @souplover if you make it.',
    ],
    now: [
      'Heat the olive oil in a big pot over medium heat. Soften the onion, carrots and celery for 6 to 8 minutes.',
      'Add the garlic for 1 minute. Do not let it brown.',
      'Add the broth and chicken and bring to a boil. Cover and simmer on low heat for 25 to 30 minutes, until cooked through and no longer pink.',
      'Take out the chicken, shred it and put it back. Add the egg noodles and cook for 7 minutes.',
      'Top with parsley and serve.',
    ],
    uses: [[1, 3, 4, 7], [5], [0, 6], [2], [8]],
    timers: [[360], [60], [1500], [420], []],
  },
  de: {
    names: ['Hähnchenbrust', 'Zwiebeln', 'Knoblauchzehen', 'Kokosmilch', 'Currypulver', 'Reis', 'Sonnenblumenöl', 'Koriander'],
    was: [
      'Den Reis nach Packungsangabe kochen und warm halten. Währenddessen die Zwiebeln schälen und in feine Würfel schneiden, den Knoblauch fein hacken.',
      'In einer großen Pfanne 2 EL Sonnenblumenöl erhitzen und die Hähnchenbrust in Streifen darin bei starker Hitze ca. 5 Minuten rundherum goldbraun anbraten. Vorsicht, das heiße Öl kann spritzen!',
      'Zwiebeln und Knoblauch dazugeben und 3 Min. glasig dünsten, dann das Currypulver darüberstäuben und eine halbe Minute mitrösten.',
      'Mit 400 ml Kokosmilch ablöschen und alles bei mittlerer Hitze eine Viertelstunde köcheln lassen, bis das Fleisch durchgegart ist. Nicht mehr sprudelnd kochen, sonst flockt die Kokosmilch aus.',
      'Mit frischem Koriander bestreuen und mit dem Reis servieren.',
    ],
    now: [
      'Reis kochen und warm halten. Zwiebeln würfeln, Knoblauch hacken.',
      'Öl erhitzen und die Hähnchenbrust in Streifen bei starker Hitze 5 Minuten goldbraun braten. Vorsicht, das Öl spritzt.',
      'Zwiebeln und Knoblauch 3 Minuten dünsten. Currypulver dazu und eine halbe Minute rösten.',
      'Kokosmilch angießen und bei mittlerer Hitze 15 Minuten köcheln, bis das Fleisch durchgegart ist. Nicht sprudelnd kochen.',
      'Mit Koriander bestreuen und zum Reis servieren.',
    ],
    uses: [[1, 2, 5], [0, 6], [4], [3], [7]],
    timers: [[], [300], [180, 30], [900], []],
  },
  fr: {
    names: ['oeufs', 'crème liquide', 'lardons', 'pâte brisée', 'gruyère râpé', 'noix de muscade'],
    was: [
      'Préchauffez votre four à 180 °C (thermostat 6). Étalez la pâte brisée dans un moule à tarte d’environ 28 cm de diamètre et piquez le fond avec une fourchette.',
      'Faites revenir les lardons à la poêle à feu moyen pendant 5 bonnes minutes, sans ajouter de matière grasse, puis égouttez-les sur du papier absorbant.',
      'Dans un saladier, battez les 4 oeufs avec 25 cl de crème liquide. Ajoutez une pincée de noix de muscade. Ne salez pas, les lardons le sont déjà.',
      'Répartissez les lardons sur la pâte, versez le mélange et parsemez de gruyère râpé. Enfournez pour 35 à 40 minutes, jusqu’à ce que la quiche soit bien dorée.',
      'Laissez tiédir 10 min avant de démouler.',
    ],
    now: [
      'Préchauffez le four à 180 °C. Étalez la pâte brisée dans un moule et piquez-la.',
      'Faites dorer les lardons 5 minutes à feu moyen, sans matière grasse. Égouttez-les.',
      'Battez les oeufs avec la crème et la noix de muscade. Ne salez pas.',
      'Mettez les lardons sur la pâte, versez le mélange et ajoutez le gruyère. Cuisez 35 à 40 minutes : la quiche doit être dorée.',
      'Laissez tiédir 10 minutes, puis démoulez.',
    ],
    uses: [[3], [2], [0, 1, 5], [4], []],
    timers: [[], [300], [], [2100], [600]],
  },
  es: {
    names: ['patatas', 'huevos', 'cebolla', 'aceite de oliva', 'sal'],
    was: [
      'Pela las patatas y córtalas en láminas finas. Pela también la cebolla y córtala en juliana, sin prisas, que esto es un placer.',
      'Calienta abundante aceite de oliva en una sartén honda y pocha las patatas con la cebolla a fuego lento durante 20-25 minutos. Cuidado con las salpicaduras de aceite.',
      'Bate 6 huevos en un bol grande con un poco de sal, añade las patatas escurridas y deja reposar un cuarto de hora.',
      'Cuaja la tortilla en una sartén a fuego medio, 4 minutos por el primer lado y 3 minutos por el otro.',
    ],
    now: [
      'Pela y corta las patatas en láminas finas. Corta la cebolla en juliana.',
      'Pocha las patatas y la cebolla en el aceite a fuego lento 20 a 25 minutos. Cuidado, el aceite salpica.',
      'Bate los huevos con sal, mezcla las patatas escurridas y deja reposar 15 minutos.',
      'Cuaja la tortilla a fuego medio: 4 minutos por un lado y 3 minutos por el otro.',
    ],
    uses: [[0, 2], [3], [1, 4], []],
    timers: [[], [1200], [900], [240, 180]],
  },
  it: {
    names: ['farina', 'uova', 'burro', 'zucchero', 'limone', 'lievito per dolci'],
    was: [
      'Togliete il burro dal frigo un’ora prima. Montate 150 g di burro con lo zucchero finché il composto è chiaro e spumoso, ci vorranno circa 5 minuti.',
      'Unite le uova, uno alla volta, poi la scorza grattugiata di mezzo limone.',
      'Aggiungete la farina setacciata con il lievito e mescolate dal basso verso l’alto. Non mescolate troppo, altrimenti il dolce diventa duro.',
      'Versate in uno stampo imburrato e cuocete in forno statico a 175°C per 45 minuti. Non aprite mai il forno nella prima mezz’ora!',
    ],
    now: [
      'Montate il burro con lo zucchero per 5 minuti, finché è chiaro e spumoso. Il burro va tolto dal frigo un’ora prima.',
      'Unite le uova, uno alla volta, e la scorza di limone.',
      'Aggiungete la farina e il lievito. Mescolate poco: non troppo, o il dolce diventa duro.',
      'Versate nello stampo e cuocete a 175 °C per 45 minuti. Non aprite il forno nella prima mezz’ora.',
    ],
    uses: [[2, 3], [1, 4], [0, 5], []],
    timers: [[300], [], [], [2700, 1800]],
  },
  nl: {
    names: ['gehakt', 'ui', 'kidneybonen', 'tomatenblokjes', 'paprika', 'komijn', 'olijfolie'],
    was: [
      'Snipper de ui en snijd de paprika in blokjes. Verhit een scheut olijfolie in een ruime braadpan.',
      'Bak het gehakt in 5 minuten rul op hoog vuur. Zorg dat het nergens meer rauw is.',
      'Voeg de ui, de paprika en 1 theelepel komijn toe en bak alles nog 4 minuten mee.',
      'Schep de tomatenblokjes en de uitgelekte kidneybonen erdoor. Laat het geheel met het deksel op de pan een half uur zachtjes pruttelen en roer om de 10 minuten.',
    ],
    now: [
      'Snipper de ui en snijd de paprika in blokjes. Verhit de olijfolie in een braadpan.',
      'Bak het gehakt 5 minuten rul op hoog vuur, tot niets meer rauw is.',
      'Bak de ui, paprika en komijn 4 minuten mee.',
      'Doe de tomatenblokjes en kidneybonen erbij. Laat met deksel een half uur pruttelen en roer elke 10 minuten.',
    ],
    uses: [[1, 4, 6], [0], [5], [2, 3]],
    timers: [[], [300], [240], [1800]],
  },
  pl: {
    names: ['mąka pszenna', 'mleko', 'jajka', 'olej', 'sól', 'dżem truskawkowy'],
    was: [
      'Do dużej miski wsyp 250 g mąki pszennej, wbij 2 jajka, dolej pół litra mleka i dodaj szczyptę soli. Wszystko dokładnie zmiksuj, żeby nie było grudek.',
      'Odstaw ciasto na 30 minut. Nie pomijaj tego kroku, dzięki niemu naleśniki się nie rwą.',
      'Rozgrzej na patelni odrobinę oleju i smaż cienkie naleśniki na średnim ogniu, po około 2 minuty z każdej strony. Uwaga, olej może pryskać.',
      'Podawaj z dżemem truskawkowym. Smacznego!',
    ],
    now: [
      'Zmiksuj mąkę, jajka, mleko i sól na gładkie ciasto, bez grudek.',
      'Odstaw ciasto na 30 minut. Nie pomijaj tego.',
      'Rozgrzej olej i smaż naleśniki na średnim ogniu, 2 minuty z każdej strony. Uwaga, olej pryska.',
      'Podawaj z dżemem truskawkowym.',
    ],
    uses: [[0, 1, 2, 4], [], [3], [5]],
    timers: [[], [1800], [120], []],
  },
};
