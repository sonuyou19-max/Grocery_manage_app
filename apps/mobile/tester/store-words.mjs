/** What the store pictures say and show, in every language of the app. All invented, the shops too. */
const table = (rows) => Object.fromEntries(['en', 'de', 'fr', 'it', 'es', 'nl', 'pl'].map((l, i) => [l, Object.fromEntries(rows.map((r) => [r[0], r[i + 1] ?? r[1]]))]));

/** [key, en, de, fr, it, es, nl, pl] */
export const CAPTIONS = table([
  ['home', 'Every list is a basket', 'Jede Liste ist ein Korb', 'Chaque liste est un panier', 'Ogni lista è un cestino', 'Cada lista es una cesta', 'Elke lijst is een mandje', 'Każda lista to koszyk'],
  ['list', 'One list for everyone at home', 'Eine Liste für alle zuhause', 'Une liste pour toute la maison', 'Una lista per tutta la casa', 'Una lista para toda la casa', 'Eén lijst voor iedereen thuis', 'Jedna lista dla całego domu'],
  ['quick', 'Write the way you talk', 'Schreib, wie du sprichst', 'Écris comme tu parles', 'Scrivi come parli', 'Escribe como hablas', 'Schrijf zoals je praat', 'Pisz tak, jak mówisz'],
  ['receipt', 'One photo reads the receipt', 'Ein Foto liest den Bon', 'Une photo lit le ticket', 'Una foto legge lo scontrino', 'Una foto lee el ticket', 'Eén foto leest de bon', 'Jedno zdjęcie czyta paragon'],
  ['pantry', 'Knows what runs out soon', 'Weiß, was bald ausgeht', 'Sait ce qui va manquer', 'Sa cosa sta per finire', 'Sabe qué se acaba pronto', 'Weet wat bijna op is', 'Wie, co zaraz się skończy'],
  ['recipe', 'From a recipe to a list', 'Vom Rezept zur Liste', 'De la recette à la liste', 'Dalla ricetta alla lista', 'De la receta a la lista', 'Van recept naar lijst', 'Od przepisu do listy'],
  ['insights', 'See where the money goes', 'Sieh, wohin dein Geld geht', 'Vois où va ton argent', 'Guarda dove vanno i soldi', 'Mira en qué se va el dinero', 'Zie waar je geld heen gaat', 'Zobacz, na co idą pieniądze'],
]);

