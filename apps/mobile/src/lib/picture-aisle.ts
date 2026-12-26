import type { ItemCategory } from '@korb/shared';

/**
 * Which aisle the thing in a picture is in.
 *
 * lib/picture-words knows some ten thousand names in seven languages, and the
 * aisle table a few hundred. So "Rosmarin", "celery" and "judías verdes" had a
 * photograph and were filed under Other, until the AI had been asked about each
 * of them, one at a time, and for somebody without an account for good.
 *
 * Every picture has exactly one aisle; scripts/check-item-picture holds the two
 * lists together. ("frozen-fish-fillets" is with the fish: its words are "fish
 * fillet" in seven languages, and the word "frozen" files it by itself.)
 * Where a name can be either ("Paprika"), item-category decides
 * before this is asked.
 */
const AISLES: Record<Exclude<ItemCategory, 'other'>, string> = {
  fruit_veg:
    'acorn-winter-squash apple apricot arugula asian-pear avocado baby-corn banana bartlett-pear basil bean-sprouts beet bell-pepper ' +
    'bitter-melon black-currant blackberry blueberry bok-choy breakfast-radish broccoli broccolini brown-mushrooms brussels-sprout ' +
    'bulb-fennel butternut-winter-squash cabbage california-arizona-pink-red-grapefruit cantaloupe-melon carrot cassava cauliflower ' +
    'celeriac celery chanterelle-mushroom chayote chestnut chili-pepper chinese-cabbage chive cilantro clementine coconut coriander corn cranberry ' +
    'cucumber curry-leaves daikon dill donut-peach dragon-fruit drumstick-leaf drumstick-pod edamame eggplant endive enoki-mushroom fig ' +
    'fresh-herb-mix fresh-mint fresh-porcini frisee galangal galia-melon garlic ginger-root globe-artichoke gooseberry granny-smith-apple ' +
    'grape-tomato green-bean green-bell-pepper green-hot-chili-pepper green-kiwifruit green-onion green-plantain greengage guava ' +
    'habanero-pepper honeydew-melon iceberg-lettuce jackfruit jalapeno japanese-persimmon jerusalem-artichoke kabocha-squash kaffir-lime-leaves ' +
    'kale kohlrabi kumquat leek lemon lemon-balm lemongrass lettuce lime lingonberry lotus-root lychee mache mango mangosteen melon microgreens ' +
    'mirabelle-plum morel-mushroom mulberry nectarine okra onion orange oyster-mushroom papaya parsley parsnip pea pineapple plum ' +
    'pomegranate pomelo potato pumpkin purple-asparagus purple-passion-fruit quince radicchio rambutan raspberry red-cabbage ' +
    'red-hot-chili-pepper red-onion rhubarb romaine-lettuce romanesco rosemary rutabaga sage savoy-cabbage shallot ' +
    'shiitake-mushroom snow-pea sorrel soup-greens spinach spring-mix starfruit strawberry sweet-cherry sweet-potato swiss-chard taro tarragon ' +
    'thai-basil thyme tomatillo tomato turnip water-chestnut watercress watermelon white-asparagus white-mushroom wild-garlic yam ' +
    'yellow-bell-pepper yellow-peach yellow-squash yuzu zucchini',
  dairy_eggs:
    'almond-milk american-cheese appenzeller blue-cheese brie burrata butter buttermilk camembert cheddar-cheese commercial-hummus cottage-cheese cream ' +
    'cream-cheese edam-cheese egg feta fresh-yeast goat-cheese gorgonzola gouda-cheese grated-parmesan-cheese gruyere-cheese guacamole halloumi manchego ' +
    'mascarpone milk mini-mozzarella-balls mozzarella-cheese paneer parmesan-cheese pecorino-romano quail-whole-egg quark raclette raita ricotta skyr ' +
    'smoked-tofu sour-cream swiss-cheese tempeh tofu tzatziki yogurt',
  meat_fish:
    'alaska-pollock-fish atlantic-herring-fish baby-octopus bacon bacon-bits beef beef-liver beef-roast beef-shank beef-steak beef-stew-meat beef-strips ' +
    'beef-tenderloin black-forest-ham blood-pudding bockwurst branzino bratwurst bresaola calamari canadian-bacon carp-fish caviar chicken-breast ' +
    'chicken-drumstick chicken-liver chicken-thighs chicken-wing chorizo clam cod crab crawfish dorade dover-sole duck duck-breast frozen-fish-fillets fish-roe fresh-ham ' +
    'goose ground-beef ground-chicken ground-lamb ground-pork ground-turkey halibut hot-dog kielbasa lamb lamb-chops lamb-leg langoustine leberkase ' +
    'liverwurst lobster mackerel mini-sausages minute-steak mortadella mussel oxtail oyster pancetta pastrami pepperoni pickled-herring plaice pork ' +
    'pork-belly pork-chops pork-hock pork-loin pork-ribs pork-schnitzel pork-shoulder prosciutto rabbit ribeye-steak salami salmon sausage scallop ' +
    'serrano-ham shrimp smoked-mackerel smoked-salmon smoked-trout speck surimi-fish swordfish tilapia trout tuna turkey turkey-breast veal venison-loin ' +
    'weisswurst whole-chicken',
  bakery:
    'bagel baguette bread brioche chapati ciabatta crepes croissant danish-pastry dinner-roll english-muffin flatbread focaccia garlic-bread hamburger-bun ' +
    'hot-dog-bun kaiser-roll ladyfingers lebkuchen muffin multigrain-bread naan pain-au-chocolat panettone paratha phyllo-dough pita-bread pizza-dough pretzel ' +
    'puff-pastry pumpernickel rye-bread scone shortcrust-pastry sourdough-bread stollen toast tortilla waffles white-bread whole-wheat-bread',
  pantry:
    'agave-nectar aioli ajvar ajwain allspice almond-butter almond-flour almonds amchur anise-seed apple-cider-vinegar applesauce apricot-jams-preserve ' +
    'arborio-rice artichoke-hearts-canned asafoetida avocado-oil baba-ganoush baking-powder baking-soda balsamic-glaze balsamic-vinegar bamboo-shoot ' +
    'barbecue-sauce barbecue-seasoning barley bay-leaf beans beef-broth-cubed-dry-soup black-beans black-cardamom black-eyed-pea black-pepper black-rice ' +
    'black-tea blueberry-preserves borlotti-bean breadcrumbs breadsticks brown-long-grain-rice brown-sugar buckwheat bulgur butter-bean canned-black-beans ' +
    'canned-chickpeas canned-coconut-milk canned-corn canned-diced-tomatoes canned-kidney-beans canned-lentils canned-salmon canned-sardines canned-tomatoes ' +
    'canned-white-beans capers caramel-sauce caraway-seed cardamom cashew cashew-butter chaat-masala chai-tea chamomile-tea chana-dal cheese-sauce chia-seed ' +
    'chicken-broth chickpea-flour chickpeas chili-crisp chili-oil chili-powder chili-sauce chimichurri chinese-five-spice chocolate-chips ' +
    'chocolate-hazelnut-spread cinnamon cinnamon-stick cocoa-powder coconut-flakes coconut-milk coconut-oil coffee-beans condensed-milk cooking-spray ' +
    'cornichons cornmeal cornstarch cranberry-sauce croutons cumin curry-powder dark-chocolate dijon-mustard dried-apricots dried-basil dried-cranberries ' +
    'dried-dates dried-dill dried-fava-bean dried-figs dried-leaves dried-mango dried-mint dried-mushrooms dried-parsley dried-rosemary dried-shrimp dried-thyme ' +
    'dry-couscous dry-japanese-soba-noodle dulce-de-leche egg-noodle elbow-macaroni espresso falafel farfalle fennel-seed fenugreek flaxseed flour ' +
    'food-coloring fried-shallots fusilli garam-masala garlic-paste garlic-powder gelatin ghee ginger-paste glass-noodles gnocchi gochujang golden-syrup ' +
    'granola grape-leaf grapeseed-oil green-chutney green-curry-paste green-tea ground-coffee ground-coriander ground-cumin ground-ginger ground-nutmeg ' +
    'harissa hazelnut hearts-palm hemp-hearts herbal-tea-blend herbs-de-provence hoisin-sauce honey horseradish-sauce hot-sauce instant-espresso-powder ' +
    'italian-seasoning jam japanese-curry-roux jelly juniper-berry kalamata-olives ketchup kidney-bean kimchi kombu lard lasagne-sheets lemon-juice lentils ' +
    'macadamia-nut malt-vinegar mango-chutney maple-syrup marjoram masoor-dal matcha-powder mayonnaise milk-chocolate millet mint-sauce mirin miso-paste ' +
    'mixed-nuts mixed-olives muesli mung-bean-whole mustard-seed nigella-seed nori nutritional-yeast oats olive-oil onion-powder orange-marmalade orecchiette ' +
    'oregano orzo oyster-sauce palm-sugar paprika peanut-oil peanuts pecan penne peppermint-tea pesto-refrigerated-sauce pickle-relish pickled-beet ' +
    'pickled-ginger pickled-jalapenos pickled-red-onion pine-nuts-mediterranean pink-himalayan-salt piri-piri-sauce pistachio polenta pomegranate-molasses ' +
    'poppy-seeds potato-starch powdered-sugar prawn-crackers preserved-lemon prunes puffed-rice pumpkin-seeds puy-lentils quinoa raisins ramen-noodles ' +
    'ranch-dressing raspberry-preserves red-curry-paste red-pepper-flakes red-rice red-wine-vinegar rice rice-flour rice-noodles rice-vinegar rigatoni ' +
    'roasted-red-peppers rooibos-tea rose-water rye-flour saffron salsa salsa-verde salt sambal-oelek sardines-in-oil sauerkraut semolina-flour sesame-oil ' +
    'sesame-seed sliced-almonds smooth-peanut-butter soy-sauce spaetzle spaghetti spelt sprinkles sriracha star-anise stevia sugar sumac sun-dried-tomato ' +
    'sunflower-oil sunflower-seeds sushi-rice sweet-chili-sauce sweet-popcorn sweet-sour-sauce szechuan-peppercorn taco-seasoning taco-shells tagliatelle ' +
    'tahini tamarind tamarind-chutney tapenade tapioca-starch tartar-sauce teriyaki-sauce tomato-paste tomato-puree tomato-sauce toor-dal tortilla-chips ' +
    'trail-mix treacle truffle-oil tuna-in-oil turmeric tvp udon-noodles urad-dal vanilla-extract vanilla-paste vanilla-powder vegetable-broth vegetable-oil ' +
    'vinaigrette wakame-seaweed walnuts wasabi-paste water-crackers white-beans white-chocolate white-pepper white-wine-vinegar whole-cloves ' +
    'whole-grain-mustard whole-grain-wheat-flour wild-rice worcestershire-sauce yeast yellow-lentils yellow-mustard zaatar-blend',
  frozen:
    'fish-sticks frozen-blueberries frozen-broccoli frozen-corn frozen-fries frozen-mixed-berries frozen-peas frozen-raspberries ' +
    'frozen-shrimp frozen-spinach frozen-strawberries frozen-vegetables ice pelmeni pierogi vanilla-ice-cream',
  drinks:
    'amaretto aperol apple-juice beer brandy campari cold-brew-coffee cranberry-juice gin ginger-beer kombucha orange-juice pineapple-juice ' +
    'pomegranate-juice red-wine rose-wine rum sake sparkling-water stout tomato-juice tonic-water vermouth vodka water whiskey white-wine',
  household:
    'air-freshener all-purpose-cleaner aluminum-foil balloons batteries candles cat-food cat-litter cat-treats clear-tape clothespins coffee-filters ' +
    'dental-sticks dish-soap dishwasher-rinse-aid dishwasher-salt dishwasher-tablets disinfectant-spray dog-food dog-treats dustpan fabric-softener ' +
    'floor-cleaner freezer-bags glass-cleaner glue-stick laundry-detergent light-bulbs microfiber-cloths oven-cleaner oxygen-bleach packing-tape ' +
    'paper-towels parchment-paper pet-waste-bags plastic-cutlery plastic-wrap recycling-bags rubber-gloves scrub-brushes sponges stain-remover ' +
    'toilet-bowl-cleaner toilet-paper toothpicks trash-bags wrapping-paper',
  personal_care:
    'antiseptic-cream baby-shampoo baby-wipes bandages bar-soap body-lotion body-wash conditioner cotton-pads cotton-swabs dental-floss deodorant ' +
    'diaper-cream diapers eye-drops face-cream face-toner face-wash feminine-pads fever-reducer hair-dye hair-gel hair-ties hand-cream hand-sanitizer ' +
    'hand-soap lip-balm makeup-remover mouthwash pacifiers pain-reliever panty-liners razors shampoo shaving-cream sunscreen tampons tissues ' +
    'toothbrushes toothpaste vitamin-c',
};

