// Manuel utilisateur : toutes les explications détaillées, à un seul endroit. Les panneaux de
// l'application n'en gardent qu'une ligne et un bouton « 📖 » qui ouvre la bonne section.
import { aboutLine } from './version.js';
import { dialog } from './ui.js';

const SECTIONS = [
  ['demarrer', 'Démarrer'],
  ['bibliotheque', 'Bibliothèque et traitements par lot'],
  ['redresser', 'Redresser une photo'],
  ['objectifs', 'Objectifs (assemblage)'],
  ['liens', 'Liens entre photos'],
  ['relief', 'Relief (effet 3D dans le casque)'],
  ['visionneuse', 'Visionneuse et casque VR'],
  ['scenario', 'Scénarios de visite'],
  ['plan', 'Plan'],
  ['piece', 'Plan des pièces'],
  ['video', 'Vidéos 360'],
  ['parcours', 'Parcours partagé'],
  ['exporter', 'Exporter, conserver, transférer'],
  ['raccourcis', 'Raccourcis'],
];

const MANUAL = `
<section id="man-demarrer"><h3>Démarrer</h3>
<ul>
  <li><b>Importer</b> : bouton « Importer » (photos), « 💾 Carte micro SD (dossier) » (tout un dossier d’un coup, par exemple <code>DCIM</code> de la carte micro SD de la Gear 360) ou glisser-déposer. Les doubles fisheye de la Gear 360 sont détectés et assemblés automatiquement en équirectangulaire (7776 × 3888 par défaut, 7200 × 3600 comme Samsung dans ⚙ Réglages), avec les métadonnées « photosphère » lues par Google Photos, Facebook ou les visionneuses VR.</li>
  <li>La caméra ne transfère pas ses photos en Bluetooth : passez par la carte micro SD (lecteur USB-C sur le téléphone, ou PC).</li>
  <li><b>Dossier de travail</b> (Chrome / Edge sur PC) : PhotoSphère lit vos photos d’origine dans un dossier, sans jamais les modifier, et y enregistre automatiquement le fichier de réglages <code>photosphere.json</code>.</li>
  <li><b>Plusieurs dossiers de travail</b> : « 🔀 Changer de dossier de travail » enregistre le dossier en cours, puis propose les dossiers déjà utilisés et « 📂 Ouvrir un autre dossier… ». Chaque dossier garde sa propre bibliothèque dans le navigateur (photos converties, réglages, plan, reliefs) : on passe de l’un à l’autre sans reconversion, rien n’est mélangé et rien n’est écrit dans l’autre dossier. On reprend là où l’on s’était arrêté : visionneuse, éditeur (avec son onglet) ou plan, sur la même photo et dans la même direction. Cet endroit est aussi noté dans <code>photosphere.json</code> : sur un autre PC, la première ouverture du dossier y reprend également.</li>
  <li><b>Libérer l’espace</b> d’un dossier (dans la même fenêtre) : ses photos converties et ses reliefs sont effacés du navigateur ; le dossier sur le disque n’est pas touché et <code>photosphere.json</code> garde tous les réglages. Ses photos sont relues et reconverties à la prochaine ouverture.</li>
  <li><b>Renommer aussi les fichiers</b> (option dans ⚙ Réglages) : renommer une photo renomme son fichier dans le dossier. Si le dossier n’était pas relié (ou pas reconnecté) à ce moment-là, le renommage est rattrapé à la synchronisation suivante avec le dossier ; les cartes de relief suivent, et celles d’un fichier qui n’existe plus sont effacées.</li>
  <li><b>Sécurité du travail</b> : à la réouverture, l’accès au dossier doit souvent être reconfirmé (« 📁 Reconnecter ») ; tant qu’il ne l’est pas, rien n’est écrit dans le dossier (un message le signale). Si le <code>photosphere.json</code> du dossier est différent du travail en cours (dossier pas encore synchronisé, version plus ancienne…), PhotoSphère <b>demande</b> avant de le charger : « Garder mon travail » (il est alors réécrit dans le dossier) ou « Charger le fichier ». La version écartée est toujours gardée.</li>
  <li><b>Sauvegardes automatiques</b> (⚙ Réglages) : une copie du travail est faite à chaque ouverture et avant chaque chargement d’un fichier de réglages (les 12 dernières) ; « Restaurer » y revient.</li>
  <li>Sur smartphone, ajoutez PhotoSphère à l’écran d’accueil : plein écran et utilisation hors connexion. Les photos restent sur l’appareil.</li>
</ul></section>

<section id="man-bibliotheque"><h3>Bibliothèque et traitements par lot</h3>
<ul>
  <li>Cliquez le nom d’une photo pour la <b>renommer</b> ; la recherche ignore majuscules et accents.</li>
  <li><b>Sélection</b> : cochez la case en haut à droite des vignettes ; <b>Maj + clic</b> sur une autre case (ou vignette) sélectionne toutes les photos entre les deux ; <b>Ctrl + clic</b> sur une vignette la coche ou la décoche sans l’ouvrir ; « ☑ Tout sélectionner » prend les photos affichées par la recherche ; un <b>double-clic hors des photos</b> désélectionne tout. Les boutons et la recherche restent en haut de l’écran quand on fait défiler les photos. Sur chaque vignette, <b>⊥</b> indique une photo redressée et <b>N</b> (rouge) un nord indiqué ; pâles et barrés, ce n’est pas encore fait. Avec une sélection :
    <ul>
      <li><b>✨ Redresser (auto)</b> : redressement automatique d’après les verticales (murs, portes, meubles) de chaque photo ; refusé au-delà de 15° (verticales peu fiables). Les photos déjà redressées (bascules non nulles, à la main ou automatiquement) sont ignorées ; le cap (nord) seul ne compte pas. Les photos corrigées sont ensuite reconverties.</li>
      <li><b>🧠 Calculer le relief</b> : carte de profondeur par IA pour le casque (voir <a href="#man-relief">Relief</a>). Faites-le après le redressement.</li>
      <li><b>🗑 Supprimer</b>.</li>
    </ul>
    Un bilan liste chaque photo traitée ; « Arrêter » interrompt après la photo en cours.</li>
  <li>Les badges indiquent l’état : conversion, liens (🔗), relief calculé (🧊).</li>
</ul></section>

<section id="man-redresser"><h3>Redresser une photo</h3>
<p>Une photo prise caméra penchée a un horizon ondulé et des verticales obliques. Objectif : ligne orange (horizon) plate et verticales droites ; vérifiez avec la grille et la vue à plat.</p>
<ul>
  <li><b>✨ Auto (verticales)</b> : PhotoSphère repère les bords verticaux des murs, portes et meubles et redresse la photo. Fonctionne en intérieur ; refusé au-delà de 15°.</li>
  <li><b>📏 Horizon : 2 points</b> : cliquez deux points de l’horizon réel (mer, plaine), si possible éloignés d’environ 90°.</li>
  <li><b>📐 Verticales</b> : cliquez le haut puis le bas d’un élément vertical (angle de mur, poteau, encadrement), puis d’un second, de préférence dans une autre direction. Avec une seule ligne, « Appliquer ».</li>
  <li><b>Bascules</b> : avant / arrière et gauche / droite <i>par rapport au centre de la vue affichée</i>. Tournez la vue vers un mur, basculez jusqu’à ce que ses verticales soient droites.</li>
  <li><b>Nord / cap</b> : la caméra n’a pas de boussole. « 🧭 Indiquer le nord » puis touchez sa direction dans l’image ; le « N » rouge s’y place, le curseur de cap affine. Avec le même nord sur toutes les photos, la direction est conservée en passant de l’une à l’autre, et le plan est juste.</li>
  <li><b>↶ Défaire</b> (Ctrl + Z) annule la dernière action.</li>
</ul></section>

<section id="man-objectifs"><h3>Objectifs (assemblage)</h3>
<p>Le calibrage automatique est fait à l’import : il aligne les deux objectifs sur la couture, égalise leur exposition et <b>mesure l’assombrissement du bord des objectifs</b> (vignettage) sur chaque photo, d’après la bande où les deux objectifs voient la même chose : plus de traînée sombre le long de la jonction, même sur un plafond blanc. Relancez « 🎯 Calibrage automatique » après une modification. Si la couture reste visible, ajustez à la main le rayon et la rotation de chaque objectif. Les objets très proches de la caméra (la main) restent légèrement dédoublés : c’est la parallaxe entre les deux objectifs. « ⭐ Calibrage par défaut » mémorise les valeurs pour les prochains imports de cet appareil.</p></section>

<section id="man-liens"><h3>Liens entre photos</h3>
<ul>
  <li>Un lien est une pastille que l’on touche (ou que l’on fixe du regard dans le casque) pour passer à une autre photo. Dans la visionneuse, elle n’apparaît qu’à l’approche de la souris ou du regard, et elle est d’autant plus petite que ce qu’elle désigne est loin (d’après le relief s’il est calculé, sinon d’après la distance des deux photos sur le plan) ; la souris devient une flèche qui montre le lien le plus proche.</li>
  <li><b>➕ Ajouter un lien</b>, touchez l’endroit (porte, couloir…), choisissez la photo dans les vignettes (Ctrl + molette : taille ; recherche par nom). Le lien retour peut être créé dans l’autre photo.</li>
  <li><b>Cliquez un lien sur l’image</b> : il est sélectionné (orange) et la liste défile pour l’afficher en haut.</li>
  <li><b>Double-cliquez un lien</b> (sur l’image, ou sur son pavé dans la liste) : la photo liée s’ouvre dans l’éditeur, orientée comme à l’arrivée dans la visite (les modifications en cours sont enregistrées).</li>
  <li><b>Ctrl + glisser</b> un lien sur l’image le déplace. Sur smartphone : « ✥ Déplacer » puis touchez le nouvel endroit.</li>
  <li><b>🎯 Vue d’arrivée</b> : orientation de la photo d’arrivée. Par défaut, on arrive dos au lien qui ramène d’où l’on vient (comme en franchissant une porte).</li>
  <li><b>↩ Lien retour</b> : ouvre la photo de destination pour placer le lien qui revient ici (par exemple sur la porte vue depuis la pièce).</li>
  <li><b>Direction d’après le plan</b> : un lien « automatique » suit la position des photos sur le plan ; déplacé à la main, il ne la suit plus.</li>
</ul></section>

<section id="man-relief"><h3>Relief (effet 3D dans le casque)</h3>
<ul>
  <li>Dans le casque, chaque œil voit la photo d’un point légèrement différent. Une intelligence artificielle (Depth Anything V2, exécutée dans le navigateur, sans envoi de la photo) estime la distance de chaque point : murs, sol, plafond, meubles, personnes.</li>
  <li><b>Calcul</b> : onglet « Relief » de l’éditeur, ou par lot depuis la bibliothèque. La première fois, le modèle (27 à 50 Mo) est téléchargé puis gardé par le navigateur. Quelques secondes avec une carte graphique récente (WebGPU), jusqu’à une minute ou deux sinon.</li>
  <li><b>Redresser après le calcul</b> : le relief tourne avec la photo, sans nouveau calcul (dans l’éditeur, par le redressement automatique et en tournant une pièce sur le plan). Au-delà d’un degré de redressement, l’onglet Relief conseille un nouveau calcul (l’IA voit mieux une scène droite), et « 🧠 Calculer le relief » sur une sélection ne refait que ces reliefs-là et ceux qui manquent.</li>
  <li><b>Vérifier</b> : « Colorer selon la distance » — rouge proche, jaune moyen, vert loin, bleu très loin.</li>
  <li><b>Hauteur de l’objectif</b> : l’échelle des distances est déduite du sol ; plus la hauteur indiquée est faible, plus le relief est marqué. Si le sol est peu visible, l’échelle est approximative.</li>
  <li><b>📐 Caler les distances sur la pièce</b> : si la pièce est définie (onglet Pièce : 4 coins du plafond et hauteur sous plafond), l’échelle des distances de l’IA est ajustée pour que murs, sol et plafond tombent sur la pièce ; les points vus au travers des portes et fenêtres (plus loin) et les meubles (plus près) sont écartés. C’est fait automatiquement à l’enregistrement dans l’éditeur, et par « 🧠 Calculer le relief » sur une sélection (même pour les reliefs déjà à jour). L’onglet Relief indique l’échelle, la part des points d’accord, et au centre de la vue la distance du relief et celle de la pièce.</li>
  <li><b>Confort</b> : ce que vous regardez est placé sans décalage entre les yeux (comme quand les yeux convergent) et l’écart entre les deux images est limité. Autour des personnes et objets proches, le fond est prolongé plutôt que d’étirer l’objet. Intensité : ⚙ du casque, « Relief ».</li>
</ul></section>

<section id="man-visionneuse"><h3>Visionneuse et casque VR</h3>
<ul>
  <li><b>👆 Tactile</b> : doigt ou souris (molette : zoom). <b>📱 Bout de bras</b> : bougez le téléphone. <b>🥽 Casque</b> : écran partagé pour casque type Cardboard ; fixez un lien 1,5 s pour y aller, ou appuyez sur le bouton du casque. Un appui à <b>gauche</b> ou à <b>droite</b> de l’écran (boutons latéraux de certains casques) tourne la vue de 30° de ce côté, comme en tournant la tête ; une télécommande Bluetooth fait de même avec ses flèches (Entrée : ouvrir le lien regardé). Une grande flèche accolée au rond de visée montre où se trouve le lien le plus proche ; de plus petites flèches de couleur montrent les liens qui <b>sortent de la pièce</b> : une seule par autre pièce, <b>une couleur par pièce</b> (toujours la même dans la visite). Les liens de la pièce où l’on est sont blancs ; la cible d’un lien a la couleur de sa flèche (pièce indiquée dans l’éditeur, onglet Pièce, ou proposée d’après le nom de la photo). Avec le relief, chaque cible paraît <b>là où l’autre photo a été prise</b> (distance des deux photos sur le plan, échelle comprise), même derrière une porte ou un mur ; sans position sur le plan, elle est posée sur le décor. Le rond de visée et sa flèche paraissent à la plus courte des deux distances : celle de l’objet regardé et celle de la cible désignée. En arrivant sur une photo, les cibles sont visibles mais <b>inactives 1,5 s</b> (atténuées) : on ne repart pas aussitôt vers une autre photo. Sur smartphone, les cibles sont plus petites et leurs noms restent à l’endroit, même téléphone penché ou à l’envers ; les noms s’affichent sans le numéro de prise de vue du début (« 360_0891 salon_1 2 » → « salon_1 2 »), dans le casque comme ailleurs. <b>WebXR</b> si le navigateur le permet.</li>
  <li><b>Réglages du casque</b> (⚙) : champ de vision ; correction des lentilles k1 / k2 (préréglages Cardboard v1 / v2, RAZ) — les lignes droites doivent rester droites jusqu’au bord ; écartement des centres des deux images — chaque œil doit voir le point de visée au centre de sa lentille ; intensité du relief ; <b>inverser les images gauche et droite</b> (pour voir le relief en louchant sur l’écran du téléphone, sans casque : prenez aussi « Sans correction » pour les lentilles) ; <b>taille des cibles</b> et <b>distance d’apparition</b> (par défaut, petites et visibles seulement quand le regard en est à moins de 11°, le champ de vision étant étroit).</li>
  <li><b>Se déplacer dans la pièce</b> (photos dont le relief est calculé) : le pavé en bas à droite (▲ avancer, ▼ reculer, ◀ ▶ pas de côté, ⊙ revenir au point de prise de vue), ou les touches <b>Z Q S D</b> (W A S D sur un clavier QWERTY), tenues. La vue est recalculée depuis l’endroit où l’on se tient : les objets proches se décalent devant le fond comme en vrai. On reste à <b>1 m au plus</b> du point de prise de vue, et l’on s’arrête avant de traverser le décor : derrière les objets proches, ce que l’appareil n’a pas vu est reconstitué (étirements et flou possibles, surtout près du maximum). Dans un <b>casque WebXR à suivi de position</b> (Quest…), il suffit de bouger la tête ou de faire un pas ; au casque type Cardboard, sur Android avec ARCore, cochez dans ⚙ <b>« Suivi de la tête par la caméra »</b> (ou « 📷 Lancer le suivi par la caméra ») : la caméra arrière du téléphone, qui dépasse du casque, donne la position réelle de la tête (comme dans Sideris), et l’on se déplace en bougeant vraiment ; le bouton du casque ouvre le lien regardé, la touche Retour du téléphone quitte ce mode. La caméra doit voir des détails (pas un mur uni) ; si elle décroche, on reste à la dernière position. Le téléphone doit être en paysage (rotation automatique active). Sans ARCore, les flèches ↑ / ↓ d’une télécommande font un pas en avant ou en arrière. En suivant un lien, on avance d’abord vers l’autre photo (<b>travelling</b>, aussi dans les casques), puis elle s’ouvre en fondu ; on arrive à son point de prise de vue.</li>
  <li><b>Circuler entre les photos d’une même pièce</b> (fusion) : quand une autre photo de la pièce a aussi son relief, qu’elle est liée dans les deux sens et placée sur le plan (échelle indiquée), on peut marcher jusqu’à son point de prise de vue en avançant vers elle. Elle se charge dès qu’on se dirige vers elle ; les deux photos sont alors vues depuis l’endroit où l’on se tient et mélangées : la plus proche compte davantage, et là où l’une n’a pas vu la scène (derrière un meuble), l’autre comble le trou. Passé le milieu, elle devient la photo affichée (son nom, ses liens), sans fondu. On reste dans un couloir d’environ 60 cm entre les deux points de prise de vue, ou à 1 m autour de chacun. L’alignement des deux photos vient de la direction de leurs liens et du plan : plus ils sont précis (lien posé exactement sur l’appareil de l’autre photo, photos bien placées), moins on voit de dédoublement. Ce mélange demande plus de calcul : il peut être moins fluide sur un téléphone ancien.</li>
  <li>« ✏ Éditer » ouvre l’éditeur sur la photo affichée ; « 🗺 Plan » revient directement au plan ; ☰ : liste des photos avec recherche.</li>
</ul></section>

<section id="man-scenario"><h3>Scénarios de visite</h3>
<ul>
  <li>Dans la visionneuse, <b>🎞 Scénarios</b> → <b>⏺ Enregistrer un scénario</b> : déplacez-vous (vue, liens), puis <b>⏹ Terminer</b> et donnez-lui un nom. Les photos parcourues et la direction du regard sont enregistrées (les temps de chargement ne comptent pas).</li>
  <li><b>▶</b> rejoue le scénario : les photos s’enchaînent comme enregistré, et en tactile la vue suit l’enregistrement (au bout de bras et dans le casque, la tête reste libre : seules les photos changent, orientées comme à l’enregistrement ; les cibles ne s’ouvrent pas au regard pendant la lecture). Toucher la vue (ou ⏹ Reprendre la main, ou le bouton du casque) arrête la lecture ; à la fin, on <b>continue librement</b>.</li>
  <li><b>🔗</b> donne le lien à envoyer : il ouvre le parcours partagé et joue le scénario dès l’ouverture. Depuis la bibliothèque, il faut avoir indiqué le dossier Google Drive du parcours (Dossier de travail, copie sur Google Drive) et l’avoir synchronisé ; un visiteur d’un parcours ouvert par son lien peut aussi enregistrer et envoyer ses propres scénarios.</li>
  <li>Les scénarios sont rangés avec le plan, donc dans <code>photosphere.json</code> : un parcours partagé les propose aussi dans 🎞 Scénarios.</li>
</ul></section>
<section id="man-plan"><h3>Plan</h3>
<ul>
  <li>Nord en haut. Photos en sphères (Ctrl + glisser : les faire tourner) ou en rectangles ; chaque lien part de son point de contact dans la photo, que l’on peut faire glisser.</li>
  <li><b>Un clic sur une photo</b> l’affiche en grand (×8 par défaut, réglable avec « 🔍 × » dans la barre du plan), avec son nom modifiable (Entrée pour valider, Échap pour annuler) ; elle reprend sa taille dès qu’on la déplace, ou par un clic dans le vide ou Échap.</li>
  <li><b>Supprimer un lien</b> : cliquez son trait (ou son point de contact) ; il passe en rouge et la barre propose de le supprimer dans les deux sens ou dans un seul. Touche Suppr : les deux sens. Les photos restent à leur place sur le plan.</li>
  <li><b>Relier</b> : « 🔗 Relier » ou déposer une photo sur une autre crée deux liens automatiques réciproques ; déplacer une photo réoriente ces liens. Un lien à sens unique (l’autre sens supprimé) est prolongé d’un trait fin pointillé jusqu’à la photo où il mène. Double-clic : voir la photo.</li>
  <li><b>Photos non placées</b> : elles attendent dans une zone à part. Glissez-en une n’importe où sur le plan pour la placer (sans lien, à relier plus tard), ou sur une photo pour les relier. Ramenée dans la zone, une photo placée sans lien en ressort du plan.</li>
  <li><b>Dessin</b> (fond blanc) :
    <ul>
      <li><b>✏ Traits</b> : un clic par angle de mur ; double-clic ou Échap pour finir. Accroches aux extrémités et à l’horizontale / verticale (Alt : sans accroche). <b>Glissez un trait ou une extrémité</b> pour le déplacer : les murs raccordés suivent.</li>
      <li><b>✥ Déplacer</b> : déplacer des traits, extrémités et textes sans risque d’en tracer de nouveaux.</li>
      <li><b>T Texte</b> : un clic pour écrire (nom de pièce), clic sur un texte pour le modifier (vide = supprimé), glisser pour le déplacer ; quatre tailles.</li>
      <li><b>⌫ Effacer</b> un trait ou un texte ; <b>↶ Défaire</b> (Ctrl + Z).</li>
    </ul></li>
</ul></section>

<section id="man-piece"><h3>Plan des pièces</h3>
<p>PhotoSphère dessine chaque pièce (rectangulaire) sur le plan, y place ses photos à leur vraie position et les relie, d’après les <b>coins du plafond</b> : ils restent visibles même dans une pièce encombrée.</p>
<ul>
  <li><b>Nord</b> : réglez-le d’abord sur chaque photo (onglet Redresser) : c’est lui qui permet d’aligner les photos d’une même pièce.</li>
  <li><b>Éditeur, onglet « Pièce »</b> : donnez le nom de la pièce (le même pour toutes ses photos ; il est proposé d’après le nom de la photo : par défaut les mots à partir du 2e, jusqu’au premier qui n’est qu’un numéro, « _ » remplacés par des espaces — « 360_0884 salon 1 » → « salon », « 360_0896 salle_à_manger_2 1 » → « salle à manger 2 » ; réglable dans ⚙ Réglages), puis <b>« 📐 Cliquer les 4 coins du plafond »</b> (là où deux murs rencontrent le plafond, en tournant la vue), ou <b>« ✨ Détecter »</b> pour une proposition automatique. La ligne rouge en pointillés relie les coins : elle doit suivre la jonction plafond / mur ; faites glisser un coin (seul) pour le corriger. Sous chaque coin rouge, un <b>coin bleu</b> marque le pied du mur : glissez-le s’il se voit mieux, le coin rouge suit à la verticale. En passant à la photo suivante (‹ ›), l’éditeur reste sur l’onglet Pièce. Le plan utilise le rectangle le plus proche des 4 coins.</li>
  <li><b>Pas dans une pièce</b> (extérieur, couloir, escalier…) : cochez la case en haut de l’onglet ; « Placer les pièces » laisse alors la photo de côté.</li>
  <li><b>Hauteurs</b> : la hauteur sous plafond est commune à toutes les pièces (réglable aussi sur le plan). La hauteur de l’appareil se donne à la main, ou d’un clic sur un <b>coin au sol</b> (le pied d’un angle de mur) : la ligne bleue montre alors la jonction sol / mur prévue.</li>
  <li><b>Plan, « 🏠 Placer les pièces »</b> : chaque pièce est dessinée (murs et nom), ses photos y sont placées et reliées entre elles (liens automatiques). Relancé après une correction (y compris un changement de nom dans l’éditeur), il remplace la pièce. Une pièce dont une photo est déjà placée s’y raccroche ; sinon elle se met à droite. Reliez ensuite les photos d’une pièce à l’autre.</li>
  <li><b>Retoucher une pièce</b> : cliquez un de ses murs (outil ✋ Photos). Glissez son contour pour la déplacer (ses photos suivent), une poignée carrée pour changer sa taille, la poignée ronde pour la tourner (Maj : ses côtés se calent tous les 15° par rapport à la grille). Une poignée carrée avec Maj garde les proportions. Une fenêtre (en bas à gauche) montre son nom, sa largeur et sa longueur : modifiez-les directement ; un nouveau nom passe aussi dans ses photos. Son nom, écrit en petit en bas à gauche de la pièce, se glisse où l’on veut. <b>Supprimer</b> une pièce : « 🗑 Supprimer » dans sa fenêtre (ou touche Suppr) ; au choix, elle est retirée du plan seulement (ses photos gardent leurs coins : « Placer les pièces » la redessinerait) ou aussi de ses photos. Les photos restent à leur place ; Ctrl + Z annule. <b>Tourner une pièce corrige le nord de ses photos</b> (utile quand le nord indiqué dans les photos n’était pas fiable) ; elles sont ensuite reconverties, et <b>leur relief tourne avec elles</b> (pas besoin de le recalculer).</li>
  <li><b>Flèche nord-sud</b> : sur le plan, glissez son centre pour la déplacer et sa pointe N pour l’orienter (Maj : pas de 15°). Les directions des liens automatiques se calculent par rapport à elle.</li>
  <li><b>Échelle</b> : la barre sous la flèche indique une longueur en mètres. Glissez sa poignée ronde pour changer l’échelle : photos, murs, textes et pièces s’écartent ou se rapprochent (les pièces gardent leurs dimensions en mètres), mais les photos gardent leur taille. Pratique quand les photos sont trop grosses pour leurs pièces.</li>
  <li><b>Photo de départ</b> : cliquez une photo du plan, puis « 🚩 Départ ». Elle porte alors le repère vert « Départ ▼ » ; le parcours partagé et la visite exportée commencent par elle. Une petite <b>flèche verte</b>, placée derrière elle et pointée vers elle, indique le sens dans lequel on « entre » (le sens du regard) : faites-la glisser autour de la photo pour le choisir (Maj : pas de 15°).</li>
  <li><b>Retirer une photo du plan</b> : cliquez-la, puis « ⤺ Retirer du plan », ou glissez-la dans la zone des photos non placées. Elle quitte sa pièce, et « Placer les pièces » la laisse de côté. Ses liens sont gardés, mais ni dessinés sur le plan ni proposés pendant la visite (visionneuse, parcours partagé, visite exportée) ; ils reviennent quand on la remet sur le plan. Glissez-la sur le plan pour l’y remettre.</li>
</ul></section>

<section id="man-video"><h3>Vidéos 360</h3>
<ul>
  <li><b>Import</b> : les vidéos .MP4 de la Gear 360 (double fisheye) s’importent comme les photos (bouton Importer, dossier de travail, glisser-déposer). Elles sont lues par le navigateur : le HEVC (H.265) de la Gear 360 passe dans Chrome (PC et Android), pas dans Firefox ; Edge demande l’extension HEVC de Windows.</li>
  <li><b>Une image de la vidéo sert de photosphère</b> : redressement, nord, liens, pièce, plan et relief se règlent sur elle, comme pour une photo. Onglet <b>Vidéo</b> de l’éditeur : choisissez l’instant de cette image (la première par défaut).</li>
  <li><b>Lancement</b> : par un lien <b>« ▶ Vidéo »</b>, une cible comme un lien vers une photo, ou <b>dès l’arrivée</b> (case à cocher). On peut mettre <b>plusieurs</b> liens « ▶ Vidéo » (« ➕ Lien « ▶ Vidéo » », onglets Liens ou Vidéo), les déplacer (✥) ou les supprimer (🗑). <b>En boucle</b> ou non : sans boucle, la vidéo revient à son image à la fin. Pendant la lecture : ⏸ pause, ⏹ retour à l’image ; les liens restent disponibles. </li>
  <li><b>Parcours partagé</b> : les vidéos y sont jouées comme dans PhotoSphère. Le dossier de travail (ou le ZIP « Parcours à partager ») range l’image affichée avant le lancement dans <code>photosphere-relief</code> (<code>…​.affiche.jpg</code>) ; la synchronisation vers Google Drive envoie la vidéo et cette image. Le visiteur ne télécharge la vidéo qu’au moment de la lancer (une seule fois par visite).</li>
</ul></section>

<section id="man-parcours"><h3>Parcours partagé</h3>
<p>Pour faire visiter vos photos sans exporter de gros fichier : on partage le <b>dossier des photos d’origine</b> et la personne le visualise avec PhotoSphère, sur smartphone, PC ou casque.</p>
<ul>
  <li><b>Préparer (sur PC)</b> : le dossier doit contenir les photos d’origine, <code>photosphere.json</code> et, pour le relief, le sous-dossier <code>photosphere-relief</code>. Avec le <b>dossier de travail</b>, PhotoSphère les y range tout seul. Sinon : « ⬇ Exporter → 📦 Parcours à partager », puis décompressez le ZIP dans le dossier des photos.</li>
  <li><b>Visualiser</b> : « 🔗 Parcours partagé » dans la bibliothèque, puis « Choisir le dossier » (PC) ou « Choisir les fichiers » (smartphone : sélectionnez toutes les photos, <code>photosphere.json</code> et le contenu de <code>photosphere-relief</code> ; l’application OneDrive ou Google Drive apparaît dans le sélecteur).</li>
  <li><b>Rapide</b> : la visite s’ouvre tout de suite sur la première photo ; pendant qu’on regarde, les photos liées se chargent en arrière-plan.</li>
  <li><b>Haute définition</b> : les photos d’origine sont assemblées en direct, à pleine résolution (utile dans un casque).</li>
  <li><b>Chaque photo n’est téléchargée qu’une fois par visite</b>, même en repassant plusieurs fois au même endroit et même avec plus de 100 photos : elle est rangée dans le stockage de l’appareil le temps de la visite. <b>Tout est effacé en quittant le parcours</b> (ou en fermant la page) ; ce qu’une visite interrompue aurait laissé est effacé au lancement suivant. Rien n’est ajouté à la bibliothèque.</li>
  <li><b>Par Google Drive, avec un simple lien</b> : mettez le dossier du parcours sur Google Drive, partagez-le en « Tous les utilisateurs qui ont le lien » (lecteur), collez son lien dans « 🔗 Parcours partagé » : PhotoSphère fabrique le <b>lien de visite</b> à envoyer (📋 Copier). Le visiteur l’ouvre sur son smartphone : la visite démarre, sans compte ni connexion. Les photos (originaux intacts) arrivent par le réseau d’images de Google, prévu pour servir beaucoup d’images ; seuls la liste du dossier et <code>photosphere.json</code> passent par l’accès Drive.</li>
  <li><b>Tenir la copie Google Drive à jour</b> : fenêtre « 📁 Dossier de travail » → « ☁ Copie sur Google Drive » : collez le lien du dossier Drive, puis « ☁ Synchroniser vers Google Drive ». Seul ce qui a changé est envoyé (les photos d’origine déjà présentes ne sont jamais renvoyées) ; ce qui n’existe plus dans le dossier de travail va à la corbeille de Drive ; les autres fichiers du dossier Drive ne sont pas touchés. Il faut se connecter à son compte Google (une fois par heure au plus). Première fois : créer un « identifiant client OAuth » dans Google Cloud (même projet que la clé d’API ; type « Application Web », origine autorisée <code>https://cyrille31.github.io</code> ; écran de consentement en mode « Test » avec votre adresse comme utilisateur test), puis le coller dans la fenêtre. Google affiche alors « application non validée » : « Paramètres avancés » → « Accéder à PhotoSphère ».</li>
  <li><b>Par un hébergement web (recommandé pour des visites fréquentes)</b>, par exemple Cloudflare Pages (gratuit) : créez un projet « Pages » par envoi direct de fichiers, déposez-y le dossier du parcours (photos d’origine, <code>photosphere.json</code>, <code>photosphere-relief</code> et le petit fichier <code>_headers</code>, que PhotoSphère écrit dans le dossier de travail et dans le ZIP « Parcours à partager » : il autorise la lecture des fichiers par PhotoSphère). Collez l’adresse obtenue (ex. <code>https://mon-parcours.pages.dev/</code>) dans « 🔗 Parcours partagé » : PhotoSphère fabrique le lien de visite. Après une modification, déposez à nouveau le dossier (nouveau déploiement) : l’adresse ne change pas.</li>
</ul></section>

<section id="man-exporter"><h3>Exporter, conserver, transférer</h3>
<ul>
  <li><b>Visite autonome</b> (.html) : un seul fichier à partager, qui s’ouvre sur smartphone, PC ou casque, relief compris.</li>
  <li><b>JPEG (ZIP)</b> : les photos converties, avec métadonnées photosphère.</li>
  <li><b>Réglages</b> (<code>photosphere.json</code>) : fichier léger (redressement, nord, calibrage, liens, noms, plan). Rangez-le avec vos photos d’origine, jamais modifiées ; en réimportant le dossier, tout est retrouvé. Le relief, lui, est à recalculer.</li>
  <li><b>Sauvegarde du projet</b> (ZIP) : tout, photos et reliefs compris, pour passer du PC au téléphone (« ♻ Restaurer »).</li>
</ul></section>

<section id="man-raccourcis"><h3>Raccourcis</h3>
<table class="man-keys">
  <tr><td>← / →</td><td>Photo précédente / suivante (visionneuse et éditeur)</td></tr>
  <tr><td>Z Q S D / W A S D</td><td>Visionneuse : se déplacer dans la pièce (avec le relief)</td></tr>
  <tr><td>Ctrl + Z</td><td>Défaire (éditeur, dessin du plan)</td></tr>
  <tr><td>Ctrl + glisser</td><td>Éditeur : déplacer un lien. Plan : faire tourner une photo</td></tr>
  <tr><td>Double-clic</td><td>Éditeur : ouvrir la photo liée (sur un lien de l’image ou de la liste). Plan : voir la photo</td></tr>
  <tr><td>Ctrl + molette</td><td>Taille des vignettes dans le choix d’une photo</td></tr>
  <tr><td>Maj + clic</td><td>Bibliothèque : sélectionner toutes les photos entre deux</td></tr>
  <tr><td>Échap</td><td>Finir un trait, annuler une liaison, réduire la photo agrandie, oublier le lien sélectionné (plan)</td></tr>
  <tr><td>Suppr</td><td>Plan : supprimer le lien sélectionné (les deux sens), ou la pièce sélectionnée</td></tr>
  <tr><td>Alt</td><td>Tracer sans accroche sur le plan</td></tr>
</table></section>`;