export const THINGS = table([
  ['Home', 'Home', 'Zuhause', 'Maison', 'Casa', 'Casa', 'Thuis', 'Dom'],
  ['Weekly shop', 'Weekly shop', 'Einkauf', 'Courses de la semaine', 'Spesa settimanale', 'Compra semanal', 'Deze week', 'Zakupy na tydzień'],
  ['Sunday brunch', 'Sunday brunch', 'Brunch', 'Brunch du dimanche', 'Brunch di domenica', 'Brunch del domingo', 'Brunch', 'Niedzielny brunch'],
  ['Barbecue', 'Barbecue', 'Grillen', 'Barbecue', 'Grigliata', 'Barbacoa', 'Barbecue', 'Grill'],
  ['Milk', 'Milk', 'Milch', 'Lait', 'Latte', 'Leche', 'Melk', 'Mleko'],
  ['Eggs', 'Eggs', 'Eier', 'Œufs', 'Uova', 'Huevos', 'Eieren', 'Jajka'],
  ['Bananas', 'Bananas', 'Bananen', 'Bananes', 'Banane', 'Plátanos', 'Bananen', 'Banany'],
  ['Tomatoes', 'Tomatoes', 'Tomaten', 'Tomates', 'Pomodori', 'Tomates', 'Tomaten', 'Pomidory'],
  ['Bread', 'Bread', 'Brot', 'Pain', 'Pane', 'Pan', 'Brood', 'Chleb'],
  ['Butter', 'Butter', 'Butter', 'Beurre', 'Burro', 'Mantequilla', 'Boter', 'Masło'],
  ['Coffee', 'Coffee', 'Kaffee', 'Café', 'Caffè', 'Café', 'Koffie', 'Kawa'],
  ['Olive oil', 'Olive oil', 'Olivenöl', 'Huile d’olive', 'Olio d’oliva', 'Aceite de oliva', 'Olijfolie', 'Oliwa z oliwek'],
  ['Spaghetti', 'Spaghetti', 'Spaghetti', 'Spaghetti', 'Spaghetti', 'Espaguetis', 'Spaghetti', 'Spaghetti'],
  ['Chicken breast', 'Chicken breast', 'Hähnchenbrust', 'Blanc de poulet', 'Petto di pollo', 'Pechuga de pollo', 'Kipfilet', 'Pierś z kurczaka'],
  ['Apples', 'Apples', 'Äpfel', 'Pommes', 'Mele', 'Manzanas', 'Appels', 'Jabłka'],
  ['Toilet paper', 'Toilet paper', 'Toilettenpapier', 'Papier toilette', 'Carta igienica', 'Papel higiénico', 'Toiletpapier', 'Papier toaletowy'],
  ['Dish soap', 'Dish soap', 'Spülmittel', 'Liquide vaisselle', 'Detersivo per piatti', 'Lavavajillas', 'Afwasmiddel', 'Płyn do naczyń'],
  ['Salmon', 'Salmon', 'Lachs', 'Saumon', 'Salmone', 'Salmón', 'Zalm', 'Łosoś'],
  ['Orange juice', 'Orange juice', 'Orangensaft', 'Jus d’orange', 'Succo d’arancia', 'Zumo de naranja', 'Sinaasappelsap', 'Sok pomarańczowy'],
  ['Avocados', 'Avocados', 'Avocados', 'Avocats', 'Avocado', 'Aguacates', 'Avocado’s', 'Awokado'],
  ['Rice', 'Rice', 'Reis', 'Riz', 'Riso', 'Arroz', 'Rijst', 'Ryż'],
  ['Garlic', 'Garlic', 'Knoblauch', 'Ail', 'Aglio', 'Ajo', 'Knoflook', 'Czosnek'],
  ['Parmesan', 'Parmesan', 'Parmesan', 'Parmesan', 'Parmigiano', 'Parmesano', 'Parmezaan', 'Parmezan'],
  ['Tomato pasta', 'Tomato pasta', 'Tomatennudeln', 'Pâtes à la tomate', 'Pasta al pomodoro', 'Pasta con tomate', 'Pasta met tomaat', 'Makaron z pomidorami'],
  ['sentence', 'we’re out of butter, 2 avocados and 500 g rice', 'Butter ist alle, 2 Avocados und 500 g Reis', 'plus de beurre, 2 avocats et 500 g de riz', 'è finito il burro, 2 avocado e 500 g di riso', 'no queda mantequilla, 2 aguacates y 500 g de arroz', 'boter is op, 2 avocado’s en 500 g rijst', 'skończyło się masło, 2 awokado i 500 g ryżu'],
  ['recap', 'A calm week: one shop, and nothing ran out. Milk is what you buy most often.', 'Eine ruhige Woche: ein Einkauf, und nichts ist ausgegangen. Milch kaufst du am häufigsten.', 'Une semaine calme : une seule fois aux courses, et rien n’a manqué. Le lait est ce que tu achètes le plus souvent.', 'Una settimana tranquilla: una sola spesa, e non è finito niente. Il latte è quello che compri più spesso.', 'Una semana tranquila: una sola compra, y no ha faltado nada. La leche es lo que más compras.', 'Een rustige week: één keer boodschappen, en niets raakte op. Melk koop je het vaakst.', 'Spokojny tydzień: jedne zakupy i niczego nie zabrakło. Najczęściej kupujesz mleko.'],
  ['shop 1', 'Green Market', 'Grüner Markt', 'Marché Vert', 'Mercato Verde', 'Mercado Verde', 'Groene Markt', 'Zielony Rynek'],
  ['shop 2', 'Corner Shop', 'Eckladen', 'Épicerie du Coin', 'Bottega sotto Casa', 'Tienda de la Esquina', 'Buurtwinkel', 'Sklep na Rogu'],
  ['shop 3', 'City Market', 'Stadtmarkt', 'Marché Central', 'Mercato Centrale', 'Mercado Central', 'Stadsmarkt', 'Rynek Miejski'],
  ['shop 4', 'Farm Shop', 'Hofladen', 'La Ferme', 'La Fattoria', 'La Granja', 'Boerderijwinkel', 'Sklep u Rolnika'],
]);