/**
 * Common names that have no photograph, and where they are kept. Folded, as in
 * lib/picture-words.
 */
const NO_PICTURE: Partial<Record<ItemCategory, string>> = {
  fruit_veg:
    'bouquet garni,bouquets garnis,menta,parsley root,petersilienwurzel,wurzelpetersilie,persil racine,peterseliewortel,korzen pietruszki,bottle gourd,lauki,dudhi,ridge gourd,snake gourd,drumsticks vegetable,moringa pods,fenugreek leaves,fresh fenugreek leaves,methi leaves,fresh methi leaves,' +
    'korzenia pietruszki,pietruszki korzen,radice di prezzemolo,elderflower,holunderbluten,salsify,schwarzwurzeln,puntarelle,friarielli,cime di rapa,grelos',
  dairy_eggs:
    'margarine,margaryna,margaryny,margarina,reblochon,stracchino,scamorza,provola,crescenza,taleggio,caciocavallo,cantal,' +
    'morbier,idiazabal,cabrales,mimolette,leicester,red leicester,double gloucester,wensleydale,oscypek,bundz,vla,custard,vanillevla,khoya,khoa,mawa',
  meat_fish:
    'fleischwurst,lyoner,shoarmareepjes,shoarmavlees,gyros,gyrosfleisch,sucuk,nduja,lardo,lonzino,cotechino,andouillette,rillettes,' +
    'kaszanka,parowek,kabanosy,kabanosow,anchoas frescas,boquerones,sardinas frescas,sepia,seppie,pomfret,rohu,rohu fish,bone in chicken',
  bakery: 'wraps,pitas,brioche buns,hamburger buns,crumpets,krentenbollen,beschuit,' +
    'biscuits,digestive biscuits,digestives,graham crackers,graham cracker crumbs,kekse,butterkekse,petit beurre,petits beurre,' +
    'galletas maria,galletas,biscotti secchi,biscotti digestive,speculoos,speculaas,koekjes,biscuitjes,herbatniki,herbatnikow',
  pantry:
    'vanillezucker,vanillinzucker,vanilla sugar,vanillin sugar,sucre vanille,sucre vanilline,vanillesuiker,zucchero vanigliato,vanillina,' +
    'azucar avainillado,azucar vainillado,cukier wanilinowy,cukru wanilinowego,cukier waniliowy,cukru waniliowego,cukier z wanilia,vanilleschote,' +
    'vanilleschoten,vanilla pods,vanilla beans,vanillestokje,vanillestokjes,bacca di vaniglia,bacche di vaniglia,' +
    'gousse de vanille,vaina de vainilla,vainas de vainilla,laska wanilii,laski wanilii,wanilii,custard powder,birds custard powder,' +
    'puddingpulver,vanillepuddingpulver,vanillepudding,custardpoeder,vanillepuddingpoeder,budyn waniliowy,budyniu waniliowego,budyn,cream of tartar,' +
    'weinstein,creme de tartre,fish sauce,vissaus,fischsauce,fischsosse,sauce poisson,nuoc mam,sauce nuoc mam,salsa de pescado,salsa di pesce,sos rybny,' +
    'sosu rybnego,speculaaskruiden,koekkruiden,lebkuchengewurz,quatre epices,przyprawa do piernika,przyprawy do piernika,pumpkin spice,mixed spice,' +
    'split peas,yellow split peas,green split peas,spliterwten,schalerbsen,pois casses,piselli spezzati,guisantes partidos,groch luskany,grochu luskanego,' +
    'groch,grochu,noras,garrofon,pimientos choriceros,' +
    'celery seed,celery seeds,celery salt,' +
    'selleriesamen,fond de veau,rinderfond,kalbsfond,kalfsfond,bouillon de boeuf,brodo di manzo,' +
    'caldo de carne,bulion wolowy,bulionu wolowego,olio di colza,' +
    'aceite de colza,raapolie,marzipan,massepain,mazapan,marzapane,marsepein,marcepan,marcepanu,yeast extract,liquid smoke,xanthan gum,' +
    'lebensmittelfarbe,zimtzucker,sahnesteif,tortenguss,gelierzucker,geleisuiker,pudding mix,pie filling,' +
    'mace,blade mace,mace blades,ground mace,javitri,macis,muskatblute,foelie,macia,kwiat muszkatolowy,dried rose petals,rose petals,rosenblatter,getrocknete rosenblatter,petales de rose,' +
    'petalos de rosa,petali di rosa,rozenblaadjes,platki rozy,papad,papadum,papadums,poppadoms,sambar powder,sambar masala,rasam powder,chana masala powder,kewra water,kewra essence,' +
    'tapioca pearls,sabudana,sago,flattened rice,mustard oil,dry mango powder,stone flower,black salt,kala namak',
  drinks:
    'sherry,dry sherry,marsala,limoncello,cidre,cidre brut,cidre doux,cider,dry cider,sidra,apfelwein,grand marnier,cointreau,triple sec,kirsch,kirschwasser,' +
    'armagnac,grappa,madeira,vin santo,vino marsala,shaoxing wine,cooking wine,kochwein,weinbrand,spirytus,spirytusu,likier,likieru,baileys,kahlua',
};

export const NAMED_AISLE: ReadonlyMap<string, ItemCategory> = new Map(
  (Object.keys(NO_PICTURE) as ItemCategory[]).flatMap((aisle) => NO_PICTURE[aisle]!.split(',').map((name) => [name, aisle] as const)),
);

export const PICTURE_AISLE: ReadonlyMap<string, ItemCategory> = new Map(
  (Object.keys(AISLES) as (keyof typeof AISLES)[]).flatMap((aisle) => AISLES[aisle].split(' ').map((slug) => [slug, aisle] as const)),
);