// Ouvre le manuel, éventuellement sur une section (« liens », « relief »…).
const escapeAbout = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;');

export function showManual(section = null) {
  const d = dialog(
    `<div class="manual">
      <div class="manual-head"><h2>📖 Manuel</h2><span class="note">${escapeAbout(aboutLine())}</span><button class="btn small" data-close>Fermer</button></div>
      <nav class="manual-toc">${SECTIONS.map(([id, t]) => `<a href="#man-${id}" data-sec="${id}">${t}</a>`).join('')}</nav>
      <div class="manual-body">${MANUAL}</div>
    </div>`,
    (dlg) => {
      dlg.classList.add('manual-dialog');
      // Liens internes : défilement dans le manuel, sans changer l'adresse de la page.
      dlg.querySelectorAll('a[href^="#man-"]').forEach((a) =>
        a.addEventListener('click', (e) => {
          e.preventDefault();
          const t = dlg.querySelector(a.getAttribute('href'));
          if (t) t.scrollIntoView({ block: 'start', behavior: 'smooth' });
        })
      );
    }
  );
  if (section) {
    const t = d.querySelector('#man-' + section);
    if (t) requestAnimationFrame(() => t.scrollIntoView({ block: 'start' }));
  }
  return d;
}

// Bouton « 📖 » à placer dans un panneau : data-manual="section".
export function bindManualButtons(root) {
  root.querySelectorAll('[data-manual]').forEach((b) => b.addEventListener('click', () => showManual(b.dataset.manual)));
}

export const manualButton = (section, label = 'Aide') => `<button type="button" class="btn small ghost manual-btn" data-manual="${section}" title="Ouvrir le manuel">📖 ${label}</button>`;
