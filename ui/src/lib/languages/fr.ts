// Written by scripts/languages.mjs. The words may be edited by hand; ui/src/lib/languages/README.md says how.
import type { LanguageFile } from "../language";

export const LINES: LanguageFile["LINES"] = {
  "app.rail.label": "État de l’espace de travail",
  "app.resize.label": "Redimensionner les colonnes",
  "app.profile.label": "Profil d’agent",
  "app.profile.default": "Les nouveaux Threads utilisent ce profil",
  "app.tabClose.label": "Confirmer la fermeture d’un onglet",
  "app.tabClose.running":
    "{n, plural, one {# commande lancée dans cet onglet n’est pas terminée :} other {# commandes lancées dans cet onglet ne sont pas terminées :}}",
  "app.tabClose.conversation":
    "{n, plural, one {Un volet ici affiche une conversation.} other {# volets ici affichent une conversation.}} En fermer un n’arrête aucun agent et ne supprime aucun Thread.",
  "app.tabClose.endsInTmux":
    "tmux met fin à ce qui s’y exécute. Pour le laisser tourner, détachez plutôt la session dans Connexions.",
  "tmux.new": "Nouvelle session",
  "tmux.new.name": "Nom d’une nouvelle session tmux",
  "tmux.new.placeholder": "Nom, ou laisser vide",
  "tmux.new.why":
    "Démarrer une session tmux sur ce Mac, dans le dossier du volet utilisé, et l’ouvrir en onglets. Elle continue de tourner quand Tervin se ferme.",
  "tmux.host": "Sessions tmux sur {host}",
  "tmux.host.button": "tmux",
  "tmux.host.button.why": "Lister les sessions tmux de cet hôte, pour en ouvrir une en onglets.",
  "tmux.host.why":
    "Exécute tmux list-sessions sur {host} par ssh, une fois à chaque appui. Rien n’y est démarré. Dans une session que vous ouvrez, ce tmux garde un moment dans son journal de messages ce que vous tapez, un mot de passe aussi.",
  "tmux.host.ask": "Interroger {host}",
  "tmux.host.asking": "Interrogation…",
  "tmux.host.none": "tmux sur {host} n’a aucune session.",
  "tmux.host.windows": "fenêtres : {n}",
  "tmux.host.attached": "attachée",
  "tmux.host.ours": "Gardée par Tervin : ouvrez-la depuis la carte de la Task ou la ligne du shell",
  "tmux.host.live": "{session} sur {host}, ouverte en onglets",
  "tmux.host.lost": "Attachez-la de nouveau depuis Connexions, avec le bouton tmux à côté de l’hôte.",
  "tmux.notTyped":
    "Tervin ne peut pas confirmer que ce que vous avez tapé à une invite masquée dans {session} est arrivé : {reason}. Il n’a pas été renvoyé, et ce que vous avez tapé juste après n’a pas été envoyé. Appuyez sur Control-U pour effacer la ligne, puis tapez-la de nouveau.",
  "tmux.ended":
    "Tervin n’a mis fin à rien dans la session. Si tmux l’exécute toujours, attachez-la de nouveau depuis Connexions.",
  "place.tab": "onglet {tab}, volet {pane}",
  "place.tabAlone": "onglet {tab}",
  "place.float": "volet flottant {pane} au-dessus de l’onglet {tab}",
  "place.dock.left": "volet {pane} ancré à gauche",
  "place.dock.right": "volet {pane} ancré à droite",
  "place.dock.bottom": "volet {pane} ancré en bas",
  "place.inSpace": "{place}, dans l’espace « {space} »",
  "space.strip": "Espaces",
  "space.named": "Espace {n}",
  "space.rename": "Nom de cet espace",
  "space.waiting": "{n} en attente",
  "space.help": "Double-cliquez pour renommer. Déposez un onglet ici pour le déplacer dans cet espace.",
  "innerTabs.label": "Onglets de cette division",
  "innerTabs.columns": "Colonnes",
  "innerTabs.new": "Nouvel onglet dans cette division",
  "innerTabs.toWaiting": "Aller à un volet d’ici qui vous attend",
  "innerTabs.none": "Ce volet n’a aucun onglet à côté de lui dans sa division.",
  "innerTabs.noNeighbour": "Il n’y a aucune autre division à rejoindre dans cet onglet.",
  "space.none": "Il n’y a qu’un espace. Nouvel espace en crée un autre.",
  "space.taken": "Il existe déjà un espace nommé « {name} ».",
  "space.tmux":
    "tmux agence cet onglet, un volet ne peut donc pas le quitter. Déplacez tout l’onglet dans l’espace.",
  "aside.float": "Flottant",
  "aside.dock": "Ancré",
  "aside.bar":
    "Faites glisser pour le déplacer. Au bord gauche, droit ou bas, il s’ancre ; sur le nom d’un onglet, il rejoint cet onglet.",
  "aside.toFloat": "Faire flotter",
  "aside.toDock": "Ancrer à droite",
  "aside.back": "Remettre dans l’onglet",
  "aside.resize": "Redimensionner ce volet",
  "aside.onlyPane":
    "C’est le seul volet de son onglet, il ne resterait donc rien dessous. Divisez d’abord l’onglet, ou ancrez le volet.",
  "aside.onlyTab":
    "C’est le seul onglet ici, il ne resterait donc rien à côté du volet ancré. Ouvrez un autre onglet ou divisez d’abord celui-ci.",
  "aside.noOther": "Aucun volet n’est flottant ni ancré ici.",
  "app.notice.ctlSpaceRefused":
    "{actor} a demandé {verb}, ce qui aurait modifié l’espace que vous regardez. Rien n’a été modifié.",
  "palette.space.go": "Aller à l’espace : {name}",
  "palette.space.move": "Déplacer l’onglet vers l’espace : {name}",
  "palette.space.moveNew": "Déplacer l’onglet vers un nouvel espace",
  "palette.space.rename": "Renommer cet espace",
  "palette.space.prompt": "L’espace prend ce nom. Return le renomme ; Escape ferme sans renommer.",
  "palette.space.placeholder": "Nouveau nom de cet espace",
  "layout.nothingToUndo":
    "Il ne reste aucune division, aucun déplacement, redimensionnement ni fermeture à annuler.",
  "layout.nothingToRedo": "Il n’y a aucun changement de disposition à rétablir.",
  "layout.changedSince":
    "Les volets ont changé depuis, ce changement de disposition ne peut donc plus être parcouru et a été abandonné.",
  "layout.closeIsGone":
    "Cette fermeture ne peut pas être annulée. Son processus est terminé, et ce qu’affichait un volet fermé est gardé une minute, pour le dernier fermé.",
  "tmux.arranges":
    "tmux agence cet onglet, et Tervin n’a aucun moyen de lui demander cela. Diviser, échanger, zoomer, redimensionner, fermer et déplacer vers un autre onglet de la session fonctionnent ici.",
  "tmux.held": "{size}, fixé par tmux",
  "tmux.held.why":
    "tmux garde cette fenêtre à {size}, parce qu’un autre client l’affiche ou que son option window-size l’impose. Tervin la dessine à cette taille et ne la réduit pour personne d’autre. Elle remplit de nouveau l’onglet dès que tmux le permet.",
  "tmux.held.divider":
    "Rien n’a été redimensionné. tmux garde cette fenêtre à {size}, parce qu’un autre client l’affiche ou que son option window-size l’impose.",
  "tmux.shared": "taille partagée",
  "tmux.shared.why":
    "Un autre client affiche aussi cette fenêtre, et tmux ne l’y agrandit pas au-delà de ce qu’elle mesure ici. Détachez la session ici pour la libérer.",
  "tmux.unobserved": "tmux exécute ce volet, et tout ce qui y est aussi attaché peut y lancer une commande.",
  "app.tabClose.ends": "Fermer l’onglet met fin à ses shells. Un shell tenu par tmux n’y est pas terminé.",
  "app.tabRename.help":
    "Return pour renommer, Escape pour annuler. Un nom vide revient à suivre le titre propre du volet.",
  "app.tabGroup.help":
    "Return pour mettre l’onglet dans ce groupe, Escape pour annuler. Un nom vide le retire de son groupe.",
  "app.tabTitle.typed": "Ce nom a été saisi, aucun programme de l’onglet ne peut donc le changer.",
  "app.tabPicked": "Sélectionné",
  "app.tabPinned": "Épinglé",
  "app.tabMuted": "en sourdine",
  "app.tabMuted.some": "en partie en sourdine",
  "app.tabMuted.tab":
    "Cet onglet est en sourdine : ni bannière macOS, ni son, ni rebond. Ce qui vous attend reste affiché.",
  "app.tabMuted.project":
    "Son projet est en sourdine : ni bannière macOS, ni son, ni rebond. Ce qui vous attend reste affiché.",
  "app.tabMuted.some.why":
    "Un volet ici est dans un projet en sourdine : ni bannière macOS, ni son, ni rebond de sa part.",
  "app.folderColour": "Couleur du dossier : {colour} ({folder})",
  "app.notice.tabPulls": "Le réglage n’a pas été enregistré, il reste donc tel qu’il était : {reason}",
  "app.notice.folderColour": "La couleur du dossier n’a pas été enregistrée, rien n’a donc changé : {reason}",
  "app.tabClose.confirm": "{n, plural, one {Fermer l’onglet} other {Fermer # onglets}}",
  "app.tabClose.unobserved":
    "Il n’a pas été observé si quelque chose s’exécute encore dans {n, plural, one {cet onglet} other {ces onglets}}.",
  "sideTab.search": "Rechercher un onglet",
  "sideTab.shown": "{shown} onglets sur {n}",
  "sideTab.hiddenWaiting":
    "{n, plural, one {# onglet non affiché vous réclame} other {# onglets non affichés vous réclament}}",
  "sideTab.old": "ancien",
  "sideTab.old.why": "Lu à {time}, et plus depuis : {reason}",
  "sideTab.readAt": "Lu à {time}.",
  "sideTab.unread": "git non lu",
  "sideTab.detached": "détaché",
  "sideTab.noBranch": "aucune branche",
  "sideTab.clean": "aucun changement",
  "sideTab.files": "{n, plural, one {# fichier modifié} other {# fichiers modifiés}}",
  "sideTab.lines": "{added} lignes ajoutées, {removed} supprimées",
  "sideTab.linesNotCounted": "Les lignes n’ont pas été comptées.",
  "sideTab.moreAgents": "+{n} de plus",
  "sideTab.pull.open": "ouverte",
  "sideTab.pull.draft": "brouillon",
  "sideTab.pull.closed": "fermée",
  "sideTab.pull.merged": "fusionnée",
  "sideTab.pull.unread": "pull request non lue",
  "sideTab.pull.old": "Non relu : {reason}",
  "settings.label.sideTabs": "Onglets latéraux",
  "settings.sideTab.folder": "Dossier",
  "settings.sideTab.branch": "Branche",
  "settings.sideTab.changes": "Lignes modifiées",
  "settings.sideTab.agent": "Agent",
  "settings.sideTab.pull": "Pull request",
  "settings.sideTab.pull.hint":
    "S’affichent quand Onglets est à gauche ou à droite. Pull request interroge github.com par votre propre gh, avec les noms du dépôt et de la branche. Désactivé tant que vous ne l’activez pas.",
  "settings.changes.name.sideTabFolder": "Dossier dans les onglets latéraux",
  "settings.changes.name.sideTabBranch": "Branche dans les onglets latéraux",
  "settings.changes.name.sideTabChanges": "Lignes modifiées dans les onglets latéraux",
  "settings.changes.name.sideTabAgent": "Agent dans les onglets latéraux",
  "tabMenu.pin": "Épingler l’onglet",
  "tabMenu.unpin": "Désépingler l’onglet",
  "tabMenu.pinSeveral": "Épingler {n} onglets",
  "tabMenu.unpinSeveral": "Désépingler {n} onglets",
  "tabMenu.mute": "Mettre l’onglet en sourdine",
  "tabMenu.unmute": "Réactiver le son de l’onglet",
  "tabMenu.muteSeveral": "Mettre {n} onglets en sourdine",
  "tabMenu.unmuteSeveral": "Réactiver le son de {n} onglets",
  "tabMenu.groupSeveral": "Grouper {n} onglets…",
  "tabMenu.closeSeveral": "Fermer {n} onglets",
  "tabMenu.closeOthers": "Fermer les autres onglets",
  "tabMenu.folder": "Couleur pour {folder}…",
  "tabMenu.folderColour": "{folder} : {colour}",
  "tabMenu.folderNone": "{folder} : aucune couleur",
  "settings.label.tabStripHidden": "Masquer la barre d’onglets",
  "settings.tabStripHidden.hint":
    "La barre latérale indique alors combien il y a d’onglets et lesquels vous réclament, et son menu les liste et ramène la barre d’onglets.",
  "settings.label.tabCloseSide": "Bouton de fermeture",
  "settings.tabCloseSide.left": "À gauche du nom",
  "settings.tabCloseSide.right": "À droite du nom",
  "hiddenTabs.count": "{n, plural, one {# onglet} other {# onglets}}",
  "hiddenTabs.waiting": "{n} en attente de vous",
  "hiddenTabs.ended": "{n} terminés ou arrêtés",
  "hiddenTabs.broadcast": "La diffusion est activée",
  "hiddenTabs.tab.waiting": "vous attend",
  "hiddenTabs.tab.running": "une commande est en cours",
  "hiddenTabs.tab.finished": "une commande est terminée ({status})",
  "hiddenTabs.tab.ended": "un volet s’est arrêté",
  "hiddenTabs.tab.broadcast": "la diffusion atteint {panes}",
  "hiddenTabs.new": "Nouveau terminal",
  "hiddenTabs.show": "Afficher la barre d’onglets",
  "app.tabBroadcast": "diffusion",
  "app.tabBroadcast.why": "Ce que vous tapez dans un volet de la diffusion va aussi vers {panes}",
  "broadcast.addPane": "Diffuser aussi vers {pane} dans {at}, « {tab} »",
  "broadcast.addTab": "Diffuser aussi vers {at}, « {tab} » : {panes}",
  "broadcast.added.one":
    "{names} a été ajouté à la diffusion : ce que vous tapez dans un membre l’atteint aussi.",
  "broadcast.added.many":
    "{names} ont été ajoutés à la diffusion : ce que vous tapez dans un membre les atteint aussi.",
  "broadcast.leftOut.files":
    "{n, plural, one {# volet affichant un fichier a été laissé de côté} other {# volets affichant un fichier ont été laissés de côté}} : {names}.",
  "broadcast.leftOut.talks":
    "{n, plural, one {# volet affichant une conversation a été laissé de côté} other {# volets affichant une conversation ont été laissés de côté}} : {names}.",
  "broadcast.leftOut.pages":
    "{n, plural, one {# volet affichant une page web a été laissé de côté} other {# volets affichant une page web ont été laissés de côté}} : {names}.",
  "broadcast.leftOut.unseen":
    "{n, plural, one {# volet hors de vue a été laissé de côté} other {# volets hors de vue ont été laissés de côté}} : {names}.",
  "broadcast.otherTabs": "Pour un volet d’un autre onglet, cherchez « Diffuser aussi vers » dans la palette.",
  "settings.label.tabCycle": "Ctrl+Tab",
  "settings.tabCycle.recent": "Dernier utilisé",
  "settings.tabCycle.position": "Position",
  "settings.tabCycle.recent.why":
    "Va à l’onglet où vous étiez avant celui-ci. Gardez Ctrl enfoncé pour remonter plus loin ; Shift inverse le sens.",
  "settings.tabCycle.position.why": "Va à l’onglet suivant de la barre. Shift inverse le sens.",
  "app.tabBell": "Un volet de cet onglet a fait sonner la cloche ou envoyé une notification",
  "app.tabThreadWaiting": "Un Thread de cet onglet vous attend",
  "app.tabBellAndThread":
    "Un volet de cet onglet a fait sonner la cloche ou envoyé une notification, et un Thread qui s’y trouve vous attend",
  "pane.waiting": "vous attend",
  "app.tabProgramBlocked": "Un programme de cet onglet dit attendre une saisie",
  "app.tabPassword": "Une commande de cet onglet demande un mot de passe",
  "app.notice.passwordAsked": "Une commande dans {at} demande un mot de passe.",
  "pane.programWaiting": "un programme ici dit attendre une saisie",
  "pane.head.externalStatus": "déclaré par {actor} : {text}",
  "farshell.offer": "Afficher ses commandes en cartes",
  "farshell.title": "Afficher en cartes ce qu’exécute le shell ici à l’intérieur",
  "farshell.sends":
    "Tervin tape cette ligne, en entier telle que vous la voyez, puis un Return, dans le shell intérieur",
  "farshell.changes":
    "Elle modifie ce shell jusqu’à la fin du shell, et n’y crée aucun fichier. Elle fonctionne dans bash 5.1 ou plus récent et dans zsh. La seconde moitié y associe une touche, que Tervin n’actionne que lorsque vous ouvrez les complétions.",
  "farshell.history.bash": "Il est demandé à bash de retirer la ligne de son historique.",
  "farshell.history.zsh":
    "zsh garde la ligne dans son historique, qu’il peut enregistrer dans son fichier d’historique là-bas, sauf si HIST_IGNORE_SPACE est défini.",
  "farshell.history.unknown":
    "Il est demandé à bash de retirer la ligne de son historique. zsh la garde, et peut l’enregistrer dans son fichier d’historique là-bas, sauf si HIST_IGNORE_SPACE est défini.",
  "farshell.word":
    "Les cartes affichent alors ce que ce shell déclare. Tervin ne peut pas le vérifier, et n’y exécute aucune étape.",
  "farshell.send": "Envoyer cette ligne",
  "farshell.again": "Réessayer",
  "farshell.close": "Fermer",
  "farshell.waiting": "Envoyée. Attente de la réponse du shell, {n} secondes au plus.",
  "farshell.seeing": "cartes venant du shell ici à l’intérieur",
  "farshell.asking": "Interrogation du shell à l’intérieur de `{command}`…",
  "farshell.completes":
    "Le shell à l’intérieur de `{command}` a proposé ceci, sur sa machine. Tervin ne peut pas le vérifier. La demande lui a envoyé une touche et n’a rien tapé.",
  "farshell.none": "Le shell à l’intérieur de `{command}` n’a rien proposé pour cette ligne.",
  "farshell.cut": "Il y en a plus que Tervin n’en lit, il en manque donc.",
  "farshell.left":
    "{n, plural, one {# nom doit être mis entre guillemets et n’est pas listé} other {# noms doivent être mis entre guillemets et ne sont pas listés}}. La touche Tab de ce shell peut le taper.",
  "farshell.reports":
    "Les cartes de ce volet sont ce que déclare le shell à l’intérieur de `{command}`. Tervin ne peut pas le vérifier.",
  "pane.zoomed": "zoomé, {n, plural, one {# autre volet masqué} other {# autres volets masqués}}",
  "program.status.idle": "inactif",
  "program.status.working": "au travail",
  "program.status.done": "terminé",
  "program.status.blocked": "bloqué",
  "program.status.error": "erreur",
  "program.reportedBy": "déclaré par le programme",
  "pane.agentPaused": "[=] mis en pause par Tervin",
  "pane.agentPaused.title":
    "Personne n’a utilisé cet agent depuis un moment, Tervin l’a donc mis en pause. Il reprend quand vous cliquez ici ou tapez.",
  "app.keyHints.hide": "Masquer les aides clavier. Réglages, sous Apparence, les ramène.",
  "board.view.tasks": "Tasks",
  "board.view.specs": "Specs",
  "board.view.label": "Ce qu’affiche le Board",
  "board.handoff.tests":
    "Passation prête : vers {role}, parce que les tests ont réussi dans le Block {block} à {time}",
  "board.handoff.ended":
    "Passation prête : vers {role}, parce que le dernier tour de son Thread s’est terminé à {time}",
  "board.handoff.launch": "Lancer la passation",
  "launch.runsOn": "S’exécute avec {runtime} {version} à {path}",
  "launch.handoff.title": "Passer cette Task",
  "launch.handoff.lanes":
    "Un agent reprend la Task. Avec deux ou plus, chacun travaille dans sa propre copie à partir du même dossier, et vous en choisissez un dans la Review.",
  "checks.title": "Contrôles, selon la stack",
  "checks.run": "Exécuter Ponytail",
  "checks.asking": "Demande à Claude de ses plugins",
  "checks.with": "Exécuter {name}",
  "checks.running": "{name} s’exécute comme un Thread dans cette copie. Ses constats arrivent ici à la fin.",
  "checks.notStarted": "Le contrôle n’a pas démarré : {reason}",
  "checks.empty":
    "Aucun constat d’un contrôle n’est gardé sur cet ensemble de modifications. Exécutez-en un ci-dessus.",
  "checks.sends":
    "Démarre Claude Code avec {profile}, avec les arguments et le compte propres à ce profil, et lui envoie ce message. Fichiers modifiés qu’il contient : {count}. C’est une exécution d’agent payante.",
  "checks.held":
    "Dans {cwd}, démarré sans les outils propres à Claude Code pour modifier, exécuter une commande ou démarrer un autre agent. Il peut lire des fichiers, et les outils d’un serveur MCP ne sont pas écartés : Tervin Rules ne décide de ceux-ci que tant que son hook est en place, ce que le Thread indique.",
  "checks.held.ponytail":
    "Ponytail a été trouvé dans la liste de plugins que donne `claude`, pas cherché avec un profil ayant ses propres réglages.",
  "checks.held.tool":
    "L’agent est invité à appeler {tool}, et ce serveur peut envoyer l’ensemble de modifications ailleurs. Tervin ne l’appelle pas et ne sait pas si ce profil l’a. Un constat n’est gardé que là où Tervin a vu l’outil répondre, et c’est le compte rendu de cette réponse par l’agent.",
  "checks.files": "Fichiers envoyés",
  "checks.send": "Exécuter",
  "checks.cancel": "Annuler",
  "clarify.ask": "Clarifier cette Spec",
  "clarify.reading": "Lecture de ce qui serait envoyé à l’agent",
  "clarify.sends": "Envoie le message ci-dessous à {profile}, modèle {model}, et le démarre.",
  "clarify.profile": "Profil",
  "clarify.sent": "Message envoyé à l’agent",
  "clarify.send": "Envoyer et démarrer",
  "clarify.cancel": "Annuler",
  "clarify.starting": "Démarrage de l’agent.",
  "clarify.started":
    "Clarify s’exécute comme un Thread. Ses questions sont listées sur la fonctionnalité à la fin.",
  "clarify.notStarted": "Clarify n’a pas démarré : {reason}",
  "clarify.asked": "Posée par un Clarify de cette fonctionnalité",
  "clarify.raw": "le reste de la réponse du Clarify, tel qu’écrit",
  "judge.ask": "Demander à un juge",
  "judge.asking": "Lecture de ce qui serait envoyé à un juge",
  "judge.title": "Demander à un juge à propos des voies",
  "judge.sends":
    "Démarre Claude Code avec {profile}, modèle {model}, avec le compte et les réglages propres à ce profil et sans ses arguments supplémentaires, et lui envoie le message ci-dessous. C’est une exécution d’agent payante.",
  "judge.model.own": "celui que le profil utilise de lui-même",
  "judge.held":
    "Il n’a aucun outil : Tervin ne lui en propose aucun et refuse tout appel qu’il fait. Il démarre dans un répertoire vide, pas dans ce projet ni dans une voie.",
  "judge.beside":
    "Claude Code ajoute son propre prompt système, et ce que vos réglages y ajoutent : votre CLAUDE.md d’utilisateur et la sortie de vos hooks. Tervin ne les lit pas et ne les affiche pas ici.",
  "judge.opinion": "Sa réponse est un avis. Elle ne choisit aucune voie et n’enregistre aucun verdict.",
  "judge.profile": "Profil du juge",
  "judge.lanes": "Voies envoyées",
  "judge.lane.files":
    "Voie {letter} à {tip} : {n, plural, one {# fichier commité} other {# fichiers commités}}, {files}",
  "judge.lane.out": "Voie {letter} : non envoyée, parce que {why}",
  "judge.lane.uncommitted":
    "{n, plural, one {# fichier non commité là-bas n’est pas envoyé} other {# fichiers non commités là-bas ne sont pas envoyés}}",
  "judge.lane.unread": "il n’a pas pu être lu si quelque chose n’y est pas commité",
  "judge.sent": "Message envoyé au juge",
  "judge.send": "Envoyer et démarrer le juge",
  "judge.cancel": "Annuler",
  "judge.starting": "Démarrage du juge.",
  "judge.running":
    "Un juge s’exécute comme un Thread. Sa réponse arrive ici à la fin. Un choix ne l’attend pas, et un verdict donné dans cette fenêtre l’arrête. Si Tervin se ferme avant, sa réponse n’est pas gardée.",
  "judge.notStarted": "Le juge n’a pas démarré : {reason}",
  "judge.by": "Avis de {profile}, modèle {model}",
  "judge.shown": "Il a reçu {lanes}. Un avis ne choisit rien et n’enregistre aucun verdict.",
  "judge.shown.lane": "Voie {letter} à {tip}",
  "judge.moved": "La voie {letter} a maintenant d’autres commits que ceux qui lui ont été envoyés.",
  "judge.unread":
    "La branche de la voie {letter} n’a pas pu être lue, on ne sait donc pas si elle a changé depuis.",
  "criterion.passed":
    "{text} : le test {test} a été vu réussir ici, dans {command} à {time}. Les changements ultérieurs ne sont pas vérifiés par rapport à lui.",
  "criterion.failed":
    "{text} : le test {test} a été vu échouer ici, dans {command} à {time}. Les changements ultérieurs ne sont pas vérifiés par rapport à lui.",
  "criterion.notSeen":
    "{text} : aucun résultat du test {test} n’a été vu ici dans la sortie de test la plus récente",
  "criterion.noTest": "{text} : ne nomme aucun test, rien n’a donc été cherché",
  "partner.review": "Revue par un partenaire",
  "partner.hand": "Confier à un partenaire",
  "partner.title.review": "Revue par un partenaire, via stack-partner",
  "partner.title.implement": "Confier à un partenaire, via stack-partner",
  "partner.agent": "Partenaire",
  "partner.base": "Base",
  "partner.spec": "Fichier de consigne",
  "partner.scope": "Périmètre (globs, séparés par des espaces)",
  "partner.model": "Modèle",
  "partner.effort": "Effort",
  "partner.timeout": "Limite de temps (secondes)",
  "partner.optional": "Facultatif ; transmis seulement s’il est saisi.",
  "partner.reading": "Interrogation de stack-partner check…",
  "partner.command": "Commande",
  "partner.sendsTo": "Envoie à",
  "partner.sends": "Envoie",
  "partner.allowedBy": "Autorisé par",
  "partner.requested": "Demandé au partenaire",
  "partner.confirm": "Envoyer au partenaire",
  "partner.launching": "Démarrage de stack-partner…",
  "partner.cancel": "Annuler",
  "partner.close": "Fermer",
  "partner.stop": "Arrêter",
  "partner.running": "{agent} s’exécute via stack-partner, depuis {elapsed}.",
  "partner.printed": "stack-partner a affiché",
  "partner.observed": "Observé par Tervin",
  "partner.selfReported": "{agent}, via stack-partner (auto-déclaré) : {text}",
  "partner.noAnswer": "Le partenaire n’a laissé aucune réponse structurée.",
  "partner.saidLast": "Dernière ligne d’erreur de {agent} : {line}",
  "partner.invalid": "last.json ne correspond pas au schéma {schema} de stack-partner : {violation}",
  "partner.stateDir":
    "Fichiers : {path} (packet.md, events.jsonl, stderr.log ; Tervin a lu last.json, et la fin de stderr.log quand last.json manquait)",
  "partner.looked": "Le répertoire d’état de stack-partner n’a pas été trouvé ; Tervin a regardé à {path}.",
  "partner.sent": "Envoyé à : {to}",
  "settings.stack.title": "La stack",
  "settings.stack.reading": "Lecture de la stack…",
  "settings.stack.graph": "Graphe du code, selon stack-graph",
  "settings.stack.tools": "Outils que la stack utilise",
  "settings.stack.health": "État de santé de la stack",
  "settings.stack.doctor": "Exécuter stack-doctor",
  "settings.stack.doctoring": "stack-doctor s’exécute…",
  "settings.stack.doctorNote":
    "stack-doctor lit votre configuration Claude, votre configuration git et votre PATH. Il ne modifie rien, selon sa propre description ; Tervin ne l’a pas vérifié.",
  "settings.stack.per": "selon stack-doctor, stack {version}",
  "settings.stack.exit": "code de sortie {code}, observé",
  "settings.stack.noExit": "arrêté à la limite de temps de Tervin ; aucun code de sortie n’a été observé",
  "settings.stack.fill": "Remplir un volet",
  "settings.stack.partners": "Partenaires",
  "settings.stack.partial": "configuré et autorisé, pas encore observé depuis Tervin",
  "settings.stack.observedOn": "a été observé en fonctionnement depuis Tervin, le {day}",
  "settings.stack.muse":
    "Les réponses de Muse n’ont pas été observées depuis Tervin avec un Muse réel ; stack-partner analyse sa réponse finale de façon générique.",
  "settings.stack.notListed": "stack-partner fait partie du plugin stack, qu’aucun hôte ne liste",
  "board.view.scf": "SCF",
  "scf.read.board": "Board",
  "scf.read.approvals": "Approbations",
  "scf.read.specs": "Specs",
  "scf.read.runs": "Run",
  "scf.read.label": "Ce qu’il faut lire de SCF",
  "scf.project": "Projet SCF",
  "scf.runId": "Identifiant de run SCF",
  "scf.reading": "Interrogation de {cli}…",
  "scf.provenance": "Depuis SCF à {server}, lu {at}, via {cli}. Observé, pas de Tervin.",
  "scf.none": "SCF n’a répondu avec aucune ligne.",
  "scf.raw": "JSON brut de SCF",
  "scf.approval.open": "Ouvrir",
  "scf.approval.close": "Fermer",
  "scf.approval.reading": "Demande de cette approbation à SCF…",
  "scf.approval.from": "L’approbation {gate} de SCF, {status}. Depuis {server}, lue {at}.",
  "scf.approval.missing":
    "SCF n’a pas ce sur quoi porte cette approbation, Approuver n’est donc pas proposé : {why}",
  "scf.approval.runHeld": "SCF dit qu’aucun agent ne pourrait s’exécuter même une fois ceci approuvé : {why}",
  "scf.approval.cannot": "SCF ne prendrait pas votre réponse : {why}",
  "scf.approval.needsToken":
    "Lecture seule. Gardez un jeton de décision ci-dessus pour répondre ici, ou répondez dans SCF.",
  "scf.approval.whose":
    "Ce gate est celui de SCF, pas celui de Tervin. Votre réponse est envoyée à SCF, qui l’enregistre et décide de ce qu’elle change.",
  "scf.approval.note": "Note, envoyée à SCF avec votre réponse (facultative)",
  "scf.approval.sending": "Envoi à SCF…",
  "scf.approval.closed": "Approbation SCF {id} : {words}",
  "scf.approval.again": "La relire",
  "scf.action.approve": "Approuver dans SCF",
  "scf.action.reject": "Rejeter dans SCF",
  "scf.action.request_changes": "Demander des changements dans SCF",
  "scf.action.escalate": "Escalader dans SCF",
  "scf.part.requirements": "Exigences",
  "scf.part.diff": "Changement",
  "scf.part.verification": "Vérification",
  "scf.part.traceability": "Critères",
  "scf.part.knowledge_refs": "Faits sur lesquels elle repose",
  "scf.part.confidence": "Confiance, telle que SCF l’indique",
  "scf.part.risk_flags": "Risques",
  "scf.part.precedents": "Décisions antérieures",
  "scf.deciding.label": "Jeton de décision pour {server}",
  "scf.deciding.hold": "Garder jusqu’à la fermeture de Tervin",
  "scf.deciding.forget": "L’oublier",
  "scf.deciding.held": "Tervin garde un jeton de décision pour {server} jusqu’à sa fermeture.",
  "scf.deciding.why":
    "Répondre exige un jeton que SCF a émis pour décider, pour la surface tervin. Tervin le garde en mémoire pour ce seul serveur et ne l’écrit nulle part. Ne le mettez pas dans une variable : chaque agent d’un volet pourrait le lire et répondre à son propre gate.",
  "scf.noRunList": "forge-cli n’a aucune commande qui liste les runs. Donnez l’identifiant d’un run.",
  "scf.follow": "Suivre ce run comme un Thread",
  "scf.following": "Suivi du run SCF {id} dans Agents.",
  "scf.unfollow": "Ne plus suivre",
  "scf.start.row": "Démarrer dans SCF",
  "scf.start.follow": "Suivre son run SCF",
  "scf.start.title": "Démarrer {key} dans SCF",
  "scf.start.what":
    "C’est tout ce qui est envoyé, à SCF seul : aucun fichier, diff, sortie de terminal ni environnement. Le run est celui de SCF, et cette Task ne se déplace pas avec lui.",
  "scf.start.before":
    "Un run a déjà été demandé à SCF depuis cette Task : {id}. Redémarrer met le nouveau run ici à sa place et n’arrête ni ne modifie celui-là dans SCF.",
  "scf.start.beforeUnseen":
    "Un démarrage a déjà été envoyé à SCF depuis cette Task et sa réponse n’a pas été vue. Regardez dans SCF avant d’en envoyer un autre.",
  "scf.start.server": "Serveur SCF",
  "scf.start.repo": "Dépôt",
  "scf.start.objective": "Objectif",
  "scf.start.description": "Description",
  "scf.start.criteria": "Critères d’acceptation",
  "scf.start.needsTask":
    "SCF exécute ses gates sur une tâche de son propre board, et un jeton qui démarre des runs ne permet pas forcément d’en créer une. Choisissez la tâche SCF à laquelle ce run est destiné ; s’il n’y en a pas, créez-la d’abord dans SCF. Son identifiant est envoyé aussi.",
  "scf.start.readBoard": "Lire le board de SCF",
  "scf.start.pick": "Tâches du board de SCF",
  "scf.start.taskId": "Identifiant de tâche SCF",
  "scf.start.press": "Envoyer et démarrer dans SCF",
  "scf.start.close": "Fermer",
  "scf.card": "Run SCF {id} sur {server}, demandé {at}. Celui de SCF, pas l’état de cette Task.",
  "scf.card.unseen": "Un démarrage a été envoyé à SCF {at}, et sa réponse n’a pas été vue.",
  "scf.steer": "Ce run est celui de SCF. Pilotez-le dans SCF.",
  "scf.runner.label": "L’exécuter sur ce Mac",
  "scf.runner.what":
    "SCF peut confier à un runner un run qui n’a pas démarré. Tervin n’en prend un que lorsque vous le demandez, un à la fois, et seulement d’un dépôt que ce projet a comme remote.",
  "scf.runner.token":
    "L’enregistrement exige un jeton que SCF a émis avec start_runs et register_runners. SCF reçoit le nom Tervin et rien sur ce Mac.",
  "scf.runner.register": "S’enregistrer auprès de {server}",
  "scf.runner.registered": "Enregistré auprès de {server} comme runner {id}.",
  "scf.runner.holding":
    "Tervin détient le run SCF {id}. Envoyez-le ou rendez-le depuis sa Task avant d’en prendre un autre.",
  "scf.runner.runId": "Identifiant du run SCF à prendre",
  "scf.runner.asking": "Interrogation de SCF…",
  "scf.runner.look": "Regarder ce run",
  "scf.runner.says": "SCF dit",
  "scf.runner.once":
    "SCF ne loue un run qu’une fois. Si Tervin se ferme ou si le bail est perdu, SCF fait échouer le run. Il devient ici une Task que vous lancez, et ce que fait son agent est rapporté à SCF en noms d’outils, décisions et décomptes, sans aucun texte.",
  "scf.runner.lease": "Le louer et créer une Task",
  "scf.result.row": "Run SCF et résultat",
  "scf.result.title": "{key} pour SCF",
  "scf.result.what":
    "Envoyer à SCF envoie ces commits et ce qui est listé ici. SCF les vérifie et les livre lui-même. Le rendre met fin au run dans SCF comme échoué, n’envoie aucun travail et le laisse dans le worktree.",
  "scf.result.commits": "Commits",
  "scf.result.range": "{n} depuis {base}, envoyés comme {branch}",
  "scf.result.each":
    "Chaque commit part avec son propre changement, y compris ce qu’un commit ultérieur a retiré",
  "scf.result.commit": "{id} par {author}",
  "scf.result.committed": "{id} par {author}, commité par {committer}",
  "scf.result.summary": "Résumé",
  "scf.result.model": "Modèle",
  "scf.result.isolation": "Isolation",
  "scf.result.tools": "Outils utilisés",
  "scf.result.notObserved": "Non observé, donc non affirmé",
  "scf.result.notText": "Pas du texte.",
  "scf.result.ask": "Demander à SCF",
  "scf.result.giveBack": "Le rendre",
  "scf.result.send": "Envoyer à SCF",
  "scf.lease.card": "Run SCF {id} : {words}",
  "integrations.scf": "Swarm Code Factory (SCF)",
  "integrations.scf.url": "Serveur SCF",
  "integrations.scf.tokenEnv": "Variable du jeton",
  "integrations.scf.tokenLine": "Tervin garde le nom et lit la valeur quand il se connecte.",
  "integrations.scf.mcp":
    "Le serveur MCP de SCF parle HTTP, et Tervin fournit un serveur HTTP à un agent ACP qui déclare en prendre un en charge. Enregistrer ici n’en ajoute aucun : écrivez-le dans {file} avec le type http, avec son url et un bearerTokenEnv nommant cette variable.",
  "integrations.scf.sends":
    "N’envoie que sur un appui : une lecture par scf-cli ou forge-cli, la lecture d’une approbation ou votre réponse à celle-ci, le texte d’une Task quand vous la démarrez dans SCF, ou le flux d’événements d’un run tant que vous le suivez. Si vous prenez un run SCF sur ce Mac, il envoie aussi les renouvellements de bail et les noms d’outils, décisions et décomptes de l’agent jusqu’à la fin du bail, et les commits quand vous appuyez sur Envoyer à SCF. Un jeton ne part que sous forme de cette variable ou d’un en-tête bearer.",
  "grill.row": "Passer cette Task au Grill",
  "grill.noSpec": "Grill a besoin d’une Spec à laquelle rattacher ses questions",
  "grill.assumed": "supposé",
  "grill.assumed.line": "Le Grill de {task} a répondu à ceci lui-même : {option}. {reason}",
  "grill.overturn": "Renverser",
  "grill.overturn.why":
    "La classe comme question ouverte. Aucun lancement ni run d’implémentation ne démarre sous cette Spec tant qu’elle n’a pas de réponse.",
  "grill.overturned": "Classée comme question ouverte.",
  "grill.busy": "Autre chose est encore en cours sur cette Spec.",
  "grill.raw": "le reste de la réponse du Grill, tel qu’écrit",
  "grill.whole": "la réponse entière",
  "grill.asked": "Posée par le Grill de {task}",
  "grill.asked.gone": "Posée par le Grill d’une Task supprimée depuis",
  "grill.recommends": "Il recommande {option} : {reason}",
  "grill.evidence": "Il cite : {evidence}",
  "grill.proof": "La réponse devient aussi un critère non rempli de la Task.",
  "grill.unread":
    "Les questions ici n’ont pas toutes pu être lues telles qu’elles ont été posées, leurs options ne sont donc pas affichées.",
  "orbit.run": "Exécuter avec Orbit",
  "orbit.resume": "Reprendre le run Orbit",
  "orbit.card": "Run Orbit {id}. Cliquez pour sélectionner cette Task.",
  "orbit.pill.running": "En cours",
  "orbit.pill.waiting_on_you": "Vous attend",
  "orbit.pill.paused": "En pause",
  "orbit.pill.failed": "Échoué",
  "orbit.cost": "${amount}",
  "orbit.name": "Orbit",
  "orbit.check": "Contrôler Orbit",
  "orbit.check.why":
    "Exécute orbit doctor pour contrôler ce dépôt et voir les corrections suggérées. Là où le dépôt a .orbit/config.yaml, contrôlez Orbit depuis la feuille Exécuter avec Orbit d’une Task, après avoir lu le fichier.",
  "orbit.check.sheet":
    "Doctor exécute les fournisseurs que ce fichier nomme ; il ne s’exécute que sur cet appui.",
  "orbit.config": ".orbit/config.yaml, tel qu’Orbit le lira",
  "orbit.tests": "tests :",
  "orbit.checking": "Contrôle d’Orbit…",
  "orbit.version": "Orbit {version}",
  "orbit.mode": "Mode",
  "orbit.mode.supervised": "supervisé",
  "orbit.mode.autonomous": "autonome",
  "orbit.detach": "Détacher",
  "orbit.goal": "Objectif",
  "orbit.spec": "Spec",
  "orbit.command": "Ligne de commande",
  "orbit.install": "Commande d’installation",
  "orbit.checks": "Contrôles",
  "orbit.digest": "SHA-256 de .orbit/config.yaml",
  "orbit.leaves": "Ce qui quitte cette machine",
  "orbit.reading": "Lecture de l’aperçu d’Orbit…",
  "orbit.retry": "Relire l’aperçu",
  "orbit.launch": "Lancer avec Orbit",
  "orbit.launching": "Lancement avec Orbit…",
  "orbit.cancel": "Annuler",
  "orbit.question.since": "Run Orbit {id}, BLOCKED depuis {time}",
  "orbit.question.blocked": "Run Orbit {id}, BLOCKED",
  "orbit.question.note": "Run Orbit, à l’arrêt jusqu’à votre réponse ; rien ne s’exécute",
  "orbit.question.specs": "Ouvrir Specs",
  "orbit.question.answer": "Répondez ici ; orbit decide l’enregistre pour le run {id}.",
  "orbit.question.recorded": "Enregistré par orbit comme {id}.",
  "orbit.trace": "Trace de {id}, telle que déclarée par orbit",
  "orbit.criterion": "{text} · orbit : {status}, {n, plural, one {# artefact} other {# artefacts}}",
  "orbit.own": "Orbit a ajouté {n, plural, one {# critère} other {# critères}} de son propre chef",
  "orbit.range": "Changements par plage {range}",
  "orbit.cut":
    "Approuver et fusionner crée la branche {branch} au candidat {candidate} d’Orbit, la compacte dans {target} et supprime cette branche. Là où une autre approbation attend, ou si {target} a avancé, elle attend dans la file de fusion, dans une copie à elle.",
  "orbit.cut.delivered":
    "Orbit a laissé les mêmes fichiers sur la branche {branch}. Cette branche est à Orbit et est conservée.",
  "orbit.cut.kept":
    "Le worktree antérieur {path} de la Task n’est pas ce qui est fusionné, et il est conservé.",
  "orbit.cut.done":
    "Candidat {candidate} d’Orbit fusionné en un seul commit compacté ; la branche {branch} a été supprimée.",
  "orbit.report.loading": "En attente du rapport d’Orbit sur ce run",
  "orbit.diff.title": "Candidat d’Orbit",
  "orbit.diff.loading": "En attente du diff du candidat d’Orbit",
  "orbit.diff.failed": "Le diff du candidat d’Orbit n’a pas pu être lu : {why}",
  "orbit.diff.again": "Relire le diff du candidat",
  "orbit.diff.below":
    "Le diff ci-dessous compare le candidat d’Orbit au commit d’où son run est parti : ce qu’Approuver et fusionner compacte. Le travail non commité dans cette copie n’y est pas.",
  "orbit.diff.not":
    "Le diff ci-dessous montre les changements de l’arbre de travail et de l’index de cette copie, pas le candidat d’Orbit.",
  "orbit.verify": "Vérifier avec Orbit",
  "orbit.verifying": "En attente de la vérification d’Orbit",
  "orbit.recording": "Enregistrement du verdict",
  "orbit.override": "Raison d’approuver malgré la vérification d’Orbit",
  "orbit.override.required": "Écrivez une raison pour approuver malgré la vérification d’Orbit.",
  "history.view.runs": "Runs",
  "history.view.decisions": "Décisions",
  "history.view.label": "Ce qu’affiche Historique",
  "nav.places": "Emplacements",
  "nav.search": "Rechercher",
  "nav.more": "Plus",
  "nav.more.on": "Plus, sur {place}",
  "nav.surface": "Surface",
  "waiting.label": "Vous attend",
  "waiting.none": "Rien ne vous attend",
  "waiting.agents": "{n, plural, one {# agent vous attend} other {# agents vous attendent}}",
  "waiting.commands": "{n, plural, one {# commande vous attend} other {# commandes vous attendent}}",
  "waiting.command": "Une commande que vous avez lancée",
  "waiting.kind.approval": "approbation",
  "waiting.kind.question": "question",
  "waiting.kind.plan": "plan",
  "waiting.kind.review": "revue",
  "waiting.kind.waiting": "en attente",
  "problem.count": "{n, plural, one {# problème} other {# problèmes}}",
  "problem.daemonLost":
    "Tervin ne peut pas joindre le démon qui tient ces volets : {reason}. Il ne peut pas dire si leurs commandes s’exécutent encore.",
  "problem.deliveryFailed": "Une notification {channel} n’est pas arrivée : {outcome}",
  "problem.logErrors":
    "{n, plural, one {# erreur journalisée} other {# erreurs journalisées}} depuis votre dernière ouverture de Diagnostic",
  "problem.remoteEnded": "La session vers {host} est terminée",
  "app.notice.planReady":
    "Un plan est prêt pour votre décision. Il est listé en haut de la barre latérale et sous Specs sur le Board.",
  "app.waiting.title": "Ouvre la surface Agents.",
  "app.trigger.suppressed":
    "Un déclencheur trouve des correspondances dans la sortie plus vite que Tervin ne les signale. Certaines correspondances n’ont pas été affichées.",
  "app.rail.agents":
    "Threads au travail, et Threads arrêtés qui vous attendent. La surface Agents les liste.",
  "app.rail.tasks": "Travaux en arrière-plan démarrés par Tervin, y compris ceux qui sont terminés.",
  "app.rail.mode": "Le mode dans lequel cette session dit être. Elle n’en a donné aucune description.",
  "app.rail.back": "Revient à la surface, au Thread et au volet d’où vous veniez.",
  "app.rail.decisions": "{n, plural, one {# décision} other {# décisions}}",
  "app.remote.ended":
    "La session sur cet hôte est terminée. Reconnecter dans le volet en démarre une nouvelle.",
  "app.remote.pending": "Tervin a demandé une session sur cet hôte et n’a pas reçu de réponse.",
  "app.remote.other": "Ce volet s’exécute sur une autre machine.",
  "app.remote.noHost":
    "Aucun autre hôte n’a été déclaré pour ce volet. Un ssh démarré par un script ou un shell à l’intérieur n’est pas vu, il compte donc comme cette machine.",
  "clipboardRead.ask":
    "Un programme dans {at}, sur {where}, demande à lire le presse-papiers : {bytes, plural, one {# octet} other {# octets}} de texte. Une fois remis, le programme en a l’intégralité.",
  "clipboardRead.offer":
    "Un programme dans {at} a demandé à lire le presse-papiers et a été refusé : il est sur {where}, qui n’a pas le droit de demander. Si vous le laissez demander, vous répondez quand même à chaque fois.",
  "clipboardRead.refuse": "Refuser",
  "clipboardRead.handOver": "Remettre",
  "clipboardRead.keepRefusing": "Continuer à refuser",
  "clipboardRead.mayAsk": "Laisser cet hôte demander",
  "clipboardRead.refused":
    "Un programme dans {at} a demandé à lire le presse-papiers. Rien n’a été remis : {why}",
  "clipboardRead.why.not-in-front": "cette fenêtre n’était pas au premier plan.",
  "clipboardRead.why.no-place-to-ask":
    "Tervin ne peut pas poser la question pour un volet tenu par tmux ni pour le terminal rapide.",
  "clipboardRead.why.unknown-host": "il est sur une machine que Tervin ne peut pas nommer.",
  "clipboardRead.why.no-command": "son shell ne dit pas à Tervin quelle commande a demandé.",
  "clipboardRead.why.bad-request": "il a nommé un presse-papiers qui n’existe pas.",
  "clipboardRead.why.no-text": "le presse-papiers ne contient aucun texte.",
  "clipboardRead.why.too-large": "le texte dépasse 256 KB.",
  "clipboardRead.why.timed-out": "personne n’a répondu en 30 secondes.",
  "clipboardRead.why.program-gone": "le programme s’est terminé.",
  "clipboardRead.why.clipboard-changed": "le presse-papiers a changé après la question.",
  "app.notice.noPaneToClose": "Aucun volet n’a le focus, il n’y en a donc aucun à fermer.",
  "app.notice.noTabToClose": "Aucun onglet n’est ouvert, il n’y en a donc aucun à fermer.",
  "app.notice.nothingToReopen": "Rien n’a été fermé dans la dernière minute, il n’y a donc rien à rouvrir.",
  "app.notice.noPaneForText": "Aucun volet n’a le focus, il n’y a donc nulle part où envoyer le texte.",
  "app.notice.noShellForText":
    "Le volet qui a le focus n’a aucun shell que cette fenêtre puisse atteindre, rien n’a donc été envoyé.",
  "app.notice.notOneLine":
    "La commande fait plus d’une ligne, et un volet exécute chaque ligne terminée par un saut de ligne, rien n’a donc été tapé et rien ne s’est exécuté.",
  "app.notice.controlCharacter":
    "Le texte contient un caractère de contrôle, qu’un shell lit comme un appui de touche et dont certains exécutent la ligne, rien n’a donc été tapé et rien ne s’est exécuté.",
  "app.notice.completionDoesNotExtend":
    "Cette complétion ne commence pas par le mot à l’invite, la taper supposerait donc d’effacer d’abord ce mot, et ce que Backspace efface est décidé par les raccourcis de votre shell, que Tervin ne voit pas. Rien n’a été tapé et rien ne s’est exécuté.",
  "app.notice.dropNoShell":
    "Le volet sur lequel les fichiers ont été déposés n’a aucun shell que cette fenêtre puisse atteindre, rien n’a donc été tapé.",
  "app.notice.storedCommandNoShell":
    "Le volet dans lequel cette commande a été restaurée n’a aucun shell que cette fenêtre puisse atteindre, elle n’a donc pas été tapée.",
  "app.toast.storedCommand":
    "« {title} » a une commande en attente. La taper la place à l’invite du volet. Aucun Return n’est envoyé avec ; les raccourcis de votre shell s’appliquent. La commande : {command}",
  "app.toast.storedCommand.type": "La taper",
  "app.toast.resumeAgent":
    "Une session Claude Code a été vue dans « {title} » avant le redémarrage de Tervin. La taper place à l’invite du volet la commande qui la continue. Aucun Return n’est envoyé avec ; les raccourcis de votre shell s’appliquent. L’exécuter peut consommer des tokens. La commande : {command}",
  "app.toast.heldCommand":
    "« {title} » a été ouvert avec une commande qui peut démarrer un agent, Tervin ne l’a donc pas lancée de lui-même. La taper la place à l’invite du volet. Aucun Return n’est envoyé avec ; les raccourcis de votre shell s’appliquent. L’exécuter peut consommer des tokens. La commande : {command}",
  "app.notice.noThreadToInterrupt": "Aucun Thread n’est sélectionné, il n’y a donc aucun tour à interrompre.",
  "app.notice.noPaneToClear": "Aucun volet n’a le focus, il n’y a donc aucun terminal à effacer.",
  "app.notice.directoryGone": "{gone} n’est pas là, ce shell a donc démarré dans {root}.",
  "app.notice.noPaneWaiting": "Aucun autre volet ne vous attend.",
  "app.notice.nothingToArrange": "Rien à agencer : cet onglet a un seul volet.",
  "app.notice.programNotification": "Un programme dans un volet : {text}",
  "app.notice.programNotificationEmpty": "Un programme dans un volet a envoyé une notification.",
  "app.notice.ctlActed": "{actor} a fait {verb} par contrôle externe.",
  "app.notice.ctlSplitRefused":
    "Aucun volet n’a été ouvert : {actor} a demandé {verb} dans un onglet que tmux agence. C’est tmux qui le divise.",
  "app.notice.ctlCloseRefused":
    "Rien n’a été fermé : {actor} a demandé {verb}, et quelque chose a commencé à s’exécuter ou l’onglet a changé après que Tervin a regardé.",
  "app.notice.noPaneToSelect": "Aucun volet n’a le focus, il n’y a donc aucun terminal où sélectionner.",
  "app.notice.noPaneForBlocks":
    "Aucun volet n’a le focus, il n’y a donc aucune limite de commande entre lesquelles se déplacer.",
  "app.notice.noBlockBoundaries":
    "Aucune limite de commande n’a encore été enregistrée dans ce volet, il n’y a donc rien entre quoi se déplacer.",
  "menu.label": "Menu de l’application",
  "menu.title":
    "Tervin : cette version, et où se trouvent ses réglages, son clavier, son journal et sa documentation.",
  "menu.heading": "Tervin",
  "menu.version": "Version {version}",
  "menu.newer": "Tervin {latest} est publié",
  "menu.settings": "Réglages",
  "menu.settings.title": "Ouvre les Réglages par-dessus la surface où vous êtes.",
  "menu.keyboard": "Raccourcis clavier",
  "menu.welcome": "Bienvenue dans Tervin",
  "welcome.title": "Bienvenue dans Tervin",
  "welcome.close": "Compris",
  "menu.keyboard.title": "Ouvre la référence clavier : chaque raccourci, tel qu’il est attribué maintenant.",
  "menu.log": "Journal de débogage",
  "menu.log.title":
    "Ouvre Debug : les lignes que cette fenêtre a gardées en mémoire. Les événements eux-mêmes sont sur le disque.",
  "menu.docs": "Documentation",
  "menu.releases": "Notes de version",
  "menu.issues": "Signaler un problème",
  "menu.external.title": "Ouvre {url} dans votre navigateur, ou dans l’app que vous avez choisie pour cela.",
  "menu.external.none":
    "Cette version n’a pas d’ouvreur, un lien ne peut donc pas être remis à votre navigateur.",
  "inspector.label": "Inspecteur de contexte",
  "inspector.noThread": "Aucun Thread",
  "inspector.tierUnknown": "Niveau inconnu",
  "inspector.pin.unpinHeld":
    "Suivre de nouveau le Thread qui a le focus. La question déplacée ici garde ce Thread en vue jusqu’à ce qu’elle reçoive une réponse.",
  "inspector.pin.unpin": "Suivre de nouveau le Thread qui a le focus",
  "inspector.pin.pinHeld": "Garder ce Thread dans l’inspecteur après la réponse à la question déplacée ici",
  "inspector.pin.pin": "Garder ce Thread dans l’inspecteur pendant que le focus se déplace",
  "inspector.pin.on": "Désépingler",
  "inspector.pin.off": "Épingler",
  "inspector.close": "Fermer l’inspecteur",
  "inspector.close.label": "Fermer",
  "inspector.risk": "risque {level}",
  "inspector.observed": "observé",
  "inspector.observed.why":
    "Tervin a classé et enregistré cette action, et peut arrêter tout le Thread, mais choisir Refuser ici n’empêche pas cette action précise.",
  "inspector.deny": "Refuser",
  "inspector.approve": "Approuver une fois",
  "inspector.acknowledge": "Prendre acte",
  "inspector.deciding": "Enregistrement de votre décision…",
  "inspector.allDecisions": "Toutes les décisions",
  "inspector.allDecisions.why": "La demande complète : une commande modifiable et les portées plus larges.",
  "inspector.activity": "Activité",
  "inspector.changedFiles": "Fichiers modifiés",
  "inspector.noGitStatus": "Aucun état git.",
  "inspector.noChanges": "Aucun changement non commité.",
  "inspector.openFile": "Ouvrir {path} dans Review",
  "inspector.openDirectory": "Tout ce qui est non suivi sous {path}, dans Review",
  "inspector.moreFiles": "{n} de plus dans Review",
  "inspector.allFiles": "Chaque fichier modifié, avec son diff",
  "inspector.state.waitingForPermission":
    "En attente d’une permission. Tervin n’a aucune demande pour ce Thread, la question n’est donc pas de celles que ce panneau peut afficher.",
  "inspector.state.awaitingInput":
    "L’agent a posé une question. On y répond dans la zone de saisie de la surface Agents.",
  "inspector.state.reviewRequired": "Terminé et en attente d’une revue de ce qu’il a modifié.",
  "inspector.state.completed": "Terminé. Rien ne vous attend.",
  "inspector.state.failed": "Échoué. La chronologie de la surface Agents en donne la raison.",
  "inspector.state.interrupted": "Arrêté. Rien ne vous attend.",
  "inspector.state.disconnected": "Tervin n’est plus connecté à cette session. Rien ne vous attend.",
  "inspector.state.unknown": "Tervin n’a pas de nouvelles de ce Thread.",
  "inspector.state.idle": "Inactif. Rien ne vous attend.",
  "inspector.state.derived": "{label}. Rien ne vous attend.",
  "inspector.block.label": "Block",
  "inspector.block.note": "Note",
  "inspector.block.clear": "Effacer",
  "inspector.block.clear.why": "Ne plus afficher ce Block. Le panneau revient au Thread qui a le focus.",
  "inspector.block.output": "Sortie",
  "inspector.block.reading": "L’aperçu enregistré, pendant que la sortie complète est lue.",
  "inspector.block.full": "La sortie entière, telle qu’enregistrée à la fin de la commande.",
  "inspector.block.unreadable":
    "La sortie complète n’a pas pu être lue : {reason}. Ce qui est ci-dessus est l’aperçu enregistré.",
  "inspector.block.empty": "Cette commande n’a produit aucune sortie.",
  "workspace.label": "Répertoire du projet",
  "workspace.header.at": ".tervin/ dans {root}",
  "workspace.header.reading": "Lecture de .tervin/…",
  "workspace.close": "Fermer",
  "workspace.truncated":
    "La découverte s’est arrêtée à sa limite, ceci n’est donc qu’une partie de ce qui s’y trouve.",
  "workspace.member.workflow": "Workflow",
  "workspace.member.notebook": "Notebook",
  "workspace.member.savedCommands": "Commandes enregistrées",
  "workspace.member.layout": "Configuration de lancement",
  "workspace.member.triggers": "Déclencheurs",
  "workspace.member.sidecars": "Sidecars",
  "workspace.member.routing": "Règles de routage",
  "workspace.member.policy": "Règles pour Tervin Rules",
  "workspace.policy.rules": "{n, plural, one {# règle} other {# règles}}",
  "settings.section.sidecars":
    "Programmes que le .tervin/sidecars.toml de ce projet demande à Tervin de garder en cours d’exécution.",
  "settings.section.extensions":
    "Palettes, workflows, commandes enregistrées et programmes que vous avez installés depuis un dossier ou une adresse Git.",
  "extensions.about":
    "Une extension est un dossier de fichiers que Tervin copie et garde pour vous, quel que soit le projet ouvert. Elle peut aussi exécuter un programme, qui ne démarre que lorsque vous appuyez sur Démarrer. Un workflow qui en provient est démarré par vous, et chaque étape passe par Tervin Rules.",
  "extensions.heading.installed": "Installées",
  "extensions.heading.notUsed": "Tervin n’utilise pas celles-ci",
  "extensions.heading.add": "Ajouter une extension",
  "extensions.loading": "Lecture des extensions installées.",
  "extensions.none": "Aucune extension n’est installée.",
  "extensions.unread":
    "Tervin n’a pas pu lire quelles extensions sont installées, une liste ici peut donc être ancienne.",
  "extensions.unread.again": "Relire la liste",
  "extensions.switch": "Utiliser {id}",
  "extensions.switchedOff": "{id} est désactivée. Rien d’elle n’est proposé ni démarré.",
  "extensions.stillNotUsed": "{id} n’est pas utilisée. {why}",
  "extensions.busy":
    "Tervin fait encore ce sur quoi vous avez appuyé avant ceci. Appuyez de nouveau quand ce sera fini.",
  "extensions.switchedOn": "{id} est activée. Rien n’a été démarré.",
  "extensions.pick": "Installer depuis un dossier",
  "extensions.git.address": "Adresse Git",
  "extensions.git.revision": "Commit, branche ou tag",
  "extensions.git.pick": "Installer depuis une adresse Git",
  "extensions.git.about":
    "Tervin ne contacte cette adresse que lorsque vous appuyez sur le bouton. Il n’envoie aucune connexion. Pour une adresse github.com, il demande aussi à api.github.com le numéro du dépôt, par son propriétaire et son nom, afin qu’un contrôle ultérieur puisse dire quand le nom appartient à un autre dépôt. Il ne cherche pas de commit plus récent tant que vous n’appuyez pas sur Chercher une mise à jour.",
  "extensions.git.reading": "Lecture de {address}",
  "extensions.fromUnknown": "Tervin n’a aucune trace de la provenance de ces fichiers.",
  "extensions.fromSource": "Installée depuis {source}, {when}.",
  "extensions.update.check": "Chercher une mise à jour",
  "extensions.update.check.label": "Chercher une mise à jour de {id}",
  "extensions.update.revision": "Commit, branche ou tag de {id}",
  "extensions.update.none":
    "{id} : aucun fichier ne diffère. Les fichiers à {source} sont ceux que vous avez.",
  "extensions.update.title": "Mettre à jour {id} de {was} à {now} ?",
  "extensions.update.take": "Mettre à jour",
  "extensions.update.leave": "La laisser telle quelle",
  "extensions.update.until":
    "La version {version} reste installée tant que vous n’appuyez pas sur Mettre à jour. Tervin la conserve alors, pour que vous puissiez y revenir.",
  "extensions.update.untilSame":
    "La version {version} reste installée tant que vous n’appuyez pas sur Mettre à jour. Les fichiers sont les mêmes, cela change donc l’origine que Tervin indique et ne conserve rien à quoi revenir.",
  "extensions.update.untilProgram":
    "Son programme est laissé tel quel jusque-là. Mettre à jour l’arrête d’abord, et ne démarre rien.",
  "extensions.update.anotherRepository":
    "C’est un autre dépôt que celui depuis lequel vous avez installé. Le numéro GitHub était {was} et est maintenant {now}, traitez-le donc comme un nouvel éditeur : lisez tout ce qu’il contient comme vous le feriez la première fois.",
  "extensions.update.elsewhere":
    "Ces fichiers ne viennent pas de là d’où viennent ceux installés. Ceux-là venaient de {source}. Traitez ceci comme un nouvel éditeur : lisez tout ce qu’il contient comme vous le feriez la première fois.",
  "extensions.update.sameRepository": "Le numéro GitHub du dépôt est toujours {now}.",
  "extensions.update.notKnown": "On ne sait pas s’il s’agit toujours du même éditeur.",
  "extensions.update.wider": "Elle atteindrait plus que la version que vous avez :",
  "extensions.update.asks": "Elle demande désormais à Tervin :",
  "extensions.update.off": "Vous l’avez désactivée auparavant, et elle reste désactivée.",
  "extensions.update.dropped": "Elle ne demande plus :",
  "extensions.update.program.new":
    "La version {version} n’avait aucun programme. Celle-ci exécute un programme :",
  "extensions.update.program.gone": "Elle n’exécute plus de programme. Voici quelle était sa commande :",
  "extensions.update.program.was": "Sa commande a changé. Elle était :",
  "extensions.update.program.now": "Elle serait :",
  "extensions.update.nothingNew": "Elle ne demande rien de nouveau à Tervin, et sa commande est la même.",
  "extensions.update.noFile": "Aucun fichier ne diffère de la version {version}.",
  "extensions.update.files":
    "{n, plural, one {# fichier diffère} other {# fichiers diffèrent}} de la version {version}.",
  "extensions.update.everything": "Tout ce que contient la version {version}",
  "extensions.update.differs": "Ce qui diffère de la version {version}",
  "extensions.update.added": "Nouveau fichier.",
  "extensions.update.gone": "Supprimé.",
  "extensions.update.madeExecutable": "Il peut désormais être exécuté comme un programme.",
  "extensions.update.notExecutable": "Il ne peut plus être exécuté comme un programme.",
  "extensions.update.sameBytes": "Son contenu est le même.",
  "extensions.update.notText": "Pas du texte, Tervin ne peut donc pas montrer ce qui y a changé.",
  "extensions.update.tooLong": "Non affiché : cette différence dépasse ce que Tervin dessine sur une page.",
  "extensions.update.notCompared": "Non affiché : Tervin n’a pas pu comparer son texte.",
  "extensions.update.failed": "Tervin n’a pas pu comparer le texte des fichiers. {why}",
  "extensions.update.hash.was": "SHA-256 avant : {hash}",
  "extensions.update.hash.now": "SHA-256 maintenant : {hash}",
  "extensions.previous":
    "Tervin conserve la version précédant celle-ci, {version}, venant de {source}. SHA-256 {digest}.",
  "extensions.previous.back": "Revenir à {version}",
  "extensions.previous.back.label": "Revenir à la version {version} de {id}",
  "extensions.previous.done": "{id} est de nouveau à {version}. Rien n’a été démarré.",
  "extensions.source.git": "{address} au commit {commit}",
  "extensions.source.folder": "le dossier {folder}",
  "extensions.source.unknown": "un endroit dont Tervin n’a aucune trace",
  "extensions.dataOnly": "Données seulement",
  "extensions.runsProgram": "Exécute un programme",
  "extensions.kindUnknown": "On ne sait pas si elle exécute un programme",
  "extensions.program.warning":
    "Exécute un programme en votre nom. Tervin n’arrête pas ce que ce programme fait de lui-même.",
  "extensions.program.confined":
    "macOS tient ce programme à l’écart de vos fichiers et du réseau. Tervin l’a vérifié sur ce Mac à son démarrage. Le programme peut lire son propre dossier et ceux de macOS, Xcode et Homebrew, et écrire dans un dossier à lui.",
  "extensions.program.confined.network":
    "Il peut utiliser le réseau, y compris des serveurs sur ce Mac. macOS le tient à l’écart de vos fichiers.",
  "extensions.program.confined.unchecked":
    "Exécute un programme qui doit être tenu à l’écart de vos fichiers et du réseau par macOS. Tervin le vérifie sur ce Mac avant de démarrer le programme, et ne le démarre pas si la vérification échoue.",
  "extensions.program.confined.network.unchecked":
    "Exécute un programme qui peut utiliser le réseau, y compris des serveurs sur ce Mac, et qui doit être tenu à l’écart de vos fichiers par macOS. Tervin le vérifie sur ce Mac avant de démarrer le programme, et ne le démarre pas si la vérification échoue.",
  "extensions.program.network.asked": "Il demande à utiliser le réseau, y compris des serveurs sur ce Mac.",
  "extensions.program.starts":
    "L’installation ne le démarre pas. Vous le démarrez ici dans les Réglages, et Tervin Rules décide de cette commande à chaque fois. Supprimer l’extension l’arrête, mais Tervin ne sait pas ce qu’il a écrit ailleurs.",
  "extensions.program.asks": "Ce qu’il peut demander à Tervin :",
  "extensions.program.asksNothing": "Il ne demande rien à Tervin.",
  "extensions.program.switches":
    "Ce qu’il peut demander à Tervin. Une demande que vous désactivez est refusée dès son prochain appel. Un interrupteur ne change pas ce que le programme fait de lui-même.",
  "extensions.program.switch": "{ask}, pour {id}",
  "extensions.program.reason": "La raison de l’auteur :",
  "extensions.program.start.label": "Démarrer le programme de {id}",
  "extensions.program.stop.label": "Arrêter le programme de {id}",
  "extensions.program.log.label": "Journal de {id}",
  "extensions.program.loading": "Lecture de l’état de son programme.",
  "extensions.program.unread": "Tervin n’a pas pu lire l’état de son programme : {why}",
  "extensions.executable": "Peut être exécuté comme un programme",
  "extensions.summary":
    "{palettes, plural, one {# palette} other {# palettes}}, {workflows, plural, one {# workflow} other {# workflows}}, {commands, plural, one {# commande enregistrée} other {# commandes enregistrées}}.",
  "extensions.notUsed": "Non utilisée.",
  "extensions.again": "Lire ses fichiers",
  "extensions.again.label": "Relire les fichiers de {id}",
  "extensions.remove": "Supprimer",
  "extensions.remove.label": "Supprimer {id}",
  "extensions.installed": "{id} installée.",
  "extensions.removed":
    "{id} supprimée. Tervin a effacé sa copie, l’ancienne version s’il en gardait une, et tout dossier privé qu’il avait créé pour elle, et rien d’autre.",
  "extensions.bytes": "{n, plural, one {# octet} other {# octets}}",
  "extensions.adds.manifest": "Nomme l’extension.",
  "extensions.adds.program": "Le programme qu’elle exécute.",
  "extensions.adds.palette": "Palette de terminal :",
  "extensions.adds.workflow": "{n, plural, one {Workflow de # commande :} other {Workflow de # commandes :}}",
  "extensions.adds.commands": "{n, plural, one {# commande enregistrée.} other {# commandes enregistrées.}}",
  "extensions.adds.nothing": "N’ajoute rien. Il est copié avec le reste.",
  "extensions.sheet.title": "Installer {id} {version} ?",
  "extensions.sheet.adds": "Ce qu’elle ajoute",
  "extensions.sheet.program": "Son programme",
  "extensions.sheet.noProgram": "Son manifeste ne nomme aucun programme.",
  "extensions.sheet.files": "Ses fichiers",
  "extensions.sheet.off":
    "Vous avez désactivé {id}. Elle reste désactivée tant que vous ne la réactivez pas.",
  "extensions.file.hash": "SHA-256 {hash}",
  "extensions.sheet.what":
    "{n, plural, one {Voici le # fichier} other {Voici les # fichiers}} du dossier. Tervin les copie, et personne ne les a relus pour vous. Si l’une des copies change ensuite, Tervin cesse d’utiliser l’extension et vous interroge de nouveau.",
  "extensions.sheet.from": "Depuis {address} au commit {commit}.",
  "extensions.sheet.whatGit":
    "{n, plural, one {Voici le # fichier} other {Voici les # fichiers}} à ce commit. Tervin les copie, et personne ne les a relus pour vous. Si l’une des copies change ensuite, Tervin cesse d’utiliser l’extension et vous interroge de nouveau.",
  "extensions.sheet.replaces":
    "Vous avez déjà {id}, et cette copie n’est pas utilisée, Tervin ne compare donc pas ces fichiers avec elle. Installer ceci la remplace.",
  "extensions.sheet.digest":
    "SHA-256 sur chaque nom, chaque octet et les fichiers qui peuvent être exécutés : {digest}",
  "extensions.sheet.install": "Installer",
  "extensions.sheet.cancel": "Annuler",
  "extensions.sheet.listed":
    "Listée par le catalogue à {address}. Les fichiers correspondent aux hachages du catalogue. Personne n’a relu le code pour vous.",
  "extensions.revoked":
    "Le catalogue à {by} a révoqué ces fichiers, tel que Tervin l’a lu le {when}. La raison qu’il donne :",
  "extensions.revoked.on": "Vous l’avez réactivée.",
  "extensions.turnOn": "Réactiver",
  "extensions.turnOn.label": "Réactiver {id}",
  "extensions.turnedOn":
    "{id} réactivée. Une nouvelle raison d’un catalogue la désactive de nouveau. Son programme, si elle en a un, n’a pas été démarré.",
  "catalogues.title": "Catalogues",
  "catalogues.about":
    "Un catalogue est une liste signée d’extensions que quelqu’un tient dans un dépôt Git public. Tervin n’en fournit aucun. Il ne contacte une adresse que lorsque vous appuyez sur un bouton ici, ce qu’un catalogue révoque ne vous parvient donc que lorsque vous le relisez.",
  "catalogues.loading": "Lecture des catalogues que vous avez ajoutés.",
  "catalogues.none": "Aucun catalogue n’est listé.",
  "catalogues.unread": "Tervin n’a pas pu lire quels catalogues vous avez ajoutés.",
  "catalogues.address": "Adresse du catalogue",
  "catalogues.look": "Lire un catalogue pour l’ajouter",
  "catalogues.read": "Relire",
  "catalogues.read.label": "Relire {address}",
  "catalogues.read.when":
    "Dernière lecture le {when}. Sa liste porte le numéro {number}, avec {n, plural, one {# extension} other {# extensions}}.",
  "catalogues.stopped": "La lecture du {when} a été arrêtée, et ce qui avait été lu auparavant est conservé.",
  "catalogues.key": "Signé avec {key}",
  "catalogues.search": "Rechercher dans les noms et descriptions",
  "catalogues.listed":
    "Listée ne veut pas dire relue : un catalogue dit où sont les fichiers d’une extension, et personne n’a relu le code pour vous. La liste ne dit pas ce qui exécute un programme ; la page que vous voyez avant une installation le dit.",
  "catalogues.found": "{n, plural, one {# extension.} other {# extensions.}}",
  "catalogues.found.first": "Les {n} premières sont affichées.",
  "catalogues.more": "En afficher {n} de plus",
  "catalogues.entry.from": "Depuis {repository}, listée par {address}",
  "catalogues.install": "Installer",
  "catalogues.install.label": "Installer {id} {version} depuis {address}",
  "catalogues.sheet.title": "Ajouter ce catalogue ?",
  "catalogues.sheet.key": "La liste est signée avec la clé qui a cette empreinte :",
  "catalogues.sheet.means":
    "Comparez-la avec celle que son mainteneur publie ailleurs. Tervin ne sait pas à qui est la clé. Désormais, il arrête toute lecture qui trouve une autre clé.",
  "catalogues.sheet.lists":
    "La liste porte le numéro {number}, avec {n, plural, one {# extension} other {# extensions}}.",
  "catalogues.sheet.add": "Ajouter",
  "extensions.from": "de {id}",
  "extensions.planChanged":
    "Les fichiers de {id} ont changé après que ces lignes ont été listées. Rien n’a été exécuté. Voici ses lignes maintenant.",
  "extensions.notice": "L’extension {id} n’est pas utilisée. {why} Réglages, Avancé, Extensions l’indique.",
  "sidecars.unread": "Tervin n’a pas pu lire les sidecars de ce projet : {why}",
  "sidecars.none": "{project} ne déclare aucun sidecar.",
  "sidecars.held":
    "Tervin Rules a posé une question sur le démarrage de {name}. Répondez sur la feuille d’approbation.",
  "sidecars.cwd": "S’exécute dans {cwd}",
  "sidecars.file": "{path}, un fichier de ce dépôt, SHA-256 {sha}…",
  "sidecars.start": "Démarrer",
  "sidecars.stop": "Arrêter",
  "sidecars.log": "Journal",
  "sidecars.log.whose": "Les propres mots de {name}, tels qu’il les a affichés :",
  "sidecars.log.none": "Tervin ne l’a pas démarré.",
  "contributions.title": "Des sidecars",
  "contributions.none": "Aucun sidecar n’a rien apporté.",
  "contributions.from": "Du sidecar {name}",
  "contributions.badge": "Du sidecar {name}, à propos de {target}",
  "contributions.extension.title": "Ce qu’elle affiche",
  "contributions.extension.from": "De l’extension {name}",
  "contributions.extension.badge": "De l’extension {name}, à propos de {target}",
  "contributions.said": "{from} : {text}",
  "contributions.said.warn": "{from}, à titre d’avertissement : {text}",
  "contributions.more": "{n} de plus dans Réglages, Sidecars",
  "contributions.answer": "Répondre à la question de {name} : {title}",
  "form.asks": "{name} demande",
  "form.no_password": "Ne tapez pas de mot de passe ici. Ceci va à {name}.",
  "form.send": "Envoyer à {name}",
  "form.decline": "Décliner",
  "form.choose": "Non choisi",
  "form.required": "{label} a besoin d’une réponse avant de pouvoir envoyer ceci.",
  "form.requiredMark": "(réponse requise)",
  "form.whole": "{label} accepte un nombre entier.",
  "form.number": "{label} accepte un nombre.",
  "workspace.entry.panes": " · {n, plural, one {# volet} other {# volets}}",
  "workspace.tag.notRunning": "non actif",
  "workspace.tag.notRunning.why": "Ce déclencheur n’est pas actif, il ne trouve donc rien.",
  "workspace.tag.offInFile": "désactivé dans le fichier",
  "workspace.tag.offInFile.why": "Le fichier commité a désactivé ce déclencheur. Il ne trouve rien.",
  "workspace.tag.outputAttached": "sortie jointe",
  "workspace.tag.outputAttached.why":
    "Ce déclencheur demande que la sortie de la commande où il a trouvé sa correspondance soit envoyée avec ce prompt.",
  "workspace.tag.noOutputAttached": "aucune sortie jointe",
  "workspace.tag.noOutputAttached.why":
    "Il n’a pas demandé à joindre la sortie de la commande, et cette action ne fait rien sans elle.",
  "workspace.tag.enabled": "activé",
  "workspace.tag.enabled.why": "Couvert par la réponse enregistrée ci-dessous.",
  "workspace.tag.notEnabled": "non activé",
  "workspace.tag.notEnabled.why":
    "Tervin a trouvé ceci et n’a pas été informé qu’il peut l’utiliser. Le déclencheur trouve toujours des correspondances ; cette action n’a pas lieu.",
  "workspace.tag.found": "trouvé · non activé",
  "workspace.tag.found.why": "Tervin a trouvé ce fichier et n’a pas été informé qu’il peut l’utiliser.",
  "workspace.tag.matchingNow": "actif maintenant",
  "workspace.tag.matchingNow.why":
    "Compilé à l’ouverture du projet et appliqué à la sortie de ce projet. Ce que décide la réponse ci-dessous vaut action par action.",
  "workspace.tag.unreadable": "n’a pas pu être lu",
  "workspace.tag.unreadable.why": "Tervin n’a pas pu lire ce fichier, il n’y a donc rien à activer ici.",
  "workspace.action.runs": "Exécute",
  "workspace.action.startsThread": "Démarre un Thread",
  "workspace.action.highlight": "Marque la ligne",
  "workspace.action.notify": "Le signale",
  "workspace.action.capture": "Le note sur le Block",
  "workspace.active.highlight":
    "Non effectué : rien dans cette version ne marque une ligne dans un volet. La marque que laisse une correspondance est la note sur son Block.",
  "workspace.active.notify":
    "Déjà actif : une ligne dans votre bandeau de notifications portant le nom de ce déclencheur tiré de ce fichier. Il n’exécute rien et n’envoie rien.",
  "workspace.active.capture": "Déjà actif : ceci n’exécute rien et n’envoie rien.",
  "workspace.reach.notebook.prose": "Prose seulement : ce notebook ne contient aucune cellule de commande.",
  "workspace.reach.notebook.cells":
    "Des cellules de commande, exécutées une à une depuis le panneau Notebooks.",
  "workspace.reach.savedCommands":
    "Listées ici, et non adoptées : Commandes enregistrées propose celles que vous avez enregistrées sur cette machine. Activer n’y ajoute pas celles-ci.",
  "workspace.reach.layout":
    "Ouverte d’ici seulement, par Examiner : il liste le répertoire et la commande de chaque volet, et retire tout ce que le fichier désigne à exécuter, avant que quoi que ce soit s’ouvre, et rien ne s’ouvre tant que vous n’appuyez pas sur Ouvrir là-bas. La lire exige que ce répertoire soit activé. Connexions → Configurations de lancement ne propose que celles stockées sur cette machine.",
  "workspace.layout.review": "Examiner",
  "workspace.reach.sidecars":
    "Programmes que ce projet demande à Tervin de garder en cours d’exécution. Activer n’en démarre aucun : chacun ne démarre que lorsque vous appuyez sur Démarrer dans Réglages, Avancé, Sidecars, avec le contrôle externe activé, et sa ligne de commande passe quand même par Tervin Rules. Ce qu’un sidecar envoie sur le réseau lui est propre, et Tervin ne le surveille pas.",
  "workspace.reach.routing":
    "Règles proposant à quel agent va une Task. Activer laisse les règles actives choisir l’agent avant les vôtres, parmi vos propres profils ; une règle nomme un runtime et rien d’autre, et n’exécute rien.",
  "workspace.reach.policy":
    "Non couvert par l’activation de ce répertoire. Réglages, Approbations indique lesquelles de ces règles sont en vigueur, et c’est là qu’une règle qui autorise est approuvée.",
  "workspace.reach.policy.allows":
    "{n, plural, one {# d’entre elles autorise, et n’est} other {# d’entre elles autorisent, et ne sont}} en vigueur que tant que vous y avez approuvé les octets exacts de ce fichier.",
  "workspace.routing.keywords": "quand la Task dit",
  "workspace.routing.categories": "ou pour la catégorie",
  "workspace.routing.off.why": "Le fichier commité a désactivé cette règle. Elle ne choisit rien.",
  "workspace.routing.always": "jamais d’elle-même : ni mot-clé ni catégorie",
  "workspace.decision.rules": "{lines} et {n, plural, one {# règle de routage} other {# règles de routage}}",
  "workspace.reach.triggers":
    "Ceux-ci s’appliquent à la sortie de ce projet maintenant. Activer ne couvre que les deux actions qui quittent le volet : exécuter une commande, et démarrer un Thread avec la sortie de la commande trouvée jointe. Une commande qu’un déclencheur exécute passe quand même par Tervin Rules, comme une que vous auriez tapée.",
  "workspace.stale":
    "Ces fichiers ont changé depuis que vous les avez activés le {when}, cette réponse ne couvre donc plus ce qui est ci-dessus. Rien d’ici ne s’exécute ni ne démarre tant qu’il n’a pas été relu.",
  "workspace.stale.matching":
    " Son {n, plural, one {# déclencheur s’applique} other {# déclencheurs s’appliquent}} toujours à la sortie de ce projet, ce qui n’exécute rien.",
  "workspace.unattended.lead": "Ce que l’activation démarre sans vous : ",
  "workspace.unattended.runs":
    "{n, plural, one {# commande} other {# commandes}} qu’un déclencheur d’ici exécute",
  "workspace.unattended.threads":
    "{n, plural, one {# Thread} other {# Threads}} qu’un déclencheur d’ici démarre",
  "workspace.unattended.and": ", et ",
  "workspace.unattended.rules":
    ". Un déclencheur se déclenche quand un motif correspond à la sortie de ce projet, sans personne présent. Une commande qu’il exécute est soumise à Tervin Rules comme toute autre : elles arrêtent ce qu’une règle nomme et ce que le classificateur juge risqué, et autorisent le reste sans demander.",
  "workspace.unattended.output":
    " Un Thread qui demande aussi à joindre la sortie de la commande trouvée envoie cette sortie à l’agent qui l’exécute ; c’est la seule chose de ce répertoire qui quitte cette machine.",
  "workspace.decision.lines": "{n, plural, one {cette # ligne de commande} other {ces # lignes de commande}}",
  "workspace.decision.above": "ce qui est ci-dessus",
  "workspace.decision.notPolicy": "{lines}, pas policy.yaml",
  "workspace.decision.given":
    "Activé le {when}, pour exactement {lines}. Toute modification de l’un d’eux redemande.",
  "workspace.decision.pending":
    "Activer enregistre que vous avez lu {lines}. Un workflow, une cellule de notebook et une configuration de lancement sont toujours démarrés à la main, et chaque étape de l’un d’eux passe par Tervin Rules ; une modification de l’un de ces fichiers redemande au lieu d’hériter de cette réponse.",
  "workspace.decision.withdraw": "Retirer",
  "workspace.decision.enable": "Activer pour ce projet",
  "keymap.scope.global": "Partout",
  "keymap.scope.global.hint":
    "En vigueur partout où se trouve le clavier, y compris dans un volet. Un raccourci ici n’atteint jamais le terminal.",
  "keymap.scope.terminal": "Dans un volet de terminal",
  "keymap.scope.terminal.hint":
    "Comparé avant les raccourcis globaux tant qu’un volet a le focus, un raccourci ici en masque donc un global de même forme au lieu d’entrer en collision.",
  "keymap.scope.overlay": "Quand une surcouche est ouverte",
  "keymap.scope.overlay.hint":
    "La palette, la recherche, les Réglages et le reste. Ils tiennent déjà le clavier, Escape y est donc un raccourci et une lettre seule toujours pas.",
  "keymap.scope.composer": "Dans la zone de saisie d’un agent",
  "keymap.scope.composer.hint": "La zone de prompt de la surface Agents.",
  "keymap.scope.approval": "Dans un volet affichant une approbation",
  "keymap.scope.approval.hint":
    "Un volet dont l’agent attend une demande que Tervin peut encore arrêter. Les touches du terminal y fonctionnent aussi. Seul un refus est attribué : autoriser demande un appui sur la carte.",
  "keymap.none.searchNext":
    "Rien ne le déclenche. Le parcours des correspondances n’existe que dans la surcouche de recherche, avec Enter et ⇧Enter.",
  "keymap.none.searchPrev": "Rien ne le déclenche. ⇧Enter recule dans la surcouche de recherche.",
  "keymap.none.agentMode":
    "Rien ne le déclenche, et il n’y a aucun mode d’agent à faire défiler : un Thread s’exécute avec un profil d’agent, qu’ouvre ⇧⌘P.",
  "keymap.component.composerSend":
    "Géré par la zone de saisie du Thread elle-même ; le réattribuer ici ne le déplace pas. ⌘⏎ et ⌃⏎ envoient tous les deux.",
  "keymap.component.agentInterrupt":
    "Géré par la zone de saisie du Thread elle-même ; le réattribuer ici ne le déplace pas. Escape n’interrompt le tour qu’en mode natif d’édition du prompt, et seulement là où le runtime dit qu’un tour peut être interrompu ; en modes vim et emacs, c’est ⌘. qui le fait.",
  "keymap.component.composerRoute":
    "Géré par la zone de saisie du Thread elle-même ; le réattribuer ici ne le déplace pas. ⌘I et ⌃I inversent tous deux la route, et le contrôle Agent | Terminal de la zone de saisie est le même interrupteur en un clic.",
  "keymap.sendText.empty": "Il n’y a rien à envoyer. Écrivez le texte, échappements compris.",
  "keymap.sendText.controlChar":
    "Le texte contient un caractère de contrôle littéral, que le libellé du raccourci ne peut pas montrer. Écrivez-le plutôt \\r, \n, \\t ou \\xHH.",
  "keymap.tabGoto.hint": "La position de l’onglet dans la barre, comptée à partir de 1.",
  "keymap.tabGoto.refusal": "L’argument est une position d’onglet : un nombre entier, compté à partir de 1.",
  "keymap.hotkey.modifierOnly":
    "C’est un modificateur seul, ce qui est le début d’un raccourci et non un raccourci.",
  "keymap.hotkey.noModifier":
    "Un raccourci global sans modificateur est retenu par le système d’exploitation pour toutes les applications, la touche n’atteindrait donc plus ce dans quoi vous tapez. {advice}",
  "keymap.hotkey.unnameable":
    "Tervin ne peut pas nommer cette touche au système d’exploitation. Utilisez une lettre, un chiffre, une touche de fonction, une flèche ou une touche de ponctuation.",
  "keymap.advice.apple": "Ajoutez Command, Control ou Option.",
  "keymap.advice.other": "Ajoutez Control ou Alt.",
  "keymap.terminal.tab": "Tab complète un mot dans zsh et fish.",
  "keymap.terminal.escape": "Escape est une touche dont vim et readline dépendent.",
  "keymap.terminal.enter": "Enter exécute la commande.",
  "keymap.terminal.backspace": "Backspace modifie la ligne de commande.",
  "disclosure.note.guided": "Une phrase en langage clair sous une commande, et pas de seconde.",
  "disclosure.note.standard": "Le niveau par défaut. Des explications là où une surface en a à donner.",
  "disclosure.note.expert":
    "Aucun texte explicatif, et aucune confirmation sans rapport avec la sécurité. Les confirmations de sécurité restent : aucun niveau de Tervin n’en retire.",
  "disclosure.readsToday":
    "Une seule surface lit le niveau : en Guided, un Block porte une phrase sous la commande là où le classificateur de Tervin en a une, et aucune là où il n’en a pas. Rien d’autre ne change encore. Expert ne retire aucun texte, et aucun niveau ne retire une confirmation de sécurité.",
  "ledger.unread":
    "Le Ledger n’a pas pu être lu : cette fenêtre n’a pas pu demander, ce qui ne dit rien de ce qui s’est exécuté. {detail}",
  "ledger.reading": "Lecture du Ledger…",
  "ledger.actor.you": "Vous, à une invite sur cette machine.",
  "ledger.actor.agent": "Un tour d’agent. Le runtime s’est nommé {id}.",
  "ledger.actor.trigger": "Un déclencheur que vous avez configuré, nommé {name}.",
  "ledger.actor.external":
    "Quelque chose d’extérieur à Tervin qui s’est nommé {tool}. Un socket ne peut pas prouver qui s’y est connecté.",
  "ledger.actor.sidecar":
    "Le sidecar {name} du .tervin/ de ce projet, que Tervin a démarré : la demande portait le nonce que Tervin lui a remis. Un processus s’exécutant en votre nom qui lirait l’environnement du sidecar aurait le même nonce.",
  "ledger.actor.extension":
    "Le programme de l’extension {id}, que vous avez demandé à démarrer. Tervin Rules en a décidé, et Tervin n’arrête pas ce que le programme fait de lui-même.",
  "ledger.actor.unresolved":
    "Tervin n’a pas pu dire qui a exécuté ceci. Cela s’est exécuté dans un volet ouvert pour un Thread, et aucun envoi vu par Tervin n’y a été rattaché.",
  "ledger.actor.unreadable":
    "Un acteur que cette version ne sait pas lire. On ne sait pas ici qui a exécuté ceci.",
  "ledger.gate.unreadable":
    "Un gate que cette version ne sait pas lire. Rien ici ne dit s’il aurait pu arrêter ceci.",
  "ledger.gate.held": "Tervin a retenu ceci avant son exécution et a attendu une réponse.",
  "ledger.gate.observed": "Tervin a vu ceci et n’a pas pu l’arrêter. C’est enregistré, pas approuvé.",
  "ledger.gate.ungated":
    "Aucune règle n’a posé de question à ce sujet, rien ne l’a donc retenu. Ce n’est pas la même chose que de l’autoriser.",
  "ledger.column.stoppable": "Si Tervin a retenu ceci avant son exécution, ou l’a seulement vu passer.",
  "ledger.when.unrecorded": "Tervin n’a pas enregistré quand ceci a commencé.",
  "ledger.filter.notYou": "Agents, déclencheurs et tout ce qui est extérieur à Tervin.",
  "ledger.filter.couldntStop": "Tervin les a vus passer et n’aurait pas pu les empêcher.",
  "ledger.filter.stopped": "Refusé avant son exécution, ou arrêté en cours de route.",
  "ledger.controls.label": "Restreindre le Ledger",
  "ledger.search.label": "Restreindre le Ledger par texte",
  "ledger.search.placeholder": "restreindre par commande, par auteur ou par répertoire",
  "ledger.count": "{shown} sur {loaded} affichées · les plus récentes d’abord",
  "ledger.count.paged":
    "{shown} sur {loaded} affichées · les plus récentes d’abord · les {limit} plus récentes, aussi loin que va cette liste",
  "ledger.thread.open": "Thread",
  "ledger.thread.why":
    "Ouvrir l’enregistrement par Tervin de la session d’agent sous laquelle ce run est classé : ses prompts, ce qu’elle a modifié et ce qui a été refusé.",
  "ledger.thread.gone":
    "Ce Thread n’est plus dans cet espace de travail. La rétention élague l’historique des agents, et une ligne du Ledger survit à ce qu’elle nomme.",
  "ledger.back": "Retour au Ledger",
  "ledger.seal.check": "Vérifier le sceau",
  "ledger.seal.checking": "Vérification…",
  "ledger.seal.checkRunning": "le parcours est en cours",
  "ledger.seal.export": "Exporter le Ledger",
  "ledger.seal.exportRefused":
    "Aucune voie n’exporte le Ledger en entier ; une trace peut être copiée dans Runs, en Markdown ou comme déclaration in-toto non signée.",
  "ledger.seal.state.checking": "sceau en vérification",
  "ledger.seal.detail.checking": "parcours de chaque ligne",
  "ledger.seal.why.checking": "Rien n’est vérifié tant que le parcours n’est pas terminé.",
  "ledger.seal.state.unchecked": "sceau non vérifié",
  "ledger.seal.detail.unchecked": "rien ne l’a parcouru",
  "ledger.seal.why.unchecked":
    "Rien n’a vérifié ce fichier dans cette fenêtre. Un sceau non vérifié n’est pas un sceau intact.",
  "ledger.seal.state.intact": "sceau vérifié",
  "ledger.seal.detail.empty": "le Ledger est vide",
  "ledger.seal.detail.walked": "{n, plural, one {# ligne parcourue} other {# lignes parcourues}}",
  "ledger.seal.why.intact": "Le sceau de chaque ligne concorde avec la ligne précédente.",
  "ledger.seal.state.broken": "sceau rompu",
  "ledger.seal.detail.broken": "la ligne {seq} ne concorde pas",
  "ledger.seal.why.broken": "Une ligne ne correspond pas à son propre sceau.",
  "ledger.seal.state.unsealable": "sceau indécidable",
  "ledger.seal.detail.unsealable": "la ligne {seq} ne peut pas être scellée",
  "ledger.seal.why.unsealable":
    "Une ligne contient l’octet avec lequel le sceau sépare les champs, rien ne peut donc dire si elle a été modifiée.",
  "ledger.seal.state.unreadable": "sceau illisible",
  "ledger.seal.detail.unreadable": "la ligne {seq} ne peut pas être lue",
  "ledger.seal.why.unreadable":
    "Une ligne contient un gate, un résultat ou un acteur que cette version ne sait pas lire, son sceau ne peut donc pas être vérifié ici.",
  "ledger.unreadable": "illisible",
  "ledger.seal.state.endMismatch": "la fin ne correspond pas",
  "ledger.seal.detail.endMismatch": "la dernière ligne n’est pas la fin enregistrée",
  "ledger.seal.why.endMismatch":
    "Chaque ligne présente concorde avec la précédente, et l’enregistrement par le Ledger de sa dernière ligne manque ou désigne une autre fin.",
  "ledger.endMismatch.empty": "La fin ne correspond pas : {detail}.",
  "ledger.endMismatch":
    "La fin ne correspond pas : {detail}. {n, plural, one {La # ligne présente est conforme.} other {Les # lignes présentes sont conformes.}}",
  "ledger.intact.empty": "Aucune ligne n’est présente. Un Ledger vide est intact.",
  "ledger.intact.walked":
    "{n, plural, one {# run parcouru. Son sceau correspond.} other {Les # runs parcourus. Chaque sceau concorde avec la ligne précédente.}}",
  "ledger.row.seal": "Ligne {seq}, sceau {hash}",
  "ledger.intact.head":
    "La dernière ligne parcourue est la ligne {seq}, sceau {hash}. Des lignes coupées à la fin avec l’enregistrement de sa fin par le Ledger ne pourraient pas être distinguées d’ici.",
  "ledger.broken":
    "La ligne {seq} ne concorde pas : {detail} {n, plural, one {La # ligne qui la précède est conforme.} other {Les # lignes qui la précèdent sont conformes.}}",
  "ledger.unsealable":
    "La ligne {seq} ne peut pas être scellée : {detail} {n, plural, one {La # ligne qui la précède est conforme.} other {Les # lignes qui la précèdent sont conformes.}}",
  "ledger.row.refusal": "{by} : {detail}",
  "ledger.row.refusal.why": "Ce que dit le journal d’audit de ce refus. Le sceau ne le couvre pas.",
  "ledger.row.does":
    "Tape ceci à l’invite du volet qui a le focus. Aucun Return n’est envoyé avec ; les raccourcis de votre shell s’appliquent.",
  "ledger.fill.noPane": "Aucun volet n’a le focus, il n’y a donc nulle part où placer la commande.",
  "ledger.fill.noShell":
    "Le volet qui a le focus n’a aucun shell que cette fenêtre puisse atteindre, rien n’a donc été tapé.",
  "ledger.nomatch.lead": "Aucun run ne correspond.",
  "ledger.nomatch.way":
    "{n, plural, one {La seule ligne chargée par cette fenêtre n’est pas celle-là.} other {Aucune des # lignes chargées par cette fenêtre n’est celle-là.}}",
  "ledger.nomatch.clear": "Effacer la recherche et les filtres",
  "history.list.commands": "Historique",
  "history.list.prompts": "Prompts",
  "history.controls.label": "Rechercher et restreindre l’historique",
  "history.count.noMatches": "Aucune correspondance",
  "history.count.nothingCaptured": "Rien de capturé pour l’instant",
  "history.count.blocks": "{n, plural, one {# Block} other {# Blocks}}",
  "history.count.shownOf": "{shown} Blocks sur {matched}",
  "history.count.running": "{n} en cours",
  "history.count.searches": "cherche dans le texte des commandes, la sortie et les notes",
  "history.count.capped":
    "les {n} correspondances les plus récentes ; la requête s’arrête là, il peut donc y en avoir de plus anciennes",
  "history.filter.all": "Tout",
  "history.filter.all.hint":
    "Toutes les commandes renvoyées par cette requête, sans pastille pour les restreindre",
  "history.filter.failed": "Échouées",
  "history.filter.failed.hint":
    "Seulement les commandes terminées avec un code non nul ou ayant produit des erreurs",
  "history.filter.slow": "Lentes",
  "history.filter.slow.hint":
    "Seulement les commandes d’une seconde ou plus, là où la durée de la ligne cesse d’être en millisecondes",
  "history.filter.noted": "Annotées",
  "history.filter.noted.hint": "Seulement les commandes sur lesquelles vous avez écrit une note",
  "history.filter.bookmarked": "En favori",
  "history.filter.bookmarked.hint": "Les commandes que vous avez gardées exprès",
  "history.filter.thisProject": "Ce projet",
  "history.filter.thisProject.hint": "Seulement les commandes exécutées dans le projet actuellement ouvert",
  "history.filter.tag": "N’afficher que les Blocks étiquetés {name}",
  "history.filter.host": "Hôte",
  "history.filter.host.hint":
    "Seulement les commandes enregistrées sur une machine. Un Block dont l’hôte n’a jamais été déclaré est listé comme inconnu et ne peut pas être choisi ici.",
  "history.filter.host.all": "Tous les hôtes",
  "history.search.placeholder": "Rechercher commandes, sortie et notes",
  "history.search.label": "Rechercher dans l’historique",
  "history.stat.blocks": "Blocks",
  "history.stat.failures": "Échecs",
  "history.stat.withTests": "Avec résultats de tests",
  "history.stat.outputStored": "Sortie stockée",
  "history.stat.truncated": "Tronquées",
  "history.stat.truncated.hint":
    "La sortie a dépassé la limite en ligne et a débordé sur le disque. Déplier une ligne récupère le tout.",
  "history.notes":
    "La recherche porte aussi sur les notes. Ouvrez un Block et écrivez-en une, et les mots choisis le retrouveront plus tard, même quand rien dans la sortie ne les contient.",
  "history.about.show": "Afficher le total de ces résultats",
  "history.about.hide": "Masquer le total de ces résultats",
  "history.group.today": "Aujourd’hui",
  "history.group.yesterday": "Hier",
  "history.group.noProject": "aucun projet enregistré",
  "history.group.why":
    "Un volet, sur une branche, sur un jour. Une commande exécutée ailleurs, ou après minuit, commence le groupe suivant.",
  "history.view.commands": "Commandes",
  "history.view.commands.hint": "Chaque commande que vous avez exécutée, consultable par sa sortie",
  "history.view.prompts": "Prompts",
  "history.view.prompts.hint": "Tout ce que vous avez demandé à un agent, et ce qu’il a répondu",
  "history.detail.narrow":
    "La fenêtre est trop étroite pour l’inspecteur, une ligne s’ouvre donc dans la liste.",
  "history.detail.closed": "L’inspecteur est fermé, une ligne s’ouvre donc dans la liste.",
  "history.detail.request":
    "L’inspecteur tient une demande de permission, une ligne s’ouvre donc dans la liste.",
  "block.noCommand": "(aucune commande enregistrée)",
  "block.noExitStatus": "aucun code de sortie déclaré",
  "block.noExitStatus.why": "Le runtime a déclaré le résultat mais pas de code de sortie",
  "block.truncated.shell": "sortie tronquée à la limite de capture",
  "block.truncated.agent":
    "extrait seulement : un échantillon borné venant du runtime, pas le journal complet",
  "host.unknown": "une machine que Tervin ne peut pas nommer",
  "block.host.recorded": "Enregistré sur {host}",
  "block.host.unknown":
    "Aucun hôte n’a été enregistré pour ce Block. Tervin ne sait pas sur quelle machine il s’est exécuté, et ne suppose pas que c’est celle-ci.",
  "gate.stoppable": "peut être arrêtée",
  "gate.unstoppable": "ne peut pas être arrêtée",
  "inbox.label": "Décisions qui vous attendent",
  "inbox.count": "{n, plural, one {# décision qui vous attend} other {# décisions qui vous attendent}}",
  "inbox.order": "classées par ce qu’elles atteignent",
  "inbox.held": "en attente depuis {age}",
  "inbox.gate.stoppable.why":
    "Tervin retient cette action et ne l’exécutera pas tant que vous n’aurez pas répondu.",
  "inbox.gate.unstoppable.why":
    "Tervin a vu cette action et ne peut pas la retenir. Votre réponse est enregistrée pour elle.",
  "inbox.reach.named":
    "{n, plural, one {# chemin nommé, le plus large} other {# chemins nommés, le plus large}}",
  "inbox.reach.none": "Tervin n’a trouvé aucun chemin ici, on ne sait donc pas jusqu’où cela s’étend.",
  "inbox.reach.none.why":
    "blast_radius lit une ligne de commande pour les chemins qu’elle nomme. Cette demande n’en porte aucune qu’il ait pu lire.",
  "inbox.observed": "Tervin n’aurait pas pu arrêter ceci ; répondre enregistre ce que vous avez décidé.",
  "inbox.tooLate":
    "L’agent a cessé d’attendre celle-ci. Votre réponse est quand même enregistrée et crée toujours toute autorisation que vous choisissez.",
  "inbox.detail": "Détail",
  "inbox.detail.why": "Catégories de risque, effets de bord, chaque chemin nommé, et ce qui s’ensuit.",
  "inbox.detail.elsewhere":
    "La feuille répond à la demande posée en premier, quelle qu’elle soit, pas à celle-ci. Répondez à celle-ci ici.",
  "approval.notConfirmed.reEvaluate":
    "La demande d’origine a été refusée. Seul un workflow, un notebook ou un déclencheur en cours peut exécuter la modification, et elle doit d’abord passer par Tervin Rules.",
  "approval.notConfirmed.unknown":
    "N’est plus en attente : quelque chose d’autre y a répondu. Rien n’a été décidé ici.",
  "approval.notConfirmed.unconfirmed":
    "Touch ID n’a pas confirmé ceci, rien n’a donc été décidé. L’action ne s’est pas exécutée et la demande attend toujours. Appuyez de nouveau sur la même réponse pour réessayer.",
  "approval.notConfirmed.notNow":
    "Il n’a pas été possible de répondre maintenant, rien n’a donc été décidé. L’action ne s’est pas exécutée et l’agent attend toujours. La notification dit pourquoi.",
  "approval.notConfirmed.unavailable":
    "Tervin n’a pas pu demander d’empreinte digitale, rien n’a donc été décidé. L’action ne s’est pas exécutée et la demande attend toujours. Réglages → macOS → Sécurité et système dit ce que ce Mac a déclaré, et y désactiver « Exiger une empreinte digitale » permet d’y répondre de nouveau sur la feuille.",
  "approval.notConfirmed.undelivered":
    "L’agent avait cessé d’attendre cette réponse, il ne l’a donc pas entendue et rien ne s’est exécuté à partir d’elle.",
  "approval.notConfirmed.onceOnly":
    "Tervin n’a pas pris cette réponse, rien n’a donc été décidé, et la demande attend toujours.",
  "approval.onceOnly":
    "Cet agent agit directement sur la réponse de Tervin, cette seule demande peut donc être autorisée une fois ou refusée, et rien de permanent n’en est créé.",
  "approval.where.inspector": "l’inspecteur",
  "approval.where.queue": "la file",
  "approval.risk": "risque {level}",
  "approval.position": "1 sur {n}",
  "approval.heading.required": "Approbation requise",
  "approval.heading.observed": "Action observée",
  "approval.held": "Elle est retenue jusqu’à votre réponse. Refuser refuse réellement.",
  "approval.heldPast": "Elle était retenue jusqu’à votre réponse, et son délai est passé.",
  "approval.observed": "Tervin n’aurait pas pu arrêter ceci, et répondre ne l’annule pas.",
  "approval.action.label": "la ligne qui sera exécutée",
  "approval.action.claim":
    "telle qu’elle sera exécutée : une variable s’affiche comme elle-même, jamais sa valeur",
  "approval.action.writtenOut": "Écrite en clair, chaque caractère invisible nommé :",
  "approval.external.who": "outil externe",
  "inbox.attach.sheetOnly":
    "La lecture d’un aperçu n’est jointe que sur la feuille d’approbation, qui montre l’adresse d’où elle a été prise.",
  "inbox.external.sheetOnly":
    "Une commande venant de l’extérieur n’est autorisée que sur la feuille d’approbation, où chacun de ses caractères est écrit en clair.",
  "approval.external.claim":
    "Le nom est celui que l’outil se donne sur le socket de contrôle ; Tervin ne peut pas le vérifier.",
  "approval.external.onceOnly":
    "Une commande venant de l’extérieur ne s’exécute que sur votre réponse ici : une fois, exactement telle qu’affichée, ou pas du tout. Rien de permanent n’en est créé.",
  "approval.section.why": "Pourquoi on vous demande",
  "approval.section.affects": "Ce que cela touche",
  "approval.section.sideEffects": "Effets de bord attendus",
  "approval.section.pointed": "Vers quoi ceci est dirigé",
  "approval.leavesWorktree": "Ceci atteint l’extérieur de la copie du dépôt donnée à ce Thread.",
  "approval.tooLate.lead": "L’agent a cessé d’attendre celle-ci.",
  "approval.tooLate.rest":
    "Répondre enregistre quand même votre décision et crée toute autorisation que vous choisissez, mais ne peut pas arrêter l’action déjà laissée passer.",
  "approval.cannotStop.lead": "Tervin ne peut pas arrêter cette action.",
  "approval.cannotStop.rest":
    "Le runtime propre de l’agent l’exécute et décide de ses propres permissions. Tervin l’a classée et enregistrée, et peut arrêter tout le Thread, mais refuser ici n’arrête pas celle-ci. Ce n’est pas un bac à sable.",
  "approval.matchedRule": "Règle correspondante : {rule}",
  "approval.deciding": "Enregistrement de votre décision…",
  "approval.answerable.label": "Peut recevoir une réponse depuis",
  "approval.answerable.window": "cette fenêtre",
  "approval.answerable.socket":
    "cette fenêtre, et tervin ctl answer, qui ne peut que la refuser (le contrôle externe est activé)",
  "approval.refusedVia": "Refusée via {tool}.",
  "approval.refusedVia.audit": "Audit",
  "approval.defer.held":
    "Rien n’est décidé. La demande reste en attente et l’action reste bloquée ; vous y répondez dans {where}.",
  "approval.defer.observed":
    "Rien n’est décidé. La demande reste en attente et passe dans {where}. Tervin n’aurait de toute façon pas pu arrêter cette action.",
  "approval.defer.label": "Répondre dans {where}",
  "approval.edit.why":
    "Refuse la ligne d’origine. Seul un workflow, un notebook ou un déclencheur en cours peut exécuter la modification, et elle doit d’abord passer par Tervin Rules. La demande d’un agent ne peut pas être modifiée : son runtime n’a aucun moyen de recevoir une autre commande.",
  "approval.edit.label": "Exécuter la ligne modifiée si Tervin Rules l’autorise",
  "approval.allowOnce": "Autoriser une fois",
  "approval.attachOnce": "Joindre une fois",
  "approval.refuseAttach": "Refuser",
  "approval.acknowledge": "Prendre acte",
  "approval.allowTask": "Autoriser pour cette tâche",
  "approval.acknowledgeTask": "Prendre acte pour cette tâche",
  "approval.allowWorkspace": "Autoriser pour cet espace de travail",
  "approval.acknowledgeWorkspace": "Prendre acte pour cet espace de travail",
  "approval.workspace.why": "S’applique à cette action exacte seulement, pas à des actions similaires",
  "approval.dontRun": "Ne pas l’exécuter",
  "approval.recordRefusal": "Enregistrer un refus",
  "approval.alwaysDeny": "Toujours refuser ceci",
  "approval.alwaysDeny.why":
    "Refuse ceci et ajoute une règle qui refuse désormais cette ligne, quel que soit son espacement et qui que ce soit qui la demande. Vous pouvez la supprimer dans les Réglages.",
  "approval.alwaysDeny.name": "Toujours refusé depuis une approbation",
  "approval.alwaysDeny.reason": "L’utilisateur refuse toujours ceci.",
  "deck.group.waiting": "Vous attend",
  "deck.group.working": "Au travail",
  "deck.group.failed": "Échoué",
  "deck.group.done": "Terminé",
  "deck.group.idle": "Inactif ou inconnu",
  "deck.group.heading": "{heading} · {n}",
  "deck.background.label": "Ce que Tervin fait lui-même",
  "deck.background.heading": "En arrière-plan · {n}",
  "deck.background.line": "Rien de cela n’est un agent et rien de cela ne vous attend.",
  "deck.heading.reading": "Lecture de ce que ce projet a exécuté",
  "deck.heading.unread": "Ce que ce projet a exécuté n’a pas pu être lu",
  "deck.heading.none": "Aucun agent pour l’instant",
  "deck.heading.waiting":
    "{waiting} sur {total, plural, one {# agent} other {# agents}} {waiting, plural, one {a besoin} other {ont besoin}} de vous",
  "deck.heading.calm":
    "{n, plural, one {# agent, aucun ne vous attend} other {# agents, aucun ne vous attend}}",
  "deck.newThread.why": "Démarrer un Thread, en laissant continuer celui qui est en cours",
  "deck.newThread.whyChord": "Démarrer un Thread, en laissant continuer celui qui est en cours ({chord})",
  "deck.forgetAll": "Effacer l’historique",
  "deck.forgetAll.why": "Oublier chaque Thread enregistré. Les Blocks ne sont pas touchés.",
  "deck.forgetAll.confirm":
    "{n, plural, one {Oublier # Thread enregistré ? Sa chronologie disparaît ; les Blocks qu’il a produits restent.} other {Oublier # Threads enregistrés ? Leurs chronologies disparaissent ; les Blocks qu’ils ont produits restent.}}",
  "deck.forgetAll.confirmAtLeast":
    "Oublier tous les Threads enregistrés, {n} ou plus ? Leurs chronologies disparaissent ; les Blocks qu’ils ont produits restent.",
  "deck.forgetAll.do": "Les oublier",
  "deck.forgetAll.cancel": "Annuler",
  "deck.filter.placeholder": "Filtrer par titre, runtime ou répertoire",
  "deck.filter.label": "Filtrer les Threads",
  "deck.filter.count": "{shown} sur {total}",
  "deck.filter.clear": "Effacer",
  "deck.filter.clear.why": "Afficher de nouveau tous les Threads",
  "deck.decisions": "{n, plural, one {# décision} other {# décisions}}",
  "deck.decisions.why":
    "{decisions, plural, one {# décision} other {# décisions}} sur {threads, plural, one {# Thread en attente} other {# Threads en attente}}, y compris celles qui n’appartiennent à aucun Thread",
  "deck.rename": "Renommer",
  "deck.rename.label": "Renommer {title}",
  "deck.rename.why": "Donner à « {title} » un nom de votre choix",
  "deck.title.why": "{title}\nDouble-cliquez pour renommer",
  "deck.age.why": "Depuis le dernier événement de ce Thread",
  "deck.interrupted": "n’a pas survécu au redémarrage · était {doing}",
  "deck.interrupted.why":
    "Ce Thread n’a pas survécu au redémarrage. L’agent s’exécutait comme processus enfant de la fenêtre qui s’est fermée, il ne restait donc rien à quoi se rattacher. Il était {doing}{where}.",
  "deck.interrupted.in": " dans {cwd}",
  "deck.providerGated": "gate du fournisseur",
  "deck.gate.why":
    "Tervin retient les actions de ce Thread et attend une réponse avant qu’elles s’exécutent.",
  "deck.cost.why": "Ce que ce runtime a déclaré avoir dépensé jusqu’ici.",
  "deck.cost.none": "non déclaré",
  "deck.cost.none.why":
    "Aucun relevé de coût n’est arrivé. Un runtime qui ne chiffre pas ses tours n’en envoie pas, et un Thread enregistré n’a aucun événement tant qu’il n’est pas ouvert.",
  "deck.plan": "Plan",
  "deck.plan.why": "Ouvrir le plan de ce Thread",
  "deck.forget": "Oublier",
  "deck.forget.why": "Oublier « {title} » : la chronologie disparaît, ses Blocks restent",
  "agents.role.none": "aucun role",
  "agents.role.why": "Le Role donné à la Task qui a lancé ce Thread, tel qu’il était au lancement.",
  "agents.role.level.why":
    "Le Role sous lequel ce Thread a été lancé, et son niveau de permission, fixé au lancement. Le niveau est plus strict que vos règles, jamais plus souple, et couvre les actions que cet agent soumet à Tervin.",
  "agents.role.none.why":
    "Ce Thread n’a pas été lancé depuis une Task avec un Role, aucun n’est donc nommé. Un profil nomme une configuration et un identifiant de runtime un programme, et aucun des deux n’est un Role.",
  "agents.spec.none": "aucune spec",
  "agents.spec.none.why":
    "Rien dans cette version n’écrit de Spec, aucun Thread n’en a donc une à laquelle se lier. La surface Specs la remplit à la phase 3.",
  "agents.duration.why":
    "Entre la première chose que ce Thread a été vu faire et la dernière. La dernière chose d’un Thread en cours n’est pas terminée, la durée continue donc de monter.",
  "agents.duration.none.why":
    "Rien n’a été observé sur ce Thread, il n’y a donc pas deux bornes entre lesquelles mesurer. Un Thread relu depuis la base de données n’a aucun événement tant qu’il n’est pas ouvert.",
  "agents.isolation.worktree": "Worktree",
  "agents.isolation.container": "Conteneur",
  "agents.isolation.gvisor": "gVisor",
  "agents.isolation.shared": "Partagé",
  "agents.absent": "non enregistré",
  "agents.isolation.none.why":
    "Tervin n’a pas placé ce Thread, l’endroit où ses modifications arrivent n’est donc pas quelque chose que Tervin a vu décider.",
  "agents.kebab.terminal": "Ouvrir dans Terminal",
  "agents.timeline.close": "Tous les agents",
  "agents.timeline.close.why":
    "Afficher de nouveau chaque agent. « {title} » continue de tourner, reste sélectionné, et la zone de saisie ci-dessous lui envoie toujours.",
  "agents.inbox.way": "Vos réponses sont enregistrées dans Historique.",
  "agents.start": "Démarrer un agent",
  "agents.group.waiting": "Vous attend",
  "agents.group.running": "En cours",
  "agents.group.finished": "Terminés",
  "agents.flagged": "Signalé parce que {reason}",
  "agents.openTerminal": "Ouvrir dans le terminal",
  "agents.openPane": "Ouvrir son volet",
  "agents.answerTerminal": "Répondre dans le terminal",
  "agents.open": "Ouvrir",
  "agents.stop": "Arrêter",
  "agents.running.for": "en cours depuis {span}",
  "agents.pinned.label": "Agents, épinglés à côté du terminal",
  "agents.pinned.title": "Agents",
  "agents.pinned.word": "Épinglé",
  "agents.pinned.close": "Fermer le panneau Agents épinglé",
  "agents.pinned.narrow":
    "Le panneau Agents est épinglé et n’est pas affiché : à côté de lui, le terminal aurait moins de 80 colonnes. Élargissez la fenêtre pour le voir.",
  "agents.pinned.none": "Aucun Thread d’agent pour l’instant.",
  "agents.stop.why": "Arrêter le tour en cours. La session reste ouverte.",
  "agents.reviewChanges": "Examiner les changements",
  "agents.reviewChanges.why": "Tervin a donné à cet agent un worktree à lui ; Review le lit.",
  "agents.terminal": "Ouvrir un terminal",
  "agents.terminal.why":
    "Un shell à vous dans le worktree de cet agent. Ce que vous y exécutez est à vous et n’est pas compté à l’agent.",
  "agents.outside": "Non démarré par Tervin",
  "agents.outside.note":
    "Tervin peut voir les commandes de cet agent mais ne peut ni les mettre en pause ni les arrêter.",
  "agents.observedAt": "observé à {time}",
  "agents.question.absent":
    "Tervin n’a aucune question ouverte de cet agent, il ne peut donc pas dessiner les réponses ici. S’il en pose une, la question est dans son terminal.",
  "agents.question.mayEnd":
    "Tant que vous n’avez pas commencé à répondre à une question, {agent} peut y mettre fin sans réponse.",
  "agents.question.pickSeveral": "Plusieurs peuvent être choisies, puis envoyées ensemble.",
  "agents.question.send": "Envoyer la réponse",
  "agents.question.sent": "Choisi : {answer}. {agent} ne l’a pas encore confirmé.",
  "agents.question.together":
    "Les questions posées ensemble reçoivent leurs réponses ensemble, une fois que chacune en a une.",
  "agents.question.timedOut": "expirée, sans réponse",
  "agents.approval.elsewhere":
    "Tervin ne retient pas cette demande, on ne peut donc pas y répondre ici. L’agent pose la question dans son terminal.",
  "agents.review.elsewhere": "L’agent a demandé une revue. Son terminal dit de quoi.",
  "agents.rebuild": "Reconstruire l’index",
  "agents.rebuild.why":
    "Parcourir de nouveau le projet. La ligne ajoutée ci-dessous dit ce que le parcours a trouvé, ou pourquoi il s’est arrêté.",
  "thread.profile.shadowed":
    "Deux profils sont enregistrés avec l’identifiant « {id} », et tout ce qui résout un profil prend le premier, cette ligne ne peut donc être ni sélectionnée ni démarrée. Donnez à l’un un identifiant différent.",
  "thread.profile.shadowedIn":
    "Deux profils sont enregistrés avec l’identifiant « {id} », et tout ce qui résout un profil prend le premier, cette ligne ne peut donc être ni sélectionnée ni démarrée. Donnez à l’un un identifiant différent dans {path}.",
  "thread.fill.multiline":
    "Le texte fait plusieurs lignes, et un volet exécute chaque ligne terminée par un saut de ligne, rien n’a donc été rempli et rien ne s’est exécuté. Envoyez-le plutôt à un agent : ⌘I inverse la route.",
  "thread.fill.noPane": "Aucun volet n’a le focus, il n’y a donc nulle part où remplir.",
  "thread.fill.noShell":
    "Le volet qui a le focus n’a aucun shell que cette fenêtre puisse atteindre, rien n’a donc été rempli.",
  "thread.turnLimit.unstated":
    "Ce runtime signale un tour déjà en cours. Il n’a pas dit pourquoi un second est refusé.",
  "thread.turnLimit.held":
    "{reason} Tervin garde votre prochain prompt et l’envoie quand ce tour se termine.",
  "thread.held.overCap":
    "Tervin n’a pas pu garder {count, plural, one {# événement} other {# événements}} arrivés pour « {title} » avant que cette fenêtre ait enregistré le Thread. Sa chronologie ici ne les contient pas.",
  "thread.held.evicted":
    "Des événements sont arrivés pour plus de {max} Threads que cette fenêtre n’avait pas encore enregistrés, et le plus ancien a été écarté pour faire de la place. La chronologie de ce Thread ici ne les contient pas.",
  "thread.return.why": "Revient à la surface, au Thread et au volet d’où vous veniez.",
  "thread.interrupt": "Interrompre",
  "thread.interrupt.why":
    "Arrêter le tour en cours. La session reste ouverte et peut recevoir un autre prompt.",
  "thread.interrupt.failed": "Le tour n’a pas été interrompu, il est donc toujours en cours : {reason}",
  "thread.route.line": "Route : {rule} · {runtime} · profil {profile}",
  "thread.route.good": "Bonne",
  "thread.route.wrongAgent": "Mauvais agent",
  "thread.route.failed": "Échouée",
  "thread.route.rateFailed": "La note n’a pas été enregistrée : {reason}",
  "thread.none": "Aucun Thread en cours",
  "thread.timeline.label": "Chronologie du Thread",
  "thread.earlier.count.one": "1 événement antérieur n’est pas affiché.",
  "thread.earlier.count": "{n} événements antérieurs ne sont pas affichés.",
  "thread.earlier.show": "Afficher les événements antérieurs",
  "thread.earlier.asking": "Lecture des événements antérieurs",
  "thread.earlier.none": "Il n’y a pas d’événements antérieurs.",
  "thread.earlier.unreadable.one": "1 événement enregistré n’a pas pu être lu.",
  "thread.earlier.unreadable": "{n} événements enregistrés n’ont pas pu être lus.",
  "thread.perms.tervin": "Tervin Rules contrôle ce Thread",
  "thread.perms.provider": "Approbations natives du fournisseur",
  "thread.protocol.acp": "Parle ACP v{version}, comme l’agent a répondu au démarrage de cette session.",
  "thread.route.label": "Envoyer à",
  "thread.route.agent": "Agent",
  "thread.route.terminal": "Terminal",
  "thread.route.agent.why": "Envoyer le texte à l’agent comme prompt. ⌘I inverse la route.",
  "thread.route.terminal.why":
    "Tape le texte à l’invite du volet qui a le focus. Aucun Return n’est envoyé avec ; les raccourcis de votre shell s’appliquent. ⌘I inverse la route.",
  "thread.profile.label": "Profil d’agent",
  "thread.profile.why": "Quel agent et quel compte utiliser",
  "thread.profile.shadowedTag": " · second profil sous cet identifiant",
  "thread.profile.sensitive": "Ce profil utilise un compte professionnel ou partagé",
  "thread.profile.badge": "compte {badge}",
  "thread.profile.badge.shared": "partagé",
  "thread.profile.none": "Aucun profil d’agent configuré",
  "thread.share": "Partager le répertoire du projet",
  "thread.share.why":
    "Un Thread reçoit par défaut son propre worktree git, ce qui tient les agents à l’écart des fichiers les uns des autres. Partager le dirige vers le répertoire où vous travaillez, là où se trouve le travail non commité.",
  "thread.appliesToNext": " S’applique au prochain Thread, pas à celui en cours.",
  "thread.vim.why": "Escape pour le mode normal, i pour insérer",
  "thread.vim.normal": "NORMAL",
  "thread.vim.insert": "INSERTION",
  "thread.reasoning.show": "Afficher le raisonnement",
  "thread.reasoning.hide": "Masquer le raisonnement",
  "thread.reasoning.why": "Le raisonnement reste replié par défaut",
  "thread.reasoning.measured":
    "Pas encore de texte de raisonnement dans ce Thread. Un décompte en est arrivé, et il s’affiche au-dessus de la zone de saisie pendant un tour.",
  "thread.reasoning.absent":
    "Aucun raisonnement dans ce Thread : ni le texte ni un décompte ne sont arrivés.",
  "thread.reasoning.meter": "Raisonnement · ",
  "thread.reasoning.tokens": "~{n} tokens",
  "thread.composer.terminal":
    "Écrivez une ligne. ⌘⏎ la tape à l’invite du volet sans Return ; les raccourcis de votre shell s’appliquent.",
  "thread.composer.reply": "Répondre à l’agent… @ joint un fichier ou s’adresse à un Thread actif",
  "thread.composer.steer": "Orienter le tour en cours. ⌘⏎ y envoie ceci.",
  "thread.composer.joins":
    "L’agent travaille. ⌘⏎ envoie ceci dans la même conversation sans arrêter le tour.",
  "thread.composer.start":
    "Décrivez une tâche. @ joint un fichier ou s’adresse à un Thread actif, ⌘⏎ envoie.",
  "thread.composer.label": "Prompt",
  "thread.composer.restReply": "Message à {handle}",
  "thread.composer.restStart": "Décrivez une tâche pour un nouvel agent",
  "thread.composer.restTerminal": "Écrivez une ligne pour l’invite de ce volet",
  "thread.composer.sends": "pour envoyer",
  "thread.composer.interrupts": "pour interrompre",
  "thread.attachments.clear": "Effacer",
  "thread.attachments.lead":
    "{n, plural, one {# pièce jointe part avec ce prompt} other {# pièces jointes partent avec ce prompt}}",
  "thread.attachments.remove": "Retirer",
  "thread.held":
    "{n, plural, one {Gardé par Tervin. Envoyé quand ce tour se termine.} other {Gardés par Tervin. Envoyés dans l’ordre, un par tour, à partir de la fin de ce tour. # en attente.}}",
  "thread.held.attachments": "{n, plural, one {# pièce jointe} other {# pièces jointes}}",
  "thread.held.cancel": "Annuler",
  "thread.held.cancel.why": "Abandonner ce prompt. Rien n’a été envoyé, rien n’est donc interrompu.",
  "thread.held.stopped":
    "Gardés par Tervin. Le premier n’a pas été envoyé, et rien ne part d’ici tant que vous ne l’avez pas renvoyé ou annulé.",
  "thread.held.unsent": "L’envoi a échoué : {reason}",
  "thread.held.ended": "La session s’est terminée avant qu’il puisse être envoyé.",
  "thread.held.again": "Renvoyer",
  "thread.held.drop.why": "Retirer ce prompt et ce qui y est joint.",
  "thread.send.type": "Taper dans le volet",
  "thread.send.working": "Au travail…",
  "thread.send.hold": "Retenir",
  "thread.send.send": "Envoyer",
  "thread.send.start": "Démarrer le Thread",
  "thread.send.stop": "Arrêter",
  "threads.column.label": "Threads",
  "threads.feedLost":
    "Cette fenêtre ne reçoit pas les mises à jour des Threads, ce qu’elle affiche peut donc être périmé.",
  "threads.feedLost.reload": "Recharger",
  "threads.rate": "{rate} tok/s",
  "threads.rate.why":
    "Mesuré entre les deux derniers relevés d’utilisation envoyés par ce runtime. Ce n’est pas une moyenne du run.",
  "threads.deadline.open": "attend votre réponse",
  "threads.deadline.open.why": "L’agent attend aussi longtemps qu’il vous faut.",
  "threads.deadline.hook": "retenu environ {n} secondes",
  "threads.deadline.hook.why":
    "Un hook Claude Code : retenu environ {n} secondes, puis l’appel d’outil est refusé. La demande reste ici, et votre réponse est quand même enregistrée.",
  "threads.deadline.passed": "sans réponse à temps",
  "threads.kebab.pause": "Mettre en pause",
  "threads.kebab.kill": "Tuer",
  "threads.kebab.cleanup": "Nettoyer le worktree",
  "threads.kebab.bundle": "Copier le dossier de contexte",
  "threads.kebab.window": "Ouvrir dans une nouvelle fenêtre",
  "threads.kebab.split": "Ouvrir dans une division",
  "threads.kebab.resume": "Reprendre",
  "threads.kept.back":
    "{n, plural, one {# agent a continué} other {# agents ont continué}} pendant que Tervin était fermé. Ce {n, plural, one {qu’il a demandé} other {qu’ils ont demandé}} entre-temps n’a pas reçu de réponse, et est demandé maintenant.",
  "threads.kept.unread":
    "Tervin n’a pas pu chercher les agents restés en cours pendant qu’il était fermé, il se peut donc qu’un s’exécute encore : {reason}",
  "threads.resume.offer":
    "Reprendre, dans son menu, le redémarre avec la reprise propre à son runtime, là où il s’exécutait, avec le profil, le mode, le Role et la limite de tokens de sa fiche. Tervin ne lui envoie aucun prompt, et le tour où il était n’est pas continué par Tervin.",
  "threads.resume.unrecorded":
    "Tervin n’a aucune trace de la façon dont ce Thread a été lancé, il ne peut donc pas le reprendre : il a été démarré avant que Tervin en garde une, vu dans un volet, exécuté dans un conteneur, ou arrêté.",
  "threads.resume.noSession":
    "{runtime} n’a déclaré aucun identifiant de session pour ce Thread, il n’y a donc rien à reprendre.",
  "threads.resume.done":
    "Tervin a redémarré « {title} » avec son identifiant de session enregistré et ne lui a envoyé aucun prompt. Si son runtime a repris la session, cela se voit quand il répond.",
  "threads.kebab.fork": "Forker dans un nouveau worktree",
  "threads.fork.ask":
    "Le forker ? Un nouveau Thread reçoit une copie de la conversation et son propre worktree, pris au dernier commit d’ici. Les changements non commités ne sont pas repris. Aucun prompt n’est envoyé, et Tervin ne change rien dans ce Thread.",
  "threads.fork.confirm": "Forker",
  "threads.fork.done":
    "Un fork de « {title} » a été démarré dans son propre worktree. Les changements non commités n’ont pas été repris, et aucun prompt n’a été envoyé.",
  "threads.fork.from": "Forké depuis « {title} »",
  "threads.fork.fromForgotten": "Forké depuis un Thread que cette fenêtre ne liste pas",
  "threads.fork.off": "Le fork est désactivé : {why}",
  "threads.fork.busy": "un tour est en cours. Forkez ce Thread quand il se termine.",
  "threads.fork.task":
    "ce Thread travaille sur une Task, et un seul agent tient une Task à la fois. Copiez le dossier de contexte, puis collez-le dans un nouveau Thread.",
  "threads.fork.unrecorded":
    "Tervin n’a aucune trace d’une conversation qu’il puisse copier pour ce Thread. Copiez le dossier de contexte, puis collez-le dans un nouveau Thread.",
  "threads.fork.unseen":
    "Tervin n’a pas vu ce runtime copier une conversation. Copiez le dossier de contexte, puis collez-le dans un nouveau Thread.",
  "threads.kebab.compact": "Raccourcir la conversation",
  "threads.compact.ask":
    "Demander à l’agent de la raccourcir ? Il remplace la partie ancienne de ce dont il se souvient par un résumé qu’il écrit. Des détails peuvent se perdre, cela ne peut pas être annulé ici, et cela consomme des tokens. Cette chronologie reste entière.",
  "threads.compact.confirm": "Raccourcir",
  "threads.compact.off": "Raccourcir est désactivé : {why}",
  "threads.compact.busy": "un tour est en cours. Raccourcissez la conversation quand il se termine.",
  "threads.compact.none": "Tervin n’a aucune session de ce Thread à interroger.",
  "threads.compact.unseen": "Tervin ne connaît aucun moyen que ce runtime aurait de le faire.",
  "threads.kebab.reason.record":
    "Tervin n’a aucune session pour ce Thread, il n’y a donc rien à mettre en pause ni à terminer. Tervin n’a pas non plus de commande qui ouvre une seconde fenêtre sur un Thread.",
  "threads.kebab.reason.window":
    "Tervin n’a aucune commande qui ouvre une seconde fenêtre sur un Thread, Ouvrir dans une nouvelle fenêtre ne fait donc rien pour l’instant.",
  "threads.pause.none":
    "Aucun tour n’était en cours quand Pause a été appuyé, rien n’a donc été mis en pause.",
  "threads.kebab.reason.idle":
    "Aucun tour n’est en cours, il n’y a donc rien à mettre en pause. Tervin n’a pas non plus de commande qui ouvre une seconde fenêtre sur un Thread.",
  "threads.kebab.reason.both":
    "Ce runtime n’a pas déclaré qu’un tour peut être interrompu, et Tervin n’a aucune commande qui ouvre une seconde fenêtre sur un Thread.",
  "threads.bundle.copied":
    "Le briefing est dans le presse-papiers. Rien n’a été envoyé : collez-le là où vous voulez qu’il soit lu.",
  "threads.bundle.refused":
    "Le briefing a été construit et le presse-papiers l’a refusé, rien n’a donc été copié.",
  "thread.model.label": "Modèle",
  "thread.model.why": "Le modèle avec lequel un Thread démarre.{scope}",
  "thread.effort.label": "Effort",
  "thread.effort.why": "La quantité de raisonnement à dépenser.{scope}",
  "thread.effort.perModel":
    "Ce runtime publie les niveaux de raisonnement par modèle. Choisissez un modèle pour voir ceux qu’il accepte.",
  "thread.startMode.label": "Mode de démarrage",
  "thread.startMode.why": "Le mode dans lequel un Thread démarre.{scope}",
  "thread.startMode.default": "Mode de démarrage : par défaut",
  "thread.nextThread": "prochain Thread",
  "thread.nextThread.why": "S’appliquent quand le prochain Thread démarre",
  "thread.cwd.pinned.why": "Épinglé. Le prochain Thread démarre ici.",
  "thread.cwd.following.why": "Suit le volet qui a le focus. Cliquez pour saisir un autre répertoire.",
  "thread.cwd.pinnedPrefix": "épinglé · ",
  "thread.cwd.unpin": "désépingler",
  "thread.cwd.unpin.why": "Revenir à suivre le volet qui a le focus",
  "thread.cwd.label": "Répertoire du prochain Thread",
  "thread.destination.running": "Ce prompt va au Thread qui travaille dans {cwd}.",
  "thread.destination.runningUnknown":
    "Ce prompt va au Thread en cours, qui n’a pas déclaré dans quel répertoire il travaille.",
  "thread.destination.projectRoot":
    "Le prochain Thread est dirigé vers la racine du projet. Tervin n’a pas encore lu de quel répertoire il s’agit.",
  "thread.destination.shared": "Le prochain Thread est dirigé vers {cwd} et modifie ce répertoire lui-même.",
  "thread.destination.own":
    "Le prochain Thread est dirigé vers {cwd}. S’il modifie ce répertoire ou sa propre copie est dit à son démarrage.",
  "thread.destination.addressed":
    "{handle} s’adresse au Thread « {name} ». Ce prompt y va plutôt qu’au Thread sélectionné, et Tervin bascule vers lui.",
  "thread.mention.lead": "S’adresser à un Thread actif",
  "thread.mention.label": "Threads actifs",
  "thread.subagent.noun": "sous-agent",
  "thread.subagent.tools": "{n, plural, one {# outil} other {# outils}}",
  "thread.subagent.tokens": "{n, plural, one {# token} other {# tokens}}",
  "thread.subagent.tokensK": "{n}k tokens",
  "thread.subagent.stats": "{tools} · {tokens} · {seconds}s",
  "thread.mode.label": "Mode",
  "thread.mode.unnamed": "Mode",
  "thread.mode.busy": "En attente que l’agent accepte le nouveau mode.",
  "thread.mode.noProcess":
    "Il n’y a aucun processus en cours sur lequel définir un mode. Le sélecteur à côté définit le mode dans lequel le prochain Thread démarre.",
  "thread.mode.why": "Comment cet agent gère les permissions",
  "thread.mode.inert": "aucun processus en cours sur lequel le définir",
  "thread.mode.refused": "{modes} non proposés",
  "thread.mode.refused.why":
    "Tervin ne propose pas de mode qui désactive d’un coup tous les contrôles de permission, car un produit qui vous dit que vos actions sont examinables ne peut pas aussi vous donner un seul clic qui cesse de les examiner.",
  "thread.end": "Terminer le Thread",
  "thread.end.why": "Arrêter cette session et décider du sort de son worktree",
  "thread.end.confirm": "Le terminer ? Le travail non commité dans son worktree est conservé.",
  "thread.end.ending": "Fermeture…",
  "thread.end.cancel": "Annuler",
  "thread.worktree.none": "Thread terminé. Il n’avait pas de worktree à lui, rien n’a donc été supprimé.",
  "thread.worktree.removed":
    "Thread terminé. Son worktree était propre, {path} et la branche {branch} ont donc disparu.",
  "thread.worktree.branchKept":
    "Thread terminé. {path} a été supprimé ; la branche {branch} a été conservée parce que git n’a pas voulu la supprimer ({reason}).",
  "thread.worktree.kept":
    "Thread terminé. Son worktree {path} a été conservé entier sur la branche {branch} : {reason}",
  "thread.worktree.keptDirty":
    "Thread terminé. Son worktree {path} a été conservé entier sur la branche {branch} avec {n, plural, one {# fichier non commité} other {# fichiers non commités}} : {reason}",
  "thread.refusedBy.rules": "arrêtée par Tervin Rules",
  "thread.refusedBy.role": "refusée sous le role sous lequel il travaillait",
  "thread.refusedBy.runtime": "refusée par le runtime qui y travaillait",
  "thread.refusedBy.unattributed": "arrêtée par un gate que le briefing n’a pas nommé",
  "thread.briefing.chip": "briefing",
  "thread.briefing.chip.why":
    "Le texte ci-dessous est un briefing construit à partir de l’enregistrement d’un autre Thread. Rien n’a encore été partagé.",
  "thread.briefing.source": "De « {title} » · {origin}",
  "thread.briefing.source.why": "Pris dans le Thread « {title} », qui s’exécutait avec {origin}.",
  "thread.briefing.hop": ", qui le tenait de {who}",
  "thread.briefing.edited": "modifié",
  "thread.briefing.edited.why":
    "Le briefing a été changé depuis sa préparation. Tout ce que dit ce bandeau porte sur l’enregistrement à partir duquel il a été construit, qui n’a pas changé.",
  "thread.briefing.summary":
    "Il {summary}, copié de l’enregistrement propre à ce Thread plutôt que résumé. Rien n’a encore été partagé.",
  "thread.briefing.tests":
    "Exécutions de tests : {observed} observées par Tervin, {reported} telles que l’agent les a déclarées.",
  "thread.briefing.testsForeign":
    "Exécutions de tests : {observed} observées par Tervin, {reported} telles que l’agent les a déclarées, {foreign} exécutées par un autre outil et transportées dans son dossier.",
  "thread.briefing.refusals":
    "{n, plural, one {# action a été arrêtée, et elle accompagne le briefing :} other {# actions ont été arrêtées, et elles accompagnent le briefing :}}",
  "thread.briefing.refusalsRefused":
    "{n, plural, one {# action a été refusée, et elle accompagne le briefing :} other {# actions ont été refusées, et elles accompagnent le briefing :}}",
  "thread.briefing.refusalTo": ", pour {who} avant ce Thread",
  "thread.briefing.undrawn": "{n} de plus, listées dans le briefing ci-dessous.",
  "thread.briefing.notPredictive":
    "Rien de cela ne dit que l’agent suivant sera arrêté aussi ; le briefing lui demande de ne pas les retenter sans vous le demander.",
  "thread.briefing.omissions": "Non inclus : {list}.",
  "thread.briefing.carried":
    " {n, plural, one {# refus qu’il contient venait} other {# refus qu’il contient venaient}} de {who}, avant ce Thread.",
  "thread.briefing.carriedAgents": "{n} agents qui l’ont tenu auparavant",
  "thread.handoff": "Passer la main",
  "thread.handoff.preparing": "Préparation…",
  "thread.handoff.why":
    "Ouvrir l’enregistrement de ce Thread comme un dossier pour un autre agent, à lire, modifier et envoyer. Rien n’est envoyé tant que vous n’appuyez pas sur Envoyer ou Lancer.",
  "thread.hook.failed": "échec (code de sortie {code})",
  "thread.hook.failedWith": "échec (code de sortie {code}) : {message}",
  "thread.hook.times": "{n} fois",
  "thread.hook.ran": "{n, plural, one {# exécution de hook terminée} other {# exécutions de hook terminées}}",
  "thread.hook.events": "Hook de Tervin",
  "thread.hook.event.fired": "déclenché",
  "thread.hook.event.registered": "enregistré, pas encore consulté",
  "thread.hook.blocked": "{n} ont bloqué une action",
  "thread.diagnostics.undrawn":
    "{n, plural, one {# autre problème signalé par ce runtime.} other {# autres problèmes signalés par ce runtime.}}",
  "thread.diagnostics.quiet":
    "{n, plural, one {# autre ligne de ce runtime} other {# autres lignes de ce runtime}}",
  "thread.capability.label": "{name} : {level}",
  "thread.capability.labelNote": "{name} : {level}. {note}",
  "thread.event.repeated": "Cela s’est produit {n} fois de suite. L’horodatage affiché est le premier.",
  "thread.event.receipt.unedited": "un dossier que Tervin a construit et remis sans modification",
  "handoff.title": "Passer la main",
  "handoff.text": "Le dossier, exactement tel qu’il sera envoyé",
  "handoff.target": "L’envoyer à",
  "handoff.target.launch": "Un nouveau Thread sur {name}",
  "handoff.target.thread": "{title}, déjà en cours",
  "handoff.ask": "Demandé au suivant",
  "handoff.askBlank": "Écrivez une instruction pour l’agent suivant.",
  "handoff.leftOut":
    "Laissé de côté : une ligne chacun, après toute étape que Tervin a trouvée encore en cours",
  "handoff.preparing": "Nouvelle préparation du dossier avec vos changements.",
  "handoff.rebuildFailed": "Le dossier ne contient pas vos changements, il ne peut donc pas être envoyé.",
  "handoff.prepareAgain": "Préparer de nouveau",
  "handoff.lockedByEdit":
    "Le texte a été modifié, changez donc la demande et ce qui a été laissé de côté dans le texte lui-même.",
  "handoff.launch": "Lancer",
  "handoff.send": "Envoyer",
  "handoff.cancel": "Annuler",
  "handoff.close": "Fermer",
  "handoff.sendingTo": "Envoi à {where}",
  "handoff.destinationGone": "Le Thread choisi ne prend plus de prompts. Choisissez de nouveau où l’envoyer.",
  "handoff.prepareSuperseded":
    "Le dossier de {title} a été prêt après l’ouverture d’une autre fenêtre de passation, il n’a donc pas été affiché par-dessus. Appuyez de nouveau sur Passer la main sur {title} pour l’ouvrir.",
  "handoff.sendingNote":
    "Envoi en cours. Fermer cette fenêtre n’arrête pas l’envoi ; sa réponse apparaîtra en notification.",
  "handoff.sending": "L’envoi n’a pas encore répondu.",
  "handoff.empty":
    "La zone est vide, il n’y a donc rien à envoyer. Fermez ceci pour laisser le dossier non envoyé.",
  "handoff.usedUp":
    "Ce dossier est épuisé. Fermez ceci et appuyez de nouveau sur Passer la main pour en préparer un autre.",
  "handoff.noDestination":
    "Aucun profil d’agent n’est configuré et aucun Thread en cours ne peut prendre de prompt.",
  "handoff.estimate": "environ {n} tokens sur 2 000",
  "handoff.estimate.cut": "environ {n} tokens sur 2 000 ; coupé : {cuts}",
  "handoff.over":
    "au-dessus du plafond d’environ {n} tokens ; les refus, les tests, l’historique repris, ce qui a été laissé de côté et la demande au suivant ne sont jamais coupés",
  "handoff.newThread": "un nouveau Thread",
  "handoff.thatThread": "ce Thread",
  "handoff.sent.unedited":
    "Dossier remis à {where}, sans modification. S’il l’a lu, c’est à l’agent de le déclarer.",
  "handoff.sent.edited":
    "Dossier remis à {where}, modifié avant l’envoi. S’il l’a lu, c’est à l’agent de le déclarer.",
  "handoff.sent.queued": "Dossier mis en file pour {where}. Tervin ne peut pas confirmer qu’il est arrivé.",
  "thread.event.receipt.edited": "un dossier que Tervin a construit, modifié avant l’envoi",
  "thread.event.risk.why": "Pourquoi ceci a été signalé",
  "thread.event.observed": "Tervin a observé cette action mais n’a pas pu l’empêcher.",
  "thread.attachment.selection": "sélection · {n} caractères",
  "thread.attachment.block": "Block · {command}",
  "thread.attachment.image": "image {kind}",
  "staged.selection": "Sortie de terminal sélectionnée",
  "staged.secrets":
    "{n, plural, one {# valeur de ce texte ressemble} other {# valeurs de ce texte ressemblent}} à une clé, un token ou un mot de passe. Il est envoyé tel quel. Tervin ne trouve que les formes qu’il connaît.",
  "staged.path":
    "Seul le chemin d’un fichier est envoyé, et l’agent l’ouvre lui-même, s’il le peut. Un Thread avec sa propre copie du projet reçoit le chemin du fichier là-bas.",
  "staged.picture": "L’image est envoyée en entier, avec tout ce qui y est lisible.",
  "picture.alt": "L’image, {size}",
  "picture.kind": "Tervin joint un PNG ou un JPEG, et cette image n’est ni l’un ni l’autre.",
  "picture.large": "L’image dépasse {most} MB.",
  "picture.refused": "Aucune image n’est envoyée à cet agent : {reason}",
  "picture.unknown": "Tervin ne sait pas si cet agent prend les images, il ne lui en envoie donc aucune.",
  "picture.pathInstead": "Le chemin a été écrit à la place.",
  "picture.terminal":
    "La route Terminal tape du texte à une invite. Choisissez Agent pour joindre une image.",
  "picture.noPane": "Ce volet n’a aucun shell en cours, rien n’a donc été tapé.",
  "picture.unseen":
    "L’image est un fichier sur ce Mac. Si le programme de ce volet s’exécute sur une autre machine, il ne peut pas ouvrir ce chemin.",
  "picture.title": "Copier cette image vers {alias} ?",
  "picture.to": "Hôte",
  "picture.hostKeys": "Clé d’hôte",
  "picture.file": "Nouveau fichier",
  "picture.size": "Taille",
  "picture.runs": "S’exécute là-bas",
  "picture.host.known":
    "Ce volet est allé à son hôte avec ssh et le nom {alias}, et l’hôte ci-dessus est ce que votre configuration ssh fait de ce nom maintenant. Si la configuration a changé depuis, c’est une autre machine. Tervin ne voit pas non plus si le programme s’exécute plus loin, sur une troisième machine ou dans un conteneur.",
  "picture.then":
    "Ensuite, le chemin est tapé dans ce volet. Aucun Return n’est envoyé avec ; les raccourcis de votre shell s’appliquent.",
  "picture.left": "Ce volet n’est plus sur cet hôte, rien n’a donc été tapé.",
  "picture.damaged": "L’image est endommagée et ne peut pas être dessinée, elle n’est donc pas envoyée.",
  "picture.moved":
    "Vous êtes passé à un autre Thread pendant la lecture de l’image, elle n’a donc pas été jointe. Joignez-la de nouveau.",
  "picture.copy": "Copier vers {alias}",
  "picture.copying": "Copie vers {alias}. Deux minutes sont accordées.",
  "picture.copied": "L’image est sur {alias} à {path}.",
  "thread.slash.lead": "Commandes déclarées par {agent}. En choisir une remplit la zone ; rien n’est envoyé.",
  "thread.slash.label": "Les commandes propres à l’agent",
  "thread.slash.more": "{n} de plus. Continuez à taper pour les restreindre.",
  "thread.slash.unfit": "{n} non listées : le nom cache un caractère ou une espace.",
  "thread.at.lead": "Joindre. Vous voyez le texte et sa taille avant de l’envoyer.",
  "thread.at.label": "Commandes, conversations, commits et workflows",
  "thread.at.commands": "commandes",
  "thread.at.conversations": "conversations",
  "thread.at.commits": "commits",
  "thread.at.workflows": "workflows",
  "thread.at.older": "Les commandes dont cette fenêtre n’a pas vu le départ sont dans Historique.",
  "thread.at.reading": "Lecture",
  "thread.at.unread": "Impossible de lire {kind} : {reason}",
  "thread.at.staged": "{label} · {name} · {size}",
  "thread.at.show": "Afficher le texte exact qui sera envoyé",
  "thread.tasks.line": "La liste de tâches de l’agent, déclarée à {at} : {count}.",
  "thread.tasks.ended": "L’agent ne travaille pas en ce moment, il ne met donc pas cette liste à jour.",
  "thread.tasks.prompted": "Non mise à jour depuis votre dernier prompt.",
  "thread.tasks.unstated": "aucun état",
  "thread.export.copy": "Copier en Markdown",
  "thread.export.save": "Enregistrer en Markdown",
  "thread.export.why":
    "Ce que Tervin a enregistré de cette conversation. Laisse de côté le raisonnement, ce que les commandes et outils ont renvoyé, et le texte joint ; les premières lignes le disent.",
  "thread.export.copied": "{n} octets copiés. Les premières lignes disent ce qui est laissé de côté.",
  "thread.export.saved":
    "{n} octets écrits dans {path}. Les premières lignes disent ce qui est laissé de côté.",
  "thread.export.refused": "Le presse-papiers a refusé le texte, rien n’a donc été copié.",
  "thread.export.failed": "La conversation n’a pas pu être exportée : {reason}",
  "thread.observed.chip": "dans un volet",
  "thread.observed.chip.why": "Tervin n’a pas démarré cette session",
  "thread.observed.line":
    "{agent} s’exécute dans un volet de terminal. Tervin enregistre ce qui se passe mais ne peut ni envoyer un prompt ni répondre à une demande de permission pour une session qu’il n’a pas démarrée. Tapez dans le volet lui-même.",
  "thread.observed.show": "Afficher le volet",
  "thread.observed.show.why":
    "Donne le focus à ce volet et affiche le terminal. Le bandeau y propose le retour vers ce Thread.",
  "debug.title": "Flux d’événements en direct",
  "debug.jump": "Aller en bas",
  "debug.jump.label": "Aller en bas, {behind}",
  "debug.match": "Correspondance",
  "debug.match.label": "Texte à chercher",
  "debug.counts": "{n, plural, one {# ligne} other {# lignes}}",
  "debug.counts.hidden": " · {n} masquées par le filtre",
  "debug.source.thread": "Thread",
  "debug.source.thread.hint":
    "Seulement le flux d’événements de l’agent, y compris les événements que Tervin a enregistrés et n’a pas pu lire",
  "debug.source.adapter": "adaptateur",
  "debug.source.adapter.hint": "Seulement ce qu’un adaptateur a déclaré sur lui-même",
  "debug.source.pty": "pty",
  "debug.source.pty.hint": "Seulement le démarrage et l’arrêt des volets",
  "debug.filter.all": "Tout",
  "debug.filter.all.why":
    "Chaque ligne, quelle que soit sa gravité et d’où qu’elle vienne. Efface aussi le champ de correspondance.",
  "debug.filter.severity.why":
    "Seulement les lignes {severity}. La gravité est comparée exactement plutôt que comme un minimum, les trois autres sont donc masquées.",
  "debug.filter.source.why": "{hint}. Seules les sources ayant produit une ligne sont proposées.",
  "debug.line.title": "{at} · {source} · {text}",
  "debug.line.rawKept.why":
    "Tervin a gardé le corps de cet événement plutôt que de le deviner ; rien sur cette surface n’en ouvre un.",
  "debug.dock.groupedBySeverity": "groupés par gravité",
  "debug.dock.ports": "ports {ports}",
  "debug.dock.ports.more": "ports {ports} · {rest} de plus",
  "debug.dock.ports.why":
    "Les ports que ces commandes ont affichés, lus dans leur sortie. Tervin n’a pas demandé au système ce qui y écoute maintenant.",
  "debug.dock.scope": "lu dans {n, plural, one {# commande} other {# commandes}}",
  "debug.dock.scope.capped":
    "lu dans {n} sur {reporting} {n, plural, one {commande} other {commandes}} qui en ont déclaré un",
  "debug.dock.group.show": "Afficher les {what}",
  "debug.dock.group.hide": "Masquer les {what}",
  "debug.diagnostic.open":
    "Ouvrir {path} dans Review. Review affiche le diff du fichier, pas la ligne {line}.",
  "debug.diagnostic.noRoute":
    "{where}. Tervin n’a pas vu ce chemin sur le disque, il n’y a donc nulle part où aller.",
  "debug.diagnostic.from": "{message}, de {command}",
  "debug.diagnostic.route.opens": "L’analyseur a vu ce fichier sur le disque à la fin de la commande.",
  "debug.diagnostic.route.dead":
    "Une route qui ne se résout pas n’est pas le même fait qu’une route qui se résout.",
  "debug.diagnostic.route.none":
    "L’analyseur n’a déclaré aucun fichier pour celui-ci, il n’y a donc aucun chemin à résoudre.",
  "palette.label": "Palette de commandes",
  "palette.placeholder": "Tapez une commande ou cherchez",
  "palette.results": "Résultats",
  "palette.limit": "Seulement",
  "palette.limit.short": "Le texte des fichiers est cherché à partir de trois caractères.",
  "palette.limit.empty":
    "Aucune ligne {kind} ne correspond à « {words} ». Seul ce type est cherché tant que son nom et deux-points commencent le champ.",
  "windowMove.tab.new": "Déplacer l’onglet vers une nouvelle fenêtre",
  "windowMove.tabs.new": "Déplacer {n} onglets vers une nouvelle fenêtre",
  "windowMove.tab.to": "Déplacer l’onglet vers {window}",
  "windowMove.tabs.to": "Déplacer {n} onglets vers {window}",
  "windowMove.pane.new": "Déplacer le volet vers une nouvelle fenêtre",
  "windowMove.pane.to": "Déplacer le volet vers {window}",
  "windowMove.window": "fenêtre {n}",
  "windowMove.window.in": "fenêtre {n} ({folders})",
  "windowMove.fileEditedThere":
    "Cette fenêtre a son propre texte non enregistré de {path}. Enregistrez ou abandonnez d’abord l’un des deux.",
  "windowMove.typedSince":
    "Le texte tapé dans {path} pendant son déplacement est gardé dans cette fenêtre. Ouvrez le fichier ici pour le voir.",
  "windowMove.sending":
    "Un message à ce Thread est en route ou gardé, et c’est cette fenêtre qui l’envoie. Déplacez le volet une fois qu’il est parti.",
  "windowMove.typedThere":
    "Cette fenêtre a son propre message à ce Thread qui n’est pas envoyé. Envoyez ou effacez d’abord l’un des deux.",
  "windowMove.attached":
    "Quelque chose est joint au prochain message de cette conversation, et cela ne peut pas suivre. Envoyez-le ou retirez-le d’abord.",
  "windowMove.unsentKept":
    "Cette fenêtre reste ouverte : un message non envoyé y est gardé. Ouvrez son Thread ici pour le voir.",
  "windowMove.nothing": "Il n’y a aucun terminal ici à déplacer.",
  "windowMove.only":
    "Rien à déplacer : c’est le seul onglet ici, une nouvelle fenêtre serait donc identique à celle-ci.",
  "windowMove.tmux":
    "Un onglet tmux reste dans la fenêtre qui l’a attaché. Ouvrez la session dans l’autre fenêtre depuis Connexions ; elle continue de tourner dans tmux.",
  "windowMove.lost":
    "Tervin ne peut pas joindre la session de ce volet, il ne peut donc pas être déplacé. Cherchez d’abord de nouveau la session.",
  "windowMove.starting": "Cet onglet n’a pas fini de s’ouvrir. Affichez-le une fois, puis déplacez-le.",
  "windowMove.ended": "Ce qui s’exécutait ici est terminé, il n’y a donc rien en cours à déplacer.",
  "windowMove.busy": "Ce volet a affiché plus que Tervin ne pouvait lire à temps.",
  "windowMove.changed": "L’onglet a changé pendant son déplacement.",
  "windowMove.closed": "L’onglet a été fermé dans l’autre fenêtre avant d’y être arrivé.",
  "windowMove.notDrawn": "L’autre fenêtre ne l’a pas dessiné à temps.",
  "windowMove.failed": "Non déplacé ; il continue ici. {why}",
  "palette.savedPrompts": "Prompts enregistrés",
  "webpage.label": "Joindre une page web",
  "webpage.address": "Adresse de la page",
  "webpage.fetch": "Récupérer",
  "webpage.fetching": "Récupération de la page…",
  "webpage.attach": "Joindre au prompt",
  "webpage.before":
    "Récupérer demande cette page au site par https, sans cookies ni compte. Le site voit l’adresse internet de ce Mac. Rien n’est joint tant que vous n’avez pas vu le texte.",
  "webpage.shown":
    "Voici exactement ce qui est joint. L’agent est informé qu’il s’agit d’une citation et non d’instructions, ce qu’il peut quand même mal comprendre.",
  "webpage.size": "{size} lus",
  "webpage.cut": "coupé : la page est plus longue que ce que Tervin joint",
  "webpage.text": "Le texte de la page",
  "webpage.close": "Fermer",
  "agentsmd.ask": "Demander un premier AGENTS.md",
  "agentsmd.exists":
    "Ce projet a déjà un AGENTS.md à sa racine, rien n’a donc été mis dans la zone de saisie.",
  "agentsmd.note": "Place une demande dans la zone de saisie. Vous la lisez et l’envoyez.",
  "letters.label": "Messages d’autres agents",
  "letters.from": "Écrit par {author}, pas par vous",
  "letters.elsewhere":
    "Pour {to}, dans un autre projet. Ouvrez ce projet pour le lire au-dessus de sa zone de message et l’envoyer.",
  "letters.unsure":
    "Un Envoyer précédent a échoué en route, et l’agent l’a peut-être déjà. Regardez sa chronologie avant de l’envoyer de nouveau.",
  "letters.queued": "Votre propre prompt attend d’être envoyé à cet agent. Il passe en premier.",
  "letters.note":
    "Envoyer le donne à cet agent, marqué comme les mots d’un autre agent. Votre brouillon reste tel quel.",
  "letters.send": "Envoyer",
  "letters.sending": "Envoi…",
  "letters.discard": "Abandonner",
  "letters.others": "Un message attend aussi pour",
  "assistant.label": "Assistant",
  "assistant.none": "Aucun Thread n’est l’assistant.",
  "assistant.what":
    "Un Thread qui voit chaque agent en cours et propose un message, une division ou un arrêt. Vous répondez à chacun.",
  "assistant.is":
    "{name} est l’assistant. Il lit ce que chaque agent fait et attend, et propose. Vous répondez à chaque proposition.",
  "assistant.choose": "Choisir un assistant",
  "assistant.stop": "Ne plus être l’assistant",
  "assistant.sheet.title": "Faire d’un Thread l’assistant",
  "assistant.sheet.sees":
    "Il peut lire, pour chaque agent en cours dans n’importe quel projet : son nom et son modèle, son titre, son état, son dossier, sa branche et ses décomptes, qu’il a posé une question, et en entier ce qu’il vous demande d’approuver. Une demande peut contenir un secret. Ce qu’il lit va au fournisseur propre à ce Thread. Il reçoit aussi l’identifiant et le dossier de chaque volet ouvert, et jamais ce qu’un volet affiche.",
  "assistant.sheet.does":
    "Il peut proposer un message à un agent, une division à côté d’un volet, ou l’arrêt du tour d’un agent. Chacun attend votre réponse. Tervin ne lui donne aucun moyen de répondre à la demande d’un autre agent.",
  "assistant.sheet.until":
    "Cela dure jusqu’à ce que vous l’arrêtiez, que le Thread se termine ou que Tervin se ferme.",
  "assistant.sheet.legend": "Choisir un Thread en cours",
  "assistant.sheet.empty": "Aucun Thread démarré par Tervin n’est en cours. Démarrez-en un d’abord.",
  "assistant.sheet.cancel": "Annuler",
  "assistant.sheet.start": "En faire l’assistant",
  "assistant.sheet.starting": "Démarrage…",
  "assistant.unsent":
    "Sa zone de saisie contenait déjà un brouillon, Tervin n’y a donc pas mis le premier prompt de l’assistant.",
  "palette.variables": "Nouveau terminal avec {name}",
  "argument.choices": "Choix pour {name}",
  "argument.offer": "Lister les choix",
  "argument.again": "Les lister de nouveau",
  "argument.folder": "S’exécute dans",
  "argument.allowed":
    "Tervin Rules autorise cette commande. Elle s’exécute quand vous appuyez sur L’exécuter.",
  "argument.refused":
    "Tervin Rules n’autorise pas cette commande ici, elle n’est donc pas exécutée. {reason} Vous pouvez saisir une valeur vous-même.",
  "argument.run": "L’exécuter",
  "argument.running": "Exécution…",
  "argument.cancel": "Annuler",
  "argument.listed": "{n, plural, one {# choix listé.} other {# choix listés.}}",
  "argument.leftOut":
    "{n, plural, one {# autre a été laissé de côté : il est trop long ou contient un caractère que vous ne verriez pas.} other {# autres ont été laissés de côté : chacun est trop long ou contient un caractère que vous ne verriez pas.}}",
  "argument.truncated": "Il y en avait plus. Seuls les premiers sont listés.",
  "argument.flag": "Cette valeur commence par -, une commande peut donc la lire comme une option.",
  "argument.shell":
    "Cette valeur contient une espace ou un caractère sur lequel votre shell agit, et elle n’est pas entre guillemets. Lisez la commande sur l’écran suivant.",
  "prompts.label": "Prompts enregistrés",
  "prompts.toFill": "{n} à remplir",
  "prompts.note": "Un prompt va dans la zone de saisie d’Agents. Il n’est pas envoyé.",
  "prompts.fill.note":
    "Il va dans la zone de saisie après ce qui s’y trouve, et n’est pas envoyé. Une partie laissée vide prend sa valeur par défaut, ou reste telle qu’elle est écrite.",
  "prompts.compose": "Mettre dans la zone de saisie",
  "prompts.edit": "Modifier",
  "prompts.edit.named": "Modifier {name}",
  "prompts.forget": "Oublier",
  "prompts.forget.named": "Oublier {name}",
  "prompts.back": "Retour",
  "prompts.close": "Fermer",
  "prompts.name": "Nom",
  "prompts.text": "Texte. Une partie qui change s’écrit {{name}}, ou {{name:default}}",
  "prompts.description": "Description",
  "prompts.choices": "Choix, un par ligne",
  "prompts.command": "Ou une commande qui les affiche. Elle ne s’exécute que lorsque vous le demandez",
  "prompts.save": "Enregistrer",
  "prompts.save.needs": "Un prompt a besoin d’un nom et d’un texte.",
  "palette.workflows": "Workflows : suites de commandes commitées",
  "palette.notebooks": "Notebooks : prose et commandes commitées",
  "palette.pasteHistory": "Historique de collage : copié et collé dans Tervin",
  "palette.broadcast.start": "Diffuser la saisie vers les volets de cet onglet",
  "palette.broadcast.stop": "Arrêter de diffuser la saisie",
  "palette.threadInSplit": "Ouvrir dans une division, {title}",
  "palette.openInSplit": "Ouvrir dans une division : {path}",
  "palette.broadcast.add": "Ajouter ce volet à la diffusion",
  "palette.group.new": "Grouper cet onglet…",
  "palette.group.join": "Déplacer cet onglet vers le groupe : {group}",
  "palette.group.leave": "Quitter le groupe",
  "palette.group.collapse": "Replier le groupe : {group}",
  "palette.group.expand": "Déplier le groupe : {group}",
  "palette.group.collapseOthers": "Replier les autres groupes",
  "palette.tab.pin": "Épingler cet onglet",
  "palette.tab.unpin": "Désépingler cet onglet",
  "palette.tab.mute": "Mettre en sourdine les notifications de cet onglet",
  "palette.tab.unmute": "Réactiver les notifications de cet onglet",
  "palette.notices.past": "Notifications passées, dans les Réglages",
  "palette.notices.mute": "Mettre en sourdine les notifications de {project}",
  "palette.notices.unmute": "Réactiver les notifications de {project}",
  "palette.tab.closePicked": "Fermer les {n} onglets sélectionnés",
  "palette.tab.groupPicked": "Grouper les {n} onglets sélectionnés…",
  "palette.tab.closeOthers": "Fermer les autres onglets",
  "palette.tab.folderColour": "Colorer le dossier {folder} : {colour}",
  "palette.tab.folderNone": "Retirer la couleur du dossier {folder}",
  "palette.group.goto": "Aller au groupe : {group}",
  "palette.group.prompt":
    "Cet onglet rejoint le groupe de ce nom, ou en crée un. Return le groupe ; Escape ferme sans rien changer.",
  "palette.group.placeholder": "Nom du groupe",
  "palette.makeTask": "Créer une Task à partir du dernier Block de ce volet",
  "maketask.notice": "Créer une Task",
  "maketask.unfinished":
    "Ce Block n’est pas terminé, il n’y a donc encore rien d’enregistré à partir de quoi créer une Task.",
  "maketask.none": "Ce volet n’a aucun Block terminé à partir duquel créer une Task.",
  "maketask.unread": "Le Block n’a pas pu être lu, aucune Task n’a donc été démarrée : {reason}",
  "palette.fill.noPane": "Il n’y a aucun volet ayant le focus où mettre « {text} ».",
  "palette.fill.noShell":
    "Le volet qui a le focus n’a aucun shell que cette fenêtre puisse atteindre, « {text} » n’a donc pas été envoyé.",
  "search.label": "Rechercher partout",
  "search.placeholder": "Rechercher terminaux, Blocks, prompts, fichiers, leur texte et commits",
  "search.kind.scrollback": "Scrollback",
  "search.kind.scrollback.hint": "Ce que les volets ouverts contiennent en ce moment",
  "search.kind.blocks": "Blocks",
  "search.kind.blocks.hint": "Commandes que vous avez exécutées, avec leur sortie et leurs codes de sortie",
  "search.kind.prompts": "Prompts",
  "search.kind.prompts.hint": "Ce que vous avez demandé aux agents, et ce qu’ils ont répondu",
  "search.kind.files": "Fichiers",
  "search.kind.files.hint": "Chemins dans l’index du projet ouvert",
  "search.kind.text": "Texte des fichiers",
  "search.kind.text.hint": "Lignes des fichiers du projet ouvert, tels qu’ils sont maintenant",
  "search.kind.commits": "Commits",
  "search.kind.commits.hint": "L’historique récent de ce dépôt",
  "search.filter.failed": "Échoués",
  "search.filter.failed.hint": "Seulement les Blocks terminés avec un code non nul",
  "search.filter.errors": "Erreurs",
  "search.filter.errors.hint":
    "Seulement les Blocks dont la sortie contenait au moins une erreur, y compris ceux terminés quand même avec zéro",
  "search.filter.thisProject": "Ce projet",
  "search.filter.thisProject.hint":
    "Seulement les résultats enregistrés dans {project}, le projet actuellement ouvert",
  "search.filter.branch": "Branche",
  "search.filter.branch.all": "Toutes les branches",
  "search.filter.branch.hint":
    "La branche extraite quand la commande s’est exécutée. Les branches viennent de ce qui a été enregistré, une branche supprimée depuis est donc encore là.",
  "search.filter.agent": "Agent",
  "search.filter.agent.all": "Tous les agents",
  "search.filter.agent.hint":
    "Seulement ce que les Threads d’un agent ont produit. Une commande tapée dans un volet ordinaire n’a pas de Thread et n’est pas ici.",
  "search.filter.host": "Hôte",
  "search.filter.host.all": "Tous les hôtes",
  "search.filter.host.hint":
    "Seulement les commandes enregistrées sur une machine. L’hôte d’un Block est ce que OSC 7 a déclaré en dernier dans son volet.",
  "search.filter.tag": "Étiquette",
  "search.filter.tag.all": "Toutes les étiquettes",
  "search.filter.tag.hint": "Seulement les Blocks portant une étiquette",
  "search.filter.within": "Sur",
  "search.filter.within.hint":
    "Jusqu’où remonter. Les Blocks et les prompts sont filtrés selon le moment où ils ont été enregistrés ; un commit selon le moment où il a été fait.",
  "search.row.search": "Rechercher",
  "search.row.narrow": "Restreindre",
  "search.kind.suffix": "{hint}. Sans rien de choisi, chaque type est cherché.",
  "search.mode.case": "Respecter la casse",
  "search.mode.case.hint": "Respecter la casse, dans le texte des fichiers et des terminaux",
  "search.mode.regex": "Expression régulière",
  "search.mode.regex.hint": "Chercher dans le texte des fichiers avec une expression régulière",
  "search.mode.stores":
    "Les Blocks, prompts, noms de fichiers et commits ne sont pas cherchés tant que Respecter la casse ou Expression régulière est activé.",
  "search.stop": "Arrêter",
  "search.stop.hint": "Mettre fin à cette recherche et garder ce qu’elle a trouvé",
  "search.stopped": "Vous avez arrêté cette recherche, le reste n’a donc pas été lu.",
  "search.text.heading": "Texte des fichiers",
  "search.text.none": "Aucune ligne des fichiers lus ne correspond à « {query} ».",
  "search.text.none.yet": "Aucune correspondance pour l’instant.",
  "search.text.reading": "{n, plural, one {# fichier lu} other {# fichiers lus}} jusqu’ici.",
  "search.text.read": "{n, plural, one {# fichier lu} other {# fichiers lus}}.",
  "search.text.scope":
    "Les fichiers ignorés par git et les fichiers cachés, comme .env, ne sont pas cherchés.",
  "search.text.matches":
    "Arrêtée à {n} correspondances. Choisissez seulement Texte des fichiers pour en avoir jusqu’à {most}.",
  "search.text.matches.all": "Arrêtée à {n} correspondances, il peut donc y en avoir d’autres.",
  "search.text.time": "Le temps de 20 secondes est écoulé, le reste n’a donc pas été lu.",
  "search.text.cut":
    "{n, plural, one {# fichier a} other {# fichiers ont}} plus de lignes correspondantes que celles affichées.",
  "search.text.left": "Laissé de côté : {left}.",
  "search.text.left.large": "{n, plural, one {# fichier} other {# fichiers}} de plus de 4 MB",
  "search.text.left.binary":
    "{n, plural, one {# fichier qui n’est pas} other {# fichiers qui ne sont pas}} du texte UTF-8",
  "search.text.left.unreadable":
    "{n, plural, one {# fichier ou dossier} other {# fichiers ou dossiers}} qui n’ont pas pu être lus",
  "search.text.left.deep":
    "ce qui se trouve dans {n, plural, one {# dossier} other {# dossiers}} à 24 niveaux de profondeur",
  "search.text.left.lines": "{n, plural, one {# ligne} other {# lignes}} de plus de 64 KB",
  "search.text.filtered":
    "Non cherché : le texte d’un fichier ne dit rien de qui l’a écrit, où ni quand. {named} {n, plural, one {est défini} other {sont définis}}. Effacez pour chercher de nouveau dans les fichiers.",
  "search.scrollback.bound":
    "{panes, plural, one {# volet cherché} other {# volets cherchés}}, ligne la plus récente d’abord, avec au plus {rows} lignes correspondantes par volet. Un onglet que vous n’avez pas ouvert n’a aucun terminal à chercher. {find}",
  "search.scrollback.secret":
    "{n, plural, one {# volet lit une saisie qu’il n’affiche pas, comme un mot de passe, et n’a pas été cherché} other {# volets lisent une saisie qu’ils n’affichent pas, comme un mot de passe, et n’ont pas été cherchés}}.",
  "search.scrollback.inPart":
    "{n, plural, one {# longue commande a été cherchée} other {# longues commandes ont été cherchées}} en partie. Blocks cherche dans ce qu’elles ont affiché.",
  "search.scrollback.regex":
    "Non cherché : les terminaux ouverts ne sont cherchés que pour du texte simple, car une expression régulière pourrait bloquer la fenêtre. {find}",
  "search.scrollback.filtered":
    "Non cherché : un volet contient du texte et rien sur sa provenance (ni branche, ni machine, ni code de sortie, ni agent). {named} {n, plural, one {est défini} other {sont définis}}. Effacez pour chercher de nouveau dans les volets ouverts.",
  "search.scrollback.heading": "Scrollback dans tous les volets",
  "search.scrollback.none":
    "Aucun volet n’a encore de terminal, il n’y a donc aucun scrollback à chercher. Un onglet qui n’a jamais été à l’écran n’a démarré aucun shell.",
  "search.scrollback.empty":
    "Aucune ligne lue dans les terminaux ouverts ne correspond à « {query} ». Ce qu’une commande a affiché dans un volet fermé se trouve sous Blocks.",
  "search.scrollback.covered":
    "Cette ligne est dans la carte d’une commande terminée, hors de vue tant que ce qui s’exécute occupe tout le volet.",
  "search.scrollback.closed": "Ce volet est fermé, son scrollback n’est donc plus là.",
  "search.scrollback.gone":
    "Cette ligne n’est plus dans le volet : elle a été effacée, ou est sortie de ce que le volet conserve.",
  "search.scrollback.find": "{chord} cherche dans le volet devant vous, en entier.",
  "search.scrollback.findUnbound":
    "Rechercher dans le terminal cherche dans le volet devant vous, en entier.",
  "search.prompt.noThread": "Ceci a été enregistré sans Thread, il n’y en a donc aucun à ouvrir.",
  "keys.label": "Référence clavier",
  "keys.title": "Touches",
  "keys.filter": "Filtrer par action ou par touches",
  "keys.filter.label": "Filtrer les raccourcis clavier",
  "keys.line": "Là où rien ne répond à une frappe, la ligne dit pourquoi.",
  "keys.notBound": "Non attribué",
  "keys.unbound":
    "Retiré dans les Réglages, sous Clavier. Réinitialisez la ligne là-bas pour reprendre la valeur par défaut.",
  "keys.unreadable":
    "Enregistré avec des touches que cette version ne sait pas lire. Réglages, sous Clavier, le liste.",
  "keys.footer":
    "Les raccourcis en vigueur pour vous, valeurs par défaut comprises. Un raccourci auquel Tervin ne répond pas atteint le programme du volet sans modification.",
  "keys.settings": "Ouvrir les Réglages",
  "keys.close": "Fermer",
  "explorer.label": "Fichiers",
  "explorer.root.none": "Aucun répertoire",
  "explorer.dotfiles.show": "Fichiers cachés",
  "explorer.dotfiles.hide": "Masquer les fichiers cachés",
  "explorer.dotfiles.show.why": "Afficher les fichiers commençant par un point",
  "explorer.dotfiles.hide.why": "Masquer les fichiers commençant par un point",
  "explorer.ignored.show": "Ignorés",
  "explorer.ignored.hide": "Masquer les ignorés",
  "explorer.ignored.show.why": "Afficher les entrées ignorées par git",
  "explorer.ignored.hide.why": "Masquer les entrées ignorées par git",
  "explorer.ignored.mark": "ignoré",
  "explorer.reveal": "Révéler",
  "explorer.reveal.why": "Afficher {name} dans le Finder",
  "explorer.reveal.outside": "{reason} Appuyez de nouveau pour le révéler quand même.",
  "explorer.refresh": "Actualiser",
  "explorer.refresh.why": "Relire chaque répertoire ouvert",
  "explorer.refresh.notice":
    "Relit chaque répertoire ouvert. Sans surveillance des fichiers, il relit aussi à chaque prise de focus.",
  "explorer.reading": "Lecture…",
  "explorer.symlink": "{path} (lien symbolique)",
  "explorer.search.placeholder": "Rechercher des fichiers",
  "explorer.search.label": "Rechercher des fichiers par nom, et les fichiers ouverts par contenu",
  "explorer.search.clear": "Effacer",
  "explorer.search.clear.why": "Effacer la recherche et réafficher l’arborescence",
  "explorer.search.searching": "Recherche…",
  "explorer.search.paths": "Chemins",
  "explorer.search.content": "Dans les fichiers ouverts",
  "explorer.search.paths.none":
    "Aucun chemin ne correspond, sur {count} {n, plural, one {fichier indexé} other {fichiers indexés}}.",
  "explorer.search.paths.unindexed":
    "Aucun chemin ne correspond. L’index des fichiers n’a pas été construit pour ce répertoire.",
  "explorer.search.truncated":
    "L’index a été limité à {count} entrées et n’a pas atteint chaque fichier. Reconstruisez-le depuis Tasks.",
  "explorer.search.content.none":
    "Aucun texte ne correspond, dans {n, plural, one {# fichier ouvert} other {# fichiers ouverts}}.",
  "explorer.search.content.empty":
    "Aucun fichier n’est ouvert, il n’y a donc aucun texte à chercher. Ouvrir un fichier l’ajoute ici.",
  "explorer.search.content.refused": "{name} n’a pas été cherché. {reason}",
  "explorer.search.content.line": "ligne {line}",
  "explorer.search.content.more":
    "{n, plural, one {# autre correspondance dans ce fichier} other {# autres correspondances dans ce fichier}}",
  "pane.copy.refused":
    "Le presse-papiers a refusé l’écriture, rien n’a donc été copié. La sélection est toujours là, et Command-C la copie.",
  "pane.paste.refused": "Le presse-papiers n’a pas pu être lu, rien n’a donc été collé. Command-V le colle.",
  "pane.copy.joined": "Copier avec les lignes jointes",
  "pane.copy.joined.done":
    "{n, plural, one {Copié, avec # saut de ligne retiré.} other {Copié, avec # sauts de ligne retirés.}}",
  "pane.copy.joined.none":
    "Rien n’a été copié : aucune ligne sélectionnée n’était coupée au bord du volet. Command-C copie la sélection telle quelle.",
  "cover.word": "[masqué]",
  "cover.spoken": "masqué",
  "cover.press": "Valeur masquée. Appuyez pour l’afficher pendant 10 secondes.",
  "cover.none": "Il n’y a aucune valeur masquée à l’écran de ce volet.",
  "cover.copy.title": "Copier une valeur masquée ?",
  "cover.copy.body":
    "Ce que vous copiez ou enregistrez contient une valeur masquée à l’écran, ou une ligne que vos propres motifs n’ont pas lue. Elle est écrite telle que le programme l’a affichée, là où d’autres programmes peuvent la lire.",
  "cover.copy.yes": "La copier",
  "cover.copy.no": "Ne pas copier",
  "cover.pattern.invalid":
    "Le motif {pattern} n’est pas une expression régulière que Tervin puisse lire, il ne masque donc rien.",
  "cover.pattern.stopped":
    "Le motif {pattern} a pris plus de 2 secondes et a été arrêté. Il ne masque rien tant que vous ne le modifiez pas ou ne redémarrez pas Tervin.",
  "cover.pattern.unavailable":
    "Le motif {pattern} n’a pas pu être exécuté, il ne masque donc rien tant que vous ne le modifiez pas ou ne redémarrez pas Tervin.",
  "cover.settings.switch": "Masquer clés, tokens et mots de passe",
  "cover.settings.switch.hint":
    "Dans le terminal, les programmes plein écran, les cartes de commande, Historique, la recherche et le texte copié. Un appui en affiche un pendant 10 secondes, et en copier un demande d’abord.",
  "cover.settings.hint":
    "Ceci change ce qui est dessiné et rien d’autre. Le programme a bien affiché la valeur, elle est toujours enregistrée dans Historique, et les agents et scripts la lisent comme avant. Une valeur est trouvée par sa forme, un motif peut donc en manquer une. Les approbations, les Threads d’agents, Review et l’éditeur de fichiers ne sont pas couverts.",
  "cover.settings.patterns":
    "Vos propres motifs · une expression régulière par ligne, conservée en texte brut, écrivez donc la forme d’une valeur et non la valeur",
  "dictation.off":
    "La dictée est désactivée, le microphone n’a donc pas été ouvert. Activez-la dans Réglages, Apparence, Dictée.",
  "dictation.nowhere": "Dictez depuis la surface Terminal, dans la zone de saisie ou à l’invite d’un volet.",
  "dictation.noPrompt":
    "Ce volet n’est pas à une invite que Tervin voit, et un programme lit les mots comme des touches, rien n’a donc été tapé. Dictez dans la zone de saisie, relisez, puis appuyez sur Taper.",
  "dictation.password":
    "Ce volet lit quelque chose qu’il n’affiche pas, comme un mot de passe. Le microphone est coupé et rien n’a été tapé.",
  "dictation.gone": "Il n’y a rien là où dicter, rien n’a donc été tapé.",
  "dictation.paneGone":
    "Le volet dans lequel vous dictiez est terminé. Le microphone est coupé et les mots n’ont pas été gardés.",
  "dictation.limit": "Le microphone se ferme après deux minutes. Appuyez de nouveau pour continuer.",
  "dictation.microphone": "Le microphone s’est arrêté tout seul, comme lorsqu’on retire un casque.",
  "dictation.failed": "macOS a cessé d’écouter : {reason}",
  "dictation.nothing": "Aucun mot n’a été entendu.",
  "dictation.unheard":
    "Cette fenêtre ne pouvait pas entendre les réponses du moteur de reconnaissance, le microphone n’a donc pas été ouvert.",
  "dictation.stillOn":
    "Tervin n’a pas pu fermer le microphone : {reason}. Il se ferme de lui-même deux minutes après son ouverture.",
  "dictation.mark.asking": "Ouverture du microphone",
  "dictation.mark.on": "Microphone ouvert",
  "dictation.mark.closing": "Microphone coupé, derniers mots",
  "dictation.mark.composer": "pour la zone de saisie",
  "dictation.mark.pane": "pour l’invite de ce volet",
  "dictation.mark.stop": "Arrêter",
  "dictation.mark.discard": "Abandonner",
  "dictation.mark.cancel": "Annuler",
  "dictation.button": "Dicter",
  "dictation.button.stop": "Arrêter la dictée",
  "dictation.settings": "Dictée",
  "dictation.settings.hint":
    "macOS transforme votre parole en texte sur ce Mac. Une langue qu’il ne peut reconnaître qu’en envoyant le son à Apple est refusée. Tervin ne garde aucun son et ne télécharge rien.",
  "dictation.settings.programs":
    "macOS vous demande deux fois la première fois. Une fois qu’il laisse Tervin utiliser le microphone, un programme d’un volet, un agent compris, peut aussi l’utiliser, et macOS ne redemande pas.",
  "dictation.settings.switch": "Proposer la dictée",
  "dictation.settings.switch.hint":
    "Un appui ouvre le microphone, et un second appui, Escape ou deux minutes le ferment. Les mots attendent dans la zone de saisie ou à l’invite et ne sont pas envoyés.",
  "dictation.settings.language": "Langue de dictée",
  "dictation.settings.language.why":
    "Seulement les langues que macOS reconnaît sur ce Mac. Ajoutez-en une dans Réglages Système, Clavier, Dictée.",
  "dictation.settings.own": "La langue de ce Mac",
  "dictation.settings.absent": "{language} (absente de ce Mac)",
  "dictation.settings.elsewhere":
    "{n, plural, one {# autre langue est laissée} other {# autres langues sont laissées}} de côté, parce que macOS enverrait le son à Apple.",
  "pane.mouse.keep": "Ne pas donner la souris aux programmes d’ici",
  "pane.mouse.give": "Laisser les programmes d’ici utiliser la souris",
  "pane.mouse.kept":
    "Les programmes de ce volet ne reçoivent plus la souris : un glissement sélectionne du texte.",
  "pane.mouse.given": "Les programmes de ce volet reçoivent de nouveau la souris quand ils la demandent.",
  "pane.mouse.none": "Il n’y a aucun terminal ici dont changer la souris.",
  "pane.duplicate.noCommand":
    "Rien n’a été dupliqué. Tervin n’a plus de commande qui atteigne l’hôte de ce volet, et un shell ici serait sur cette machine.",
  "pane.link.remoteFile":
    "Ce fichier est sur l’hôte du volet. Tervin n’a rien ouvert, puisque le même chemin sur cette machine est un autre fichier.",
  "pane.attachScreen": "Laisser un agent lire ou surveiller cet écran une fois",
  "pane.attachScreen.noTerminal": "Ce volet n’a aucun terminal actif à lire.",
  "pane.attachScreen.done":
    "Dans les cinq minutes, un agent peut obtenir cet écran une fois avec tervin ctl read-screen, ou surveiller le volet une fois pour un texte avec wait-text, à qui on ne dit que oui ou non.",
  "pane.watchScreen.began":
    "Un agent surveille un volet que vous avez joint en attendant un texte. Son menu propose Reprendre cet écran.",
  "pane.takeScreenBack": "Reprendre cet écran",
  "pane.takeScreenBack.done": "Aucun agent ne peut lire ni surveiller cet écran maintenant.",
  "pane.takeScreenBack.late":
    "Il n’y avait rien à reprendre : un agent l’avait déjà utilisé, ou cinq minutes étaient passées.",
  "explorer.copyPath": "Copier le chemin",
  "explorer.menu.label": "Actions pour {name}",
  "explorer.menu.open": "Ouvrir",
  "explorer.menu.insert": "Insérer le chemin dans le terminal",
  "explorer.menu.agent": "Joindre à un prompt d’agent",
  "explorer.menu.file": "Nouveau fichier",
  "explorer.menu.folder": "Nouveau dossier",
  "explorer.menu.rename": "Renommer",
  "explorer.menu.trash": "Mettre à la corbeille",
  "explorer.new": "Nouveau",
  "explorer.new.why": "Créer un fichier ou un dossier dans {name}.",
  "explorer.change.name": "Nom",
  "explorer.change.cancel": "Annuler",
  "explorer.change.keep": "Le garder",
  "explorer.change.file.title": "Nouveau fichier dans",
  "explorer.change.file.go": "Créer le fichier",
  "explorer.change.folder.title": "Nouveau dossier dans",
  "explorer.change.folder.go": "Créer le dossier",
  "explorer.change.rename.title": "Renommer",
  "explorer.change.rename.go": "Renommer",
  "explorer.change.trash.title": "Mettre à la corbeille :",
  "explorer.change.trash.go": "Mettre à la corbeille",
  "explorer.change.trash.folder": "et tout ce qu’il contient.",
  "explorer.change.trash.unsaved":
    "{n, plural, one {Il y a # modification non enregistrée ici, et elle part aussi. Elle n’est dans aucun fichier, Tervin ne peut donc pas la récupérer.} other {Il y a # modifications non enregistrées ici, et elles partent aussi. Elles ne sont dans aucun fichier, Tervin ne peut donc pas les récupérer.}}",
  "explorer.change.rename.unsaved":
    "{n, plural, one {Il y a # modification non enregistrée ici. Elle passe au nouveau nom avec le fichier et n’est toujours pas enregistrée.} other {Il y a # modifications non enregistrées ici. Elles passent au nouveau nom avec leurs fichiers et ne sont toujours pas enregistrées.}}",
  "explorer.change.busy": "Demandé, en attente de la réponse.",
  "explorer.change.needsName": "Saisissez d’abord un nouveau nom.",
  "explorer.change.reads": "Le nom contient un caractère caché :",
  "explorer.change.editLeft":
    "Tervin garde encore une modification non enregistrée sous {path}, où il n’y a plus de fichier maintenant. Créez un fichier de ce nom et ouvrez-le pour retrouver la modification.",
  "explorer.change.editThere":
    "Rien n’a été renommé. Tervin garde encore une modification non enregistrée sous ce nom, et celle-ci la remplacerait.",
  "explorer.menu.insert.nopane": "Aucun volet n’est ouvert, il n’y a donc nulle part où écrire le chemin.",
  "explorer.copyPath.why": "Copier le chemin de {name}.",
  "explorer.copyPath.done": "{path} copié.",
  "explorer.copyPath.refused":
    "Le presse-papiers a refusé l’écriture, rien n’a donc été copié. Le chemin est dans l’infobulle de cette ligne.",
  "explorer.footer.click":
    "Un clic ouvre le fichier dans un panneau : markdown rendu, une image ou un PDF affiché, tout le reste comme son propre texte, modifiable là où Tervin peut l’écrire.",
  "explorer.footer.menu":
    "Faites un clic droit sur une ligne, ou appuyez sur Shift-F10, pour ouvrir, copier, insérer, révéler, créer, renommer ou mettre à la corbeille. Insérer tape le chemin à l’invite sans Return.",
  "viewer.document": "Document",
  "viewer.file": "Fichier",
  "viewer.picture": "Image",
  "viewer.bytes": " · {n} octets",
  "viewer.back": "Retour",
  "viewer.split": "Ouvrir dans une division",
  "viewer.split.why":
    "Afficher ce fichier dans un volet à côté de celui qui a le focus. Une modification non enregistrée le suit.",
  "viewer.save.otherView": "il est ouvert deux fois ici, et le serveur de langage travaille avec l’autre",
  "threadPane.name": "Conversation",
  "threadPane.reading": "Lecture de ce Thread…",
  "threadPane.missing":
    "Ce Thread n’est pas ici. Il a été oublié, est sorti de l’historique par ancienneté, ou a été enregistré par un autre exemplaire de Tervin. Le volet est gardé : fermez-le quand vous avez fini.",
  "threadPane.unread": "Ce Thread n’a pas pu être lu : {reason}",
  "threadPane.again": "Le relire",
  "threadPane.deaf":
    "Ce Thread ne prend plus de message maintenant : son agent ne s’exécute pas. Ce que vous tapez est gardé ici, et rien n’est envoyé.",
  "threadPane.astray":
    "Ceci est adressé à « {title} », et ce volet n’envoie qu’à son propre Thread. Envoyez-le depuis la zone sous les terminaux, ou retirez le @nom.",
  "threadPane.notTerminal":
    "Ce volet affiche la conversation d’un agent, pas un terminal. Donnez d’abord le focus à un terminal.",
  "threadPane.noFind":
    "La recherche fonctionne dans un terminal ou un fichier, et ce volet affiche une conversation.",
  "pagePane.name": "Page web",
  "pagePane.bar": "Cette page",
  "pagePane.back": "Retour",
  "pagePane.forward": "Avancer",
  "pagePane.reload": "Recharger",
  "pagePane.stop": "Arrêter le chargement",
  "pagePane.opening": "Ouverture…",
  "pagePane.local": "Page web sur ce Mac",
  "pagePane.internet": "Page internet",
  "pagePane.keys": "Les touches vont à la page. ⌘L les ramène",
  "pagePane.hidden":
    "La page est masquée tant que quelque chose la recouvre, ou tant qu’une partie de ce volet est hors de vue. Appuyez sur Return ici pour y taper une fois qu’elle est revenue.",
  "pagePane.gone": "La page est fermée. Rien n’en a été gardé.",
  "pagePane.again": "La rouvrir",
  "pagePane.notKept":
    "Tervin ne note pas où vous êtes allé sur internet, l’adresse de cette page n’est donc plus ici. Saisissez-la pour rouvrir la page.",
  "pagePane.address": "Adresse",
  "pagePane.open": "Ouvrir",
  "pagePane.notTerminal":
    "Ce volet affiche une page web, pas un terminal. Donnez d’abord le focus à un terminal.",
  "pagePane.noFind":
    "La recherche fonctionne dans un terminal ou un fichier, et ce volet affiche une page web.",
  "previews.split": "Ouvrir dans une division",
  "previews.split.why":
    "Ouvrir de nouveau cette adresse dans un volet à côté de celui qui a le focus. Cette fenêtre reste.",
  "filePane.unsaved": "Non enregistré",
  "filePane.kept":
    "Le texte non enregistré de {path} est gardé dans cette fenêtre jusqu’à ce que Tervin se ferme. Rouvrez le fichier pour l’enregistrer.",
  "filePane.notTerminal":
    "Ce volet affiche un fichier, pas un terminal. Donnez d’abord le focus à un terminal.",
  "filePane.noFind": "Ce fichier n’est pas ouvert dans un éditeur, il n’y a donc rien à chercher ici.",
  "viewer.closeAll": "{n, plural, one {Fermer} other {Fermer les #}}",
  "viewer.tabs.label": "Fichiers ouverts dans ce panneau",
  "viewer.tabs.close": "Fermer {name}",
  "viewer.changed.reloaded": "Ce fichier a changé sur le disque et le panneau l’a rechargé.",
  "viewer.changed.goneClean": "Ce fichier n’est plus sur le disque. Voici ce qu’il contenait.",
  "viewer.changed.gone": "Ce fichier n’est plus sur le disque. Votre modification est toujours ici.",
  "viewer.changed.conflict": "Ce fichier a changé sur le disque pendant que vous le modifiiez.",
  "viewer.changed.counts":
    "{added, plural, one {# ligne} other {# lignes}} ajoutées et {removed, plural, one {# supprimée} other {# supprimées}} sur le disque.",
  "viewer.changed.reading": "Lecture de la version sur le disque…",
  "viewer.changed.others":
    "{n, plural, one {# autre fichier ouvert a changé sur le disque} other {# autres fichiers ouverts ont changé sur le disque}} : {names}.",
  "viewer.changed.notWatched":
    "Tervin ne surveille pas ce fichier, il ne peut donc pas vous dire s’il change : {reason} Un enregistrement compare quand même le fichier entier et refuse toujours d’écraser la modification de quelqu’un d’autre.",
  "viewer.keepMine": "Garder la mienne",
  "viewer.keepMine.why":
    "Garde votre modification et fait de la version sur le disque ce qu’un enregistrement remplacerait. Rien n’est écrit tant que vous n’appuyez pas sur Enregistrer.",
  "viewer.takeTheirs": "Prendre la leur",
  "viewer.takeTheirs.why":
    "Remplace votre modification par la version sur le disque ; une confirmation vous sera demandée",
  "viewer.takeTheirs.ask":
    "Prendre la version sur le disque ? Votre modification disparaît, et Tervin ne peut pas la récupérer.",
  "viewer.takeTheirs.confirm": "Prendre la leur",
  "viewer.takeTheirs.cancel": "Garder la mienne",
  "viewer.compare": "Comparer",
  "viewer.compare.close": "Retour au fichier",
  "viewer.compare.why":
    "Affiche côte à côte votre modification et la version sur le disque. Ni l’une ni l’autre n’est écrite.",
  "viewer.compare.mine": "Votre modification",
  "viewer.compare.theirs": "Sur le disque",
  "viewer.reading": "Lecture…",
  "viewer.mode.label": "Comment ce fichier est affiché",
  "viewer.mode.edit": "Modifier",
  "viewer.mode.edit.why": "Les caractères du fichier, dans une zone où vous pouvez taper",
  "viewer.mode.preview": "Aperçu",
  "viewer.mode.preview.why":
    "Le document que forment ces caractères, y compris votre modification non enregistrée",
  "viewer.discard.ask": "Abandonner cette modification ? Tervin ne peut pas la récupérer.",
  "viewer.discard.confirm": "Abandonner",
  "viewer.discard.cancel": "La garder",
  "viewer.discard": "Abandonner la modification",
  "viewer.discard.why": "Jette cette modification ; une confirmation vous sera demandée",
  "viewer.state.edited": "Cette modification n’est pas encore dans le fichier.",
  "viewer.state.saved": "Le fichier correspond à ce qui est à l’écran.",
  "viewer.save": "Enregistrer",
  "viewer.saving": "Enregistrement…",
  "viewer.save.why": "Écrire ceci dans {path}, en remplaçant ce qui s’y trouve",
  "viewer.save.nothing": "Rien n’a encore été modifié",
  "viewer.save.unformatted": "Il n’a pas été formaté : {why}",
  "viewer.autosave.done": "Enregistré tout seul.",
  "viewer.autosave.held":
    "Il n’est pas enregistré tout seul, parce que le fichier n’est pas celui d’où partait cette modification ou que le dernier enregistrement a été refusé. Appuyez sur Enregistrer pour essayer.",
  "viewer.picture.damaged": "L’image est endommagée ou d’un type que cette fenêtre ne peut pas dessiner.",
  "viewer.pdf.page": "Page {page} sur {pages}",
  "viewer.pdf.previous": "Page précédente",
  "viewer.pdf.next": "Page suivante",
  "viewer.code.prompt": "Mettre à l’invite",
  "viewer.code.prompt.why":
    "Tape ceci à l’invite du volet qui a le focus et ferme ce panneau. Aucun Return n’est envoyé avec ; les raccourcis de votre shell s’appliquent.",
  "viewer.code.noPane": "Il n’y a aucun volet où taper ceci.",
  "viewer.code.password":
    "Le volet qui a le focus lit une saisie qu’il n’affiche pas, comme un mot de passe, rien n’y a donc été tapé.",
  "viewer.code.noPrompt":
    "Tervin ne voit aucune invite dans le volet qui a le focus : un programme y lit peut-être, ou son shell ne dit pas où est son invite. Rien n’a été tapé.",
  "viewer.code.lines":
    "Ce bloc fait plus d’une ligne, et un shell exécute chaque ligne terminée par un saut de ligne, rien n’a donc été tapé. Sélectionnez la ligne voulue et copiez-la.",
  "viewer.diagram.alt": "Un diagramme dessiné à partir du texte Mermaid de ce fichier, que Modifier affiche",
  "viewer.diagram.broken": "Non dessiné, son texte est donc affiché. {why}",
  "viewer.editable.label": "{name}, modifiable",
  "viewer.refused.copyPath": "Copier le chemin",
  "viewer.refused.copyPath.why": "Copie {path} pour que vous puissiez l’ouvrir ailleurs",
  "viewer.find": "Rechercher",
  "viewer.vim.missing":
    "Les touches vim sont activées dans les Réglages et n’ont pas été chargées, cet éditeur n’en a donc aucune.",
  "viewer.find.why": "Rechercher et remplacer dans ce fichier",
  "viewer.language.none": "Texte brut",
  "viewer.language.none.why":
    "Tervin n’a aucune grammaire pour ce type de fichier, il n’est donc pas coloré. Le fichier est inchangé dans les deux cas.",
  "viewer.language.why":
    "Analysé comme {name}, choisi d’après le nom de ce fichier. La couleur est cette analyse et rien d’autre n’a été vérifié.",
  "viewer.footer.editor":
    "Une modification non enregistrée est gardée pendant que vous regardez d’autres fichiers et pendant que ce panneau est fermé, et revient quand le fichier revient. La couleur est une analyse : le nom du fichier choisit une grammaire dans une table fixe, un nom sans entrée n’est pas coloré, et Tervin ne vérifie pas si le fichier compile. Ce que dit un serveur de langage que vous avez activé est dans la barre ci-dessus.",
  "viewer.footer.editor.press": "Rien n’est écrit tant que vous n’appuyez pas sur Enregistrer.",
  "viewer.footer.editor.autosave":
    "Une modification est écrite une seconde après que vous cessez de taper, tant que ce fichier est à l’écran. Elle ne l’est pas là où le fichier a changé sur le disque.",
  "viewer.footer.picture": "Lue à son ouverture. Un changement du fichier s’affiche quand vous le rouvrez.",
  "viewer.footer.svg":
    "L’image que dessine ce texte. Aucun script qu’il contient ne s’exécute, et rien qu’il nomme n’est récupéré.",
  "viewer.footer.pdf":
    "Chaque page est dessinée comme une image. Les liens, notes et champs de formulaire ne sont pas dessinés, rien dans le fichier ne s’exécute, et son texte ne peut pas être sélectionné ici.",
  "viewer.footer.rendered.edit": "votre modification non enregistrée",
  "viewer.footer.rendered.file": "le texte propre du fichier",
  "viewer.footer.rendered":
    "Rendu à partir de {from}. Le HTML est montré tel qu’écrit plutôt que dessiné, les images sont nommées plutôt que récupérées, et un lien s’ouvre par Tervin (dans votre navigateur, dans votre éditeur ou ici) et jamais dans cette fenêtre.",
  "viewer.footer.plain":
    "Rien n’est coloré par langage : dire dans quel langage est un fichier serait une supposition d’après son nom, et Tervin ne colore pas une supposition.",
  "viewer.footer.noEditor":
    " Il n’y a aucun éditeur ici : écrire dans ce fichier n’était pas possible, et la raison est ci-dessus.",
  "viewer.noNewline": "Pas de saut de ligne à la fin du fichier.",
  "lsp.label": "Serveur de langage",
  "lsp.off": "Les erreurs, le survol et l’accès à la définition de {server} sont désactivés pour ce projet.",
  "lsp.absent": "Ni erreurs, ni survol, ni définitions ici : {why}",
  "lsp.idle": "{server} est activé pour ce projet et ne s’exécute pas.",
  "lsp.starting": "{server} démarre.",
  "lsp.stopped": "{server} s’est arrêté, rien ne vérifie donc ce fichier : {why}",
  "lsp.waiting": "{server} s’exécute et n’a pas encore répondu au sujet de ce texte.",
  "lsp.busy": "Il travaille encore : {what}.",
  "lsp.nothing": "{server} n’a rien signalé sur ce texte.",
  "lsp.nothingYet": "{server} n’a rien signalé sur ce texte jusqu’ici.",
  "lsp.counts":
    "{server} : {errors, plural, one {# erreur} other {# erreurs}}, {warnings, plural, one {# avertissement} other {# avertissements}}, {notes, plural, one {# note} other {# notes}} dans ce texte.",
  "lsp.unnumbered":
    "Il ne dit pas de quelle modification parlent ses rapports, ils peuvent donc porter sur une précédente.",
  "lsp.notRead": "Le serveur de langage n’a pas encore lu ce texte. Réessayez dans un instant.",
  "lsp.moved": "Le texte a changé pendant que le serveur de langage répondait.",
  "lsp.said": "{server} dit : {words}",
  "lsp.refused": "{server} a demandé à Tervin de {what}. Tervin a refusé.",
  "lsp.severity.error": "Erreur",
  "lsp.severity.warning": "Avertissement",
  "lsp.severity.information": "Note",
  "lsp.severity.hint": "Conseil",
  "lsp.list.show": "Afficher la liste",
  "lsp.list.hide": "Masquer la liste",
  "lsp.list.more": "{n, plural, one {# de plus n’est pas listé} other {# de plus ne sont pas listés}}.",
  "lsp.describe": "Décrire",
  "lsp.describe.why": "Ce que le serveur de langage dit du nom au curseur",
  "lsp.describe.none": "Le serveur de langage n’a rien à dire sur cet endroit.",
  "lsp.define": "Aller à la définition",
  "lsp.define.why": "Ouvre là où le nom au curseur est défini ({key} dans l’éditeur)",
  "lsp.define.none": "Le serveur de langage n’a trouvé aucune définition pour cet endroit.",
  "lsp.define.closed": "Non ouvert : {why}",
  "lsp.format.none": "Tervin n’a aucun serveur de langage pour ce type de fichier.",
  "lsp.format.notRunning": "{server} ne s’exécute pas pour ce projet.",
  "lsp.format.cannot": "{server} dit qu’il ne formate pas.",
  "lsp.format.notYet": "Tervin n’a pas encore cherché le serveur de langage de ce fichier.",
  "lsp.format.outside": "{server} a demandé à modifier des lignes que ce fichier n’a pas.",
  "lsp.format.large": "Formaté, il serait plus grand que ce que ce panneau enregistre.",
  "lsp.format.slow": "{server} n’a pas répondu à temps.",
  "lsp.look": "Regarder à nouveau",
  "lsp.turnOn": "Activer…",
  "lsp.turnOff": "Désactiver",
  "lsp.turnOff.why": "L’arrête, et oublie votre oui pour ce projet",
  "lsp.again": "Redémarrer",
  "lsp.consent.what":
    "Démarrer {server} pour ce projet ? Tervin le démarre maintenant, puis chaque fois que vous ouvrez ici un fichier qu’il lit, jusqu’à ce que vous le désactiviez.",
  "lsp.consent.program": "Programme",
  "lsp.consent.real": "Qui est",
  "lsp.consent.args": "Arguments",
  "lsp.consent.noArgs": "aucun",
  "lsp.consent.folder": "Dossier",
  "lsp.consent.can":
    "Il s’exécute avec vos droits : il peut exécuter le code de ce projet et utiliser le réseau, et Tervin ne le surveille ni ne l’arrête. Il reçoit le texte des fichiers que vous ouvrez ici, modifications non enregistrées comprises.",
  "lsp.consent.yes": "Le démarrer pour ce projet",
  "lsp.consent.no": "Pas maintenant",
  "viewer.link.external": "Ouvre {url} dans votre navigateur, ou dans l’app que vous avez choisie pour cela",
  "viewer.link.here": "Ouvre {path} ici",
  "viewer.link.anchor": "Se déplace à cet endroit de ce document",
  "viewer.link.noOpener": "{url} n’a pas pu être ouvert : cette version n’a pas d’ouvreur.",
  "review.count": "{n, plural, one {# ensemble de modifications} other {# ensembles de modifications}}",
  "review.files": "{n, plural, one {# fichier} other {# fichiers}}",
  "review.filesChanged": "{n, plural, one {# fichier modifié} other {# fichiers modifiés}}",
  "review.position": "Fichier {i} sur {n}",
  "review.more": "{n, plural, one {Afficher # fichier de plus} other {Afficher # fichiers de plus}}",
  "review.scopeWord.uncommitted": "Non commité",
  "review.refresh": "Actualiser",
  "review.refresh.busy": "Actualisation",
  "review.checkout.project": "Votre répertoire de projet",
  "review.notice.noChangeInScope": "{path} n’a aucun changement non commité. Review affiche ce qui en a.",
  "review.notice.worktreeGone":
    "La copie du dépôt propre à cet agent n’est plus ouverte. Review affiche le répertoire du projet.",
  "review.changedBy": "modifié par {who}",
  "review.changedBy.none": "aucun agent n’a déclaré l’avoir modifié",
  "review.empty.worktree":
    "Aucun changement non commité dans {branch}. Le travail que l’agent a commité sur la branche n’est pas affiché ici.",
  "review.empty.committed":
    "Aucun changement non commité dans {branch}. Ce que sa branche a commité est ci-dessus.",
  "review.empty.project":
    "Aucune copie du dépôt listée ici n’en a non plus. La copie d’une Task n’est pas dans cette liste : elle s’affiche une fois que la Task est en revue et choisie ci-dessus. Tervin ne commite jamais en votre nom.",
  "review.acceptFile": "Accepter le fichier",
  "review.rejectFile": "Rejeter le fichier",
  "review.acceptHunk": "Accepter le hunk",
  "review.rejectHunk": "Rejeter le hunk",
  "review.reject.hunk.confirm":
    "Abandonner ce hunk de {path} ? Il n’est dans aucun commit ni dans l’index, Tervin ne peut donc pas le récupérer.",
  "review.acceptAll": "{n, plural, one {Accepter # fichier} other {Accepter les # fichiers}}",
  "review.rejectAll": "Tout rejeter",
  "review.reject.file.confirm":
    "Abandonner les changements de {path} qui ne sont pas acceptés ? Ils ne sont dans aucun commit ni dans l’index, Tervin ne peut donc pas les récupérer.",
  "review.reject.all.confirm":
    "Abandonner les changements non acceptés dans {n, plural, one {# fichier} other {# fichiers}} ? Ils ne sont dans aucun commit ni dans l’index, Tervin ne peut donc pas les récupérer.",
  "review.reject.do": "Abandonner",
  "review.reject.cancel": "Annuler",
  "review.applying": "Application",
  "review.applied": "{done} sur {n, plural, one {# fichier} other {# fichiers}} appliqués.",
  "review.failed": "{path} n’a pas été appliqué : {reason}",
  "review.changedSince":
    "il a changé après que Review l’a lu. Regardez-le de nouveau avant de l’accepter ou de le rejeter.",
  "review.nothingToAccept":
    "Rien ici ne peut être accepté : chaque changement est indexé, ou est dans un fichier que Tervin ne peut pas indexer.",
  "review.accepted": "Chaque changement de ce fichier est indexé.",
  "review.cannot.untracked":
    "git ne suit pas encore ce fichier, Tervin ne peut donc ni l’indexer ni l’abandonner. Utilisez git add, ou supprimez-le, dans un shell.",
  "review.cannot.outside":
    "Tervin n’a pas créé cette copie du dépôt, il n’y indexe et n’y abandonne donc rien. Utilisez git dans un shell.",
  "review.cannot.binary":
    "Tervin ne peut ni indexer ni abandonner un fichier binaire. Utilisez git dans un shell.",
  "review.cannot.unmerged": "Ce fichier a un conflit de fusion. Réglez-le sous Conflits, ci-dessus.",
  "review.binary": "{path} est un fichier binaire. Tervin montre qu’il a changé, pas comment.",
  "review.tests": "Tests : {passed} réussis, {failed} échoués",
  "review.tests.skipped": ", {n} ignorés",
  "review.tests.from": "dernière exécution enregistrée par cet agent : {command}",
  "review.tests.show": "Afficher le test échoué",
  "review.attribution.noMerge": "Tervin ne fusionne pas ceux-ci.",
  "review.attribution.fileLevel":
    "L’attribution est au niveau du fichier : les événements nomment le fichier modifié, pas les lignes.",
  "review.attribution.fileLevel.overlap":
    "L’attribution est au niveau du fichier : les événements nomment le fichier modifié, pas les lignes, c’est donc le même fichier et pas forcément la même zone.",
  "connections.forwards.idle":
    "Démarrer ouvre une seule connexion ssh portant chaque redirection déclarée ci-dessus.",
  "connections.shortcut.palette": "Connexions dans la palette de commandes",
  "palette.id.fixed": "Fixe : c’est le nom du fichier et ce que l’espace de travail enregistre.",
  "palette.id.new": "Le nom de fichier qu’un export écrit, et ce que l’espace de travail enregistre.",
  "settings.acp.addedRunner":
    "{name} ajouté. {runner} a été trouvé ; ajouter ce profil n’a pas exécuté {package}.",
  "settings.acp.replaces":
    "Vous avez déjà un profil auquel ce nom appartient, {name}. Ajouter le remplace, avec sa commande, son environnement et ses réglages.",
  "settings.acp.thePackage": "le paquet qu’il nomme",
  "settings.acp.unconfirmed": "Tervin n’a pas pu confirmer que la commande s’exécute.",
  "settings.binding.noChord":
    "Enregistrez d’abord un raccourci ou une séquence : le raccourci n’a rien sur quoi se déclencher.",
  "settings.binding.pressChord": "Appuyez sur le raccourci. Escape annule.",
  "settings.binding.pressFirst": "Appuyez sur le premier raccourci de la séquence. Escape annule.",
  "settings.composer.emacs": "Emacs / readline",
  "settings.composer.emacs.note":
    "Les touches non reconnues atteignent quand même la plateforme, les touches mortes et la saisie IME continuent donc de fonctionner.",
  "settings.composer.emacs.why": "C-a, C-e, C-k, C-u, C-w, C-y, M-b, M-f : ce que fait votre shell.",
  "settings.composer.native": "Natif",
  "settings.composer.native.note":
    "Aucun raccourci n’est réclamé. Choisissez un mode si vos mains en attendent un.",
  "settings.composer.native.why": "Exactement ce que fait tout autre champ de texte de ce système.",
  "settings.composer.vim": "Vim",
  "settings.composer.vim.note":
    "Escape quitte le mode insertion. La zone de saisie affiche NORMAL ou INSERTION, car un état modal invisible est pire que pas d’édition modale.",
  "settings.composer.vim.why":
    "Les modes normal et insertion, avec les mouvements et opérateurs qui comptent.",
  "settings.discovered.found": "Trouvé",
  "settings.discovered.runnerFound": "{runner} trouvé",
  "settings.discovered.runnerFound.why":
    "Tervin a trouvé {runner}, qui récupère et exécute {name}. Il n’a pas vérifié qu’il le peut.",
  "settings.discovered.runnerAbsent.why":
    "Tervin n’a pas trouvé {runner}, qui récupère et exécute {name}. La note ci-dessous dit ce qui a été cherché.",
  "settings.tools.runner": "{runner}, pour {name}",
  "settings.discovered.foundNotReady": "Trouvé, pas prêt",
  "settings.discovered.notFound": "Introuvable",
  "settings.discovered.unproven": "N’a pas pu être vérifié",
  "settings.discovered.checked": "Vérifié {time}",
  "settings.label.announcing": "Sortie du terminal annoncée",
  "settings.label.notAnnouncing": "La sortie du terminal n’est pas annoncée",
  "settings.notice.fallbackCleared":
    "La trace du repli a été effacée. Les volets ouverts désormais réessaient WebGL ; ceux déjà ouverts gardent le moteur de rendu qu’ils ont attaché.",
  "settings.notice.pasteHistoryEmptied": "L’historique de collage a été vidé. Rien de plus ne sera gardé.",
  "settings.notice.rendererAutomatic":
    "Le choix du moteur de rendu est revenu à automatique, et toute trace d’un repli antérieur a été effacée.",
  "session.unread":
    "Tervin n’a pas pu lire votre dernière session. Elle est gardée telle quelle, et les onglets de cette fenêtre ne sont pas enregistrés par-dessus. Pour l’abandonner et enregistrer de nouveau, désactivez Rouvrir la dernière session dans les Réglages, ce qui supprime la session enregistrée de chaque fenêtre, puis réactivez-le.",
  "settings.notice.sessionDeleted":
    "La disposition et la sortie des terminaux enregistrées ont été supprimées.",
  "settings.notice.sessionNotDeleted":
    "La disposition et la sortie des terminaux enregistrées n’ont pas toutes été supprimées, une partie peut donc encore être sur ce Mac. Tervin réessaie chaque fois qu’il aurait enregistré. La raison : {reason}",
  "settings.notice.reopenNotStored":
    "Rouvrir la dernière session n’a pas pu être enregistré, le prochain lancement peut donc suivre son réglage précédent. S’il était désactivé, le lancement supprime la disposition et la sortie des terminaux enregistrées. Basculez-le de nouveau pour réessayer. La raison : {reason}",
  "settings.profile.loginShell": "votre shell de connexion",
  "settings.profile.needsName": "Un profil de terminal a besoin d’un nom. C’est ce que le sélecteur affiche.",
  "settings.profile.unreadable":
    "Tervin n’a pas pu lire vos profils de terminal. La raison est dans le bandeau de notifications ; rien ici n’a été changé.",
  "settings.renderer.auto": "Automatique",
  "settings.renderer.auto.why": "WebGL, avec repli de lui-même si une exécution n’y survit pas.",
  "settings.renderer.dom.why":
    "Le moteur de rendu intégré de xterm. Le plus lent des deux et celui sans GPU sur le chemin.",
  "settings.renderer.none":
    "Aucun volet n’a encore attaché de moteur de rendu, il n’y a donc rien à signaler.",
  "settings.renderer.webgl.why": "Le plus rapide, et celui qui peut emporter la fenêtre avec lui.",
  "settings.newTab.terminal": "Terminal",
  "settings.newTab.worktree": "Worktree git",
  "settings.newTab.gone": "une disposition qui n’existe plus",
  "settings.newTab.why":
    "Ce qu’ouvre Nouvel onglet. Nouveau terminal et le bouton + ouvrent toujours un terminal. Une disposition de cette liste est une que vous avez enregistrée ; ses commandes sont d’abord tapées ou vous sont montrées, comme quand vous l’ouvrez vous-même.",
  "settings.folder.default": "Par défaut",
  "settings.folder.focused": "Là où vous travaillez",
  "settings.folder.project": "Le projet ouvert",
  "settings.folder.home": "Votre dossier personnel",
  "settings.folder.choose": "Choisir un dossier…",
  "settings.folder.why":
    "Par défaut est le dossier de votre profil de terminal par défaut. Sans lui, un onglet et un volet démarrent là où vous travaillez, et une fenêtre dans le projet ouvert. Si un dossier choisi ici n’existe plus, le terminal démarre dans le projet ouvert.",
  "settings.label.newTabOpens": "Nouvel onglet ouvre",
  "settings.label.newWindowFolder": "Nouvelle fenêtre démarre dans",
  "settings.label.newTabFolder": "Nouvel onglet démarre dans",
  "settings.label.newPaneFolder": "Nouveau volet démarre dans",
  "settings.newTerminal.tab": "Le bouton + et Nouveau terminal ouvrent un nouvel onglet avec un shell.",
  "settings.newTerminal.pane": "Le bouton + et Nouveau terminal divisent le volet qui a le focus.",
  "settings.newTerminal.window": "Le bouton + et Nouveau terminal ouvrent une autre fenêtre avec un shell.",
  "settings.title.useAsDefault": "Utiliser par défaut",
  "triggers.consent.given": "Le .tervin/ de ce projet est approuvé.",
  "triggers.consent.none": "Le .tervin/ de ce projet n’a pas été approuvé.",
  "triggers.consent.otherFiles":
    "Le .tervin/ de ce projet est approuvé, et ces déclencheurs ont été lus dans d’autres fichiers que ceux approuvés.",
  "triggers.consent.stale":
    "Le .tervin/ de ce projet a été approuvé et a changé depuis, la réponse ne le couvre donc plus.",
  "triggers.notOffered.highlight":
    "Marquer la ligne trouvée dans le volet n’est effectué nulle part dans cette version. La marque que laisse une correspondance est le filet au-dessus de la note du Block, qui est l’action ci-dessus.",
  "connections.field.arrangementName": "Nom de l’agencement",
  "connections.field.connectionName": "Nom de la connexion",
  "connections.field.workingDirectory": "Répertoire de travail",
  "connections.label.launchConfigurations": "Configurations de lancement",
  "connections.label.savedConnections": "Connexions enregistrées",
  "connections.label.shells": "Shells",
  "connections.label.sshHosts": "Hôtes SSH",
  "connections.label.tmux": "tmux",
  "connections.label.wsl": "WSL",
  "connections.placeholder.commandToTypeHere": "Commande à taper ici (facultatif)",
  "connections.placeholder.name": "Nom",
  "connections.title.attachAsTabs":
    "Attacher en mode contrôle : un onglet par fenêtre tmux, une division par volet. La note ci-dessus dit ce que cela couvre.",
  "connections.title.check": "Vérifier si cet hôte répond sur son port SSH",
  "connections.title.connectTime":
    "Temps pour ouvrir une connexion TCP vers le port SSH, pas le temps d’aller-retour SSH, que SSH ne communique pas",
  "connections.title.detach":
    "Détacher la connexion en mode contrôle de cette fenêtre. La session et tout ce qu’elle contient continuent de tourner sous tmux.",
  "connections.title.forgetArrangement": "Oublier cet agencement. Rien d’ouvert n’est touché.",
  "connections.title.forgetConnection":
    "Oublier cette connexion enregistrée. L’hôte lui-même n’est pas touché.",
  "connections.title.launchArrangement": "Ouvrir cet agencement à côté de ce qui est déjà ouvert",
  "connections.title.name": "Donner à cette connexion un nom à vous, gardé par Tervin",
  "connections.title.noAnswer": "Aucune réponse. Pare-feu, veille ou disparu : impossible à distinguer d’ici",
  "connections.title.refused": "L’hôte a répondu mais rien n’écoute sur ce port",
  "connections.title.rename": "Changer le nom de cette connexion",
  "connections.title.unresolved": "Le nom d’hôte ne s’est pas résolu",
  "host.lost": "Non connecté à {host}. Tervin ne voit plus ce shell maintenant.",
  "host.lost.heard":
    "Non connecté à {host}. Dernières nouvelles à {at}. Tervin ne voit plus ce shell maintenant.",
  "host.lost.task": "Reconnecter est sur la carte de la Task, sur le Board.",
  "host.here.files": "Ce sont des fichiers de ce Mac. Ce volet est sur {host}.",
  "host.here.git": "C’est le Git de ce Mac. Le volet qui a le focus est sur {host}.",
  "host.here.review":
    "Review lit la copie de ce Mac. Récupérez une branche depuis {host} pour l’examiner ici.",
  "hostRead.open.files": "Lire les fichiers sur {host}",
  "hostRead.open.git": "Lire Git sur {host}",
  "hostRead.open.review": "Afficher ce qui a changé sur {host}",
  "hostRead.sheet": "Lire sur {host}",
  "hostRead.sheet.asking": "Lecture de votre configuration ssh…",
  "hostRead.folder": "Dossier là-bas",
  "hostRead.start": "Chaque script commence par",
  "hostRead.agree":
    "Rien n’a encore été envoyé. En appuyant sur Accepter, vous laissez chaque appui ici envoyer l’un d’eux à {host}, jusqu’à la fermeture de Tervin.",
  "hostRead.press": "Accepter et lire",
  "hostRead.back": "Afficher ce Mac",
  "hostRead.files": "Fichiers",
  "hostRead.changes": "Changements",
  "hostRead.search": "Rechercher",
  "hostRead.says": "Ce que {host} a répondu à {at}. Rien là-bas n’est surveillé.",
  "hostRead.asking": "Interrogation de {host}…",
  "hostRead.busy": "Tervin lit encore depuis {host}. Appuyez de nouveau une fois la réponse reçue.",
  "hostRead.again": "Relire",
  "hostRead.readFolder": "Lire le dossier",
  "hostRead.readStatus": "Lire l’état Git",
  "hostRead.emptyFolder": "Ce dossier est vide.",
  "hostRead.clean": "Git là-bas ne signale aucun fichier modifié.",
  "hostRead.unopened": "pas un fichier que Tervin puisse lire",
  "hostRead.link": "lien",
  "hostRead.words": "Chercher sur {host}",
  "hostRead.inText": "Dans le texte",
  "hostRead.inNames": "Dans les noms",
  "hostRead.none": "Rien trouvé sur {host}, dans le dossier où ce shell a été ouvert.",
  "hostRead.untrackedFolder": "Git là-bas ne suit pas ce dossier. Ouvrez-le sous Fichiers.",
  "hostRead.outside":
    "Ce fichier est hors de {folder}, où ce shell a été ouvert, et Git là-bas ne le suit pas. Utilisez le shell pour le lire.",
  "hostRead.close": "Fermer",
  "hostRead.emptyFile": "Ce fichier est vide.",
  "hostRead.noDiff": "Git là-bas ne signale aucun changement dans le texte de ce fichier.",
  "hostRead.binary": "{path} n’est pas du texte, il n’y a donc aucune ligne à dessiner.",
  "hostRead.unmerged": "{path} est en conflit de fusion. Réglez-le dans le shell là-bas.",
  "host.link.localhost":
    "Dans ce volet, localhost est {host}, pas ce Mac, rien n’a donc été ouvert. Redirigez le port dans Connexions.",
  "host.reconnect": "Reconnecter",
  "host.reconnecting": "Connexion…",
  "keptShell.label": "Shells qui restent sur un hôte",
  "keptShell.hint":
    "Gardés par le tmux propre à l’hôte, ils survivent donc à la connexion et à Tervin. Rien n’est atteint tant que vous n’appuyez pas sur Reconnecter ou Terminer. Ce tmux garde un moment dans son journal de messages ce que vous tapez, un mot de passe aussi.",
  "connections.mosh": "Ouvrir avec mosh",
  "tailscale.label": "Tailscale",
  "tailscale.hint":
    "Lu avec votre propre tailscale quand vous appuyez, et pas avant. Une machine s’ouvre par ssh, comme tout hôte.",
  "tailscale.ask": "Lister les machines",
  "tailscale.asking": "Interrogation de tailscale…",
  "tailscale.online": "Tailscale dit : en ligne",
  "tailscale.offline": "Tailscale dit : hors ligne",
  "tailscale.unsaid": "Tailscale n’a pas dit si elle est en ligne",
  "tailscale.byAddress": "Ouvrir par adresse",
  "tailscale.byAddress.why": "ssh vers {ip}, pour quand ce Mac n’utilise pas le DNS de Tailscale",
  "tailscale.none": "Tailscale ne connaît aucune autre machine sur votre tailnet.",
  "tailscale.unreadable": "Non listées, parce que leur nom et leur adresse n’ont pas pu être lus : {n}",
  "hostCopy.open": "Copier des fichiers",
  "hostCopy.open.why": "Affiche d’abord la commande. Vous appuyez vous-même sur Return dessus.",
  "hostCopy.sheet": "Copier des fichiers : {host}",
  "hostCopy.from": "Fichier depuis {host}",
  "hostCopy.folder": "Dossier depuis {host}",
  "hostCopy.to": "Vers {host}",
  "hostCopy.remote.from":
    "Fichier sur {host}, un à la fois. Sans / initial, il part de votre dossier personnel là-bas.",
  "hostCopy.remote.folder": "Dossier sur {host}. Sans / initial, il part de votre dossier personnel là-bas.",
  "hostCopy.leaveOut":
    "Laisser de côté les liens et autres éléments qui ne sont ni des fichiers ni des dossiers",
  "hostCopy.asks":
    "Afficher la commande demande à {host} les noms présents dans ce dossier. Rien n’est encore copié.",
  "hostCopy.asking": "Demande des noms à {host}…",
  "hostCopy.names": "{n, plural, one {# nom} other {# noms}} à copier",
  "hostCopy.leftOut": "{n, plural, one {# nom} other {# noms}} laissés de côté",
  "hostCopy.remote.to":
    "Où cela va sur {host} : un dossier, ou un nouveau nom. Vide désigne votre dossier personnel là-bas.",
  "hostCopy.local.into": "Où sur ce Mac va le nouveau dossier",
  "hostCopy.local.what": "Fichier ou dossier sur ce Mac",
  "hostCopy.name": "Nom du nouveau dossier où cela va. Vide le nomme d’après ce qui est copié et l’hôte.",
  "hostCopy.pick.file": "Choisir un fichier",
  "hostCopy.pick.folder": "Choisir un dossier",
  "hostCopy.show": "Afficher la commande",
  "hostCopy.agree":
    "Ouvre un volet avec cette commande en attente. Rien n’est copié tant que vous n’appuyez pas sur Return là-bas.",
  "hostCopy.press": "Ouvrir un volet avec elle",
  "hostCopy.pane": "Copie · {host}",
  "hostCopy.shell":
    "Votre shell lit un guillemet, une barre oblique inversée ou && à sa façon, Tervin ne peut donc pas écrire cette commande pour lui.",
  "keptShell.open": "Ouvrir un shell qui reste",
  "keptShell.open.why":
    "Gardé par le tmux propre à l’hôte. Vous lisez ce qu’il fait là-bas avant que quoi que ce soit soit envoyé.",
  "keptShell.sheet": "Ouvrir un shell qui reste sur {host}",
  "keptShell.folder": "Dossier sur {host}",
  "keptShell.show": "Montrer ce qu’il fait",
  "keptShell.reaches": "Atteint",
  "keptShell.key": "Clé d’hôte",
  "keptShell.options": "Options ssh",
  "keptShell.runs": "S’exécute là-bas",
  "keptShell.script": "Qui lit",
  "keptShell.attach": "Puis, et à chaque Reconnecter",
  "keptShell.agree": "En appuyant sur Ouvrir, vous acceptez que ceci soit placé sur {host}.",
  "keptShell.press": "Ouvrir sur {host}",
  "keptShell.opening": "Ouverture…",
  "keptShell.connected": "connecté",
  "keptShell.heard": "dernières nouvelles {at}",
  "keptShell.unconfirmed": "Tervin n’a pas pu confirmer qu’il a été créé",
  "keptShell.missing": "plus sur {host} quand demandé {at} ; aucune sortie n’a été observée",
  "keptShell.end": "Terminer le shell sur {host}",
  "keptShell.end.sure": "Le terminer avec ce qui s’y exécute",
  "keptShell.keep": "Le garder",
  "keptShell.forget": "Oublier",
  "keptShell.forget.why": "Le retire de cette liste. Un shell encore sur l’hôte n’est pas terminé.",
  "palette.placeholder.hex": "#rrggbb",
  "palette.title.terminalPalette": "Palette du terminal",
  "palette.title.textAndCursor": "Texte et curseur",
  "palette.title.background": "Arrière-plan",
  "palette.background.label": "Derrière tout dans le terminal",
  "palette.background.hint":
    "Vide remet le terminal sur l’arrière-plan, le texte et le curseur du thème de la fenêtre. Un texte trop proche pour être lu est dessiné plus clair ou plus sombre.",
  "palette.background.own":
    "Voici ce avec quoi les programmes se dessinent, et ce sur quoi le terminal derrière eux est dessiné. Rien hors du terminal ne change.",
  "palette.background.theme":
    "Voici ce avec quoi les programmes se dessinent. L’arrière-plan derrière eux est celui du thème de la fenêtre.",
  "settings.field.action": "Action",
  "settings.field.argument": "Argument",
  "settings.field.cursorStyle": "Style du curseur",
  "settings.field.dimInactivePanes": "Atténuer les volets inactifs",
  "settings.field.fontWeight": "Graisse de la police du terminal",
  "settings.field.fontWeightBold": "Graisse grasse du terminal",
  "settings.field.letterSpacing": "Interlettrage du terminal",
  "settings.field.minimumContrast": "Contraste minimal",
  "settings.field.interfaceZoom": "Taille de l’interface",
  "settings.label.focusFollowsMouse": "Le volet sous le pointeur prend le clavier",
  "settings.focusFollowsMouse.hint":
    "Quand le pointeur y entre, et pas tant que quelque chose est ouvert par-dessus les volets, qu’un bouton est enfoncé ou que vous tapez dans une zone de texte.",
  "settings.label.tmuxKeys": "Touches tmux",
  "settings.tmuxKeys.switch": "Utiliser les touches par défaut de tmux derrière Ctrl-b",
  "settings.tmuxKeys.hint":
    "Dans un volet de terminal, Ctrl-b attend une seconde touche, comme tmux. Ctrl-b deux fois en envoie un au programme. Vos propres raccourcis passent en premier, et le numéro d’un onglet compte à partir de 1.",
  "settings.tmuxKeys.absent":
    "Tervin n’a aucune action pour ces touches tmux. Après Ctrl-b, tmux agirait sur elles et Tervin envoie la touche au programme : {keys}",
  "settings.label.pasteOnClick": "Coller d’un clic",
  "settings.pasteOnClick.off": "Le clic droit ouvre le menu du volet.",
  "settings.pasteOnClick.middle":
    "Le clic du milieu colle comme Command-V, sauf si le programme du volet utilise la souris.",
  "settings.pasteOnClick.right":
    "Le clic droit colle comme Command-V, sauf si le programme du volet utilise la souris. Control-clic ouvre le menu du volet.",
  "settings.field.terminalPaddingX": "Espace à côté du texte du terminal",
  "settings.field.terminalPaddingY": "Espace au-dessus et au-dessous du texte du terminal",
  "settings.terminalPadding.hint":
    "Du bord du volet au texte, dans chaque volet. La gauche a 3 px de plus, où le cadre d’une commande est dessiné, et le bas 2 px de plus. Plus d’espace laisse moins de colonnes et de lignes.",
  "settings.label.fullScreenPadding": "Marge autour des programmes plein écran",
  "settings.label.compactCommands": "Commandes terminées compactes",
  "settings.fontWeight.hint":
    "La police dessine la graisse la plus proche qu’elle possède. La JetBrains Mono fournie a 400 et 500, et son gras en est tiré.",
  "settings.minimumContrast.hint":
    "Le texte du terminal plus proche que cela de son arrière-plan est dessiné plus clair ou plus sombre. 1 laisse chaque couleur telle que le programme l’a définie ; 4.5 est la valeur habituelle pour le texte courant.",
  "settings.label.terminalImage": "Image derrière le terminal",
  "settings.terminalImage.hint":
    "Un PNG ou JPEG de ce Mac, jusqu’à 20 MB. Tervin en garde une copie dans son propre dossier et la dessine atténuée, derrière le terminal et nulle part ailleurs.",
  "settings.field.terminalImageStrength": "Intensité de l’image",
  "settings.terminalImage.limit":
    "{limit}% est le maximum que cette image permet avec {palette} avant que le texte dans les couleurs propres au terminal soit difficile à lire. Un volet dont le profil a une autre palette est tenu à une limite à lui.",
  "settings.terminalImage.noRoom":
    "Non dessinée avec {palette} : à toute intensité, cette image rend l’une de ses couleurs difficile à lire. Une autre palette ou image aurait peut-être de la marge.",
  "settings.terminalImage.failed": "Non dessinée, le terminal a donc sa couleur unie. {why}",
  "settings.fullScreenPadding.hint":
    "Activé, un programme comme vim ou htop garde l’espace défini ci-dessus. Désactivé, il a tout le volet, quel que soit le réglage. Le volet est redimensionné quand le programme s’ouvre et se ferme.",
  "settings.interfaceZoom.hint":
    "Toute la fenêtre, terminal compris. Command-plus et Command-moins changent seulement la police du terminal.",
  "settings.interfaceZoom.failed": "La taille de l’interface n’a pas pu être changée : {reason}",
  "settings.field.keyVariable": "Nom de la variable de clé (facultatif)",
  "settings.field.name": "Nom",
  "settings.field.endpointUrl": "Adresse",
  "settings.field.acpCommand": "Commande",
  "settings.placeholder.workspacePalette": "Palette de l’espace de travail",
  "settings.nav.appearance": "Apparence",
  "settings.nav.appearance.line":
    "La fenêtre, les couleurs et la police du terminal, et le comportement d’un volet.",
  "settings.nav.approvals": "Approbations",
  "settings.nav.approvals.line":
    "Tervin retient l’agent et vous demande d’abord quand il demande à exécuter l’une de ces actions. Chaque réponse est enregistrée dans Historique.",
  "settings.nav.providers": "Fournisseurs de modèles",
  "settings.nav.providers.line":
    "Quel fournisseur sert chaque agent, si sa variable de clé est définie, et ce qu’un test que vous lancez rapporte.",
  "providers.cli.manages": "{binary} gère sa propre connexion ; Tervin ne la lit pas.",
  "providers.cli.unread":
    "Tervin n’a pas encore lu le PATH de votre shell de connexion, il n’a donc pas cherché {binary}.",
  "providers.cli.absent":
    "{binary} n’est ni dans le PATH de Tervin ni dans celui de votre shell de connexion.",
  "providers.cli.unproven": "Impossible de vérifier si {binary} est installé : {reason}.",
  "providers.variable.set": "{name} est définie dans l’environnement de Tervin{namedBy}.",
  "providers.variable.notSet": "{name} n’est pas définie dans l’environnement de Tervin{namedBy}.",
  "providers.variable.namedBy": ", nommée par le profil {profiles}",
  "providers.result.answered":
    "{host} atteint, {models, plural, one {# modèle listé} other {# modèles listés}}, {time}.",
  "providers.result.answeredMore":
    "{host} atteint, {models, plural, one {# modèle listé} other {# modèles listés}} dans cette réponse, {time} ; le fournisseur dit qu’il y en a d’autres.",
  "providers.result.fromLoginShell": "La clé a été lue dans votre shell de connexion.",
  "providers.result.refused": "Rien ne répond à {host}. Vérifié {time}.",
  "providers.result.undecided": "Impossible d’établir ce qui se trouve à {host} : {reason}. Vérifié {time}.",
  "providers.result.signedIn": "{command} déclare être connecté, {time}.",
  "providers.result.notSignedIn": "{command} déclare ne pas être connecté, {time}.",
  "providers.result.noKey": "Aucune clé définie. {binary} introuvable aussi dans le PATH.",
  "providers.result.unset":
    "{name} n’est pas définie dans votre environnement : ni Tervin ni votre shell de connexion ne l’ont. Rien n’a été envoyé.",
  "providers.result.unusable": "{name} {where} {reason}, rien n’a donc été envoyé.",
  "providers.result.unusable.tervin": "dans l’environnement de Tervin",
  "providers.result.unusable.loginShell": "dans votre shell de connexion",
  "providers.result.couldNotCheckVariable": "Impossible de vérifier si {name} est définie : {reason}.",
  "providers.result.couldNotCheckCli": "Impossible de vérifier avec {command} : {reason}.",
  "providers.reading": "Lecture des fournisseurs depuis Tervin.",
  "providers.error": "Impossible de lire les fournisseurs : {error}",
  "providers.runtimes": "Sert {ids}.",
  "providers.runtimes.none": "Aucun runtime enregistré dans cette version n’est servi par {name}.",
  "providers.ownConfiguration":
    "{names} : fournisseur choisi dans leur propre configuration ; Tervin ne la lit pas.",
  "providers.local.notRun": "La découverte n’a pas encore été exécutée dans cette fenêtre.",
  "providers.local.checked": "Vérifié {time}.",
  "providers.local.none": "Aucun endpoint de modèle n’est enregistré dans cette version.",
  "providers.local.answeredNamed":
    "{product} à {address} a répondu avec {models, plural, one {# modèle} other {# modèles}}.",
  "providers.local.answered": "{address} a répondu avec {models, plural, one {# modèle} other {# modèles}}.",
  "providers.local.refused": "Ne répondent pas : {names}.",
  "providers.local.undecided": "Impossible d’établir ce qui se trouve à {address} : {reason}.",
  "providers.local.unsetKey":
    "{variable} n’est pas définie dans l’environnement où Tervin a été lancé, les requêtes vers {address} ne portent donc aucune clé.",
  "providers.button.request": "Tester : GET {host}{path} avec {variable}",
  "providers.button.requestLoginShell":
    "Tester : GET {host}{path} avec {variable}, lue dans votre shell de connexion si l’environnement de Tervin ne l’a pas",
  "providers.button.cli": "Tester : {command}",
  "providers.button.pending": "En attente de la réponse au test {name}.",
  "providers.refused": "Le test n’a pas été exécuté : {error}",
  "settings.nav.isolation": "Isolation par défaut",
  "settings.nav.isolation.line":
    "Ce que docker a répondu, le niveau et l’image d’où part un lancement ici, et un contrôle qui ne démarre des conteneurs que sur appui.",
  "settings.nav.integrations": "Intégrations",
  "settings.nav.integrations.line":
    "Choisir des variables d’environnement et tester les connexions à GitHub, Slack et sept outils de suivi.",
  "integrations.reading": "Lecture des intégrations…",
  "integrations.notTested": "Non testée",
  "integrations.connected": "Connectée",
  "integrations.noAnswer": "Aucune réponse",
  "integrations.failed": "Échec",
  "integrations.unsetSlack": "{variable}. Aucun webhook défini.",
  "integrations.untested": "{variable}, non testée",
  "integrations.sends": "Envoie : {fields}",
  "integrations.variable": "Nom de la variable d’environnement pour {name}",
  "integrations.save": "Enregistrer",
  "integrations.saving": "Enregistrement…",
  "integrations.test": "Tester la connexion : envoie à {hosts}",
  "integrations.saveFirst": "Enregistrez {variable} pour la tester.",
  "integrations.testing": "Test…",
  "integrations.board": "Synchronisation du board",
  "integrations.board.none": "{trackers}. Aucun connecté.",
  "integrations.board.answered": "{name} a répondu {time}",
  "integrations.board.rest": "Non connectés : {trackers}",
  "integrations.board.scope":
    "Un test demande votre compte et garde son nom et l’heure. Aucune issue n’est lue ni écrite.",
  "integrations.host": "Hôte {name}",
  "integrations.hostFirst": "Enregistrez l’hôte de {name} pour le tester.",
  "integrations.mcp": "Connecteurs MCP",
  "integrations.mcp.count": "{n} enregistrés",
  "integrations.mcp.none":
    "Aucun serveur MCP n’est nommé dans les fichiers de configuration que Tervin a lus.",
  "integrations.mcp.session": "{name} : {status} dans {thread}",
  "settings.nav.notifications": "Notifications",
  "settings.nav.notifications.line": "Quand un agent vous attend, et ce que macOS laisse Tervin publier.",
  "notices.how": "Comment arrive une notification macOS",
  "notices.length": "Une commande longue dure au moins",
  "notices.length.line": "Les plus courtes se terminent sans notification, sur macOS et sur Slack.",
  "notices.seconds": "{n, plural, one {# seconde} other {# secondes}}",
  "notices.minutes": "{n, plural, one {# minute} other {# minutes}}",
  "notices.sound.approval": "Son quand un agent a besoin d’une approbation",
  "notices.sound.password": "Son quand une commande demande un mot de passe",
  "notices.sound.threadEnd": "Son quand un Thread se termine",
  "notices.sound.longCommand": "Son quand une commande longue se termine",
  "notices.sound.program": "Son quand un programme vous notifie",
  "notices.dock": "Faire rebondir l’icône du Dock",
  "notices.dock.line": "Une fois par notification, tant que Tervin est en arrière-plan.",
  "notices.quiet": "Heures calmes",
  "notices.quiet.line":
    "Les notifications macOS attendent et arrivent ensemble à la fin, sans son. Ce qui vous attend reste affiché dans Tervin. Slack n’est pas retenu.",
  "notices.quiet.from": "Début des heures calmes",
  "notices.quiet.until": "jusqu’à",
  "notices.quiet.to": "Fin des heures calmes",
  "notices.past": "Notifications passées",
  "notices.past.line":
    "Les vingt dernières de chaque type depuis l’ouverture de Tervin. La liste est seulement en mémoire, elle est donc vide à chaque lancement.",
  "notices.past.none": "Aucune notification depuis l’ouverture de Tervin.",
  "notices.past.muted": "en sourdine",
  "notices.past.gone": "Ce sur quoi portait cette notification n’est plus ouvert.",
  "notices.past.nowhere": "Cette notification ne portait sur aucun volet ni Thread.",
  "notices.past.back": "Retour aux notifications passées",
  "notices.kind.approval": "Approbation",
  "notices.kind.password": "Mot de passe",
  "notices.kind.threadEnd": "Thread",
  "notices.kind.longCommand": "Commande",
  "notices.kind.program": "Programme",
  "notices.which": "Son de notification",
  "notices.which.line":
    "Pour les types activés ci-dessus. Tervin joue lui-même tous sauf le son par défaut de macOS, et un mode Concentration ne les coupe pas. Les heures calmes, une sourdine et l’interrupteur du son dans Réglages Système les coupent tous.",
  "notices.which.default": "Par défaut de macOS",
  "notices.which.own": "Votre propre fichier",
  "notices.which.choose": "Choisir un fichier",
  "notices.which.play": "Écouter",
  "notices.volume": "Volume des notifications",
  "notices.volume.line":
    "Du volume propre à ce Mac. macOS ne donne à Tervin aucun volume pour son son par défaut.",
  "notices.mutes": "Projets en sourdine",
  "notices.mutes.line":
    "Ni bannière macOS, ni son, ni rebond depuis le dossier d’un projet ou ses worktrees Git. Ce qui vous attend reste affiché dans Tervin, et Slack suit ses propres interrupteurs. Gardé sur ce Mac, jamais dans le projet.",
  "notices.mutes.none": "Aucun projet n’est en sourdine.",
  "notices.mutes.add": "Mettre {project} en sourdine",
  "notices.mutes.remove": "Réactiver",
  "notices.mutes.removeNamed": "Réactiver {project}",
  "notifications.slack": "Slack",
  "notifications.approval": "Approbation demandée",
  "notifications.runFailed": "Run échoué",
  "notifications.gateRefused": "Gate : commande refusée",
  "notifications.threadEnd": "Thread terminé",
  "notifications.longCommand": "Commande longue terminée",
  "notifications.program": "Un programme demande à vous notifier",
  "notifications.program.local": "Le texte d’un programme reste sur ce Mac.",
  "notifications.noWebhook": "aucun webhook défini",
  "notifications.includeCommand": "Inclure le texte de la commande dans les messages Slack",
  "notifications.includeCommand.line": "Les arguments d’une commande peuvent contenir des secrets.",
  "notifications.sends": "Envoie à hooks.slack.com : {fields}",
  "notifications.log": "Journal des livraisons",
  "notifications.log.empty": "Rien n’a encore été envoyé à Slack.",
  "settings.nav.readouts": "Affichages",
  "settings.nav.readouts.line":
    "Masqués tant que vous ne les activez pas. Chacun est aussi disponible depuis la palette de commandes. Les problèmes et les décisions en attente sont toujours affichés.",
  "settings.nav.agentTools": "Outils d’agent",
  "settings.nav.agentTools.line":
    "Les agents que Tervin a trouvés sur cette machine, et les profils qui les lancent.",
  "settings.nav.advanced": "Avancé",
  "settings.nav.advanced.line":
    "Le clavier, le hook du shell, les roles, les hôtes, le Ledger, macOS, et ce qu’est cette version. L’apparence, les touches et le son des notifications sont aussi conservés dans settings.toml, dans le répertoire de configuration de Tervin.",
  "settings.other": "Réglages d’un autre terminal",
  "settings.other.line":
    "Ce sur quoi iTerm2, Terminal ou Alacritty est réglé, montré avant que vous n’en preniez quoi que ce soit.",
  "settings.other.hint":
    "Un fichier est lu quand vous appuyez sur un bouton ici, et jamais écrit. Seules les lignes cochées sont prises.",
  "settings.other.read": "Lire",
  "settings.other.readNamed": "Lire les réglages de {app}",
  "settings.other.choose": "Choisir un fichier…",
  "settings.other.chooseNamed": "Choisir un fichier de réglages de {app}",
  "settings.other.none":
    "Aucun réglage de {app} n’a été trouvé à son emplacement habituel. Vous pouvez choisir un fichier.",
  "settings.other.partly": "{path} : {problem}",
  "settings.other.settings": "Réglages de {app}",
  "settings.other.keys": "Touches de {app}",
  "settings.other.profiles": "Profils de {app}, chacun ajouté comme profil de terminal",
  "settings.other.offer": "{to}, de {from}",
  "settings.other.same": "Identique à maintenant.",
  "settings.other.twice": "Une ligne antérieure le définit.",
  "settings.other.unnamed": "Sans nom",
  "settings.other.colours": "Couleurs",
  "settings.other.itsColours": "ses couleurs",
  "settings.other.colours.note": "Prises de {app}.",
  "settings.other.colours.some": "Le fichier a {n} des 16 couleurs. Les autres sont celles de Tervin.",
  "settings.other.colours.space":
    "Certaines sont dans un autre espace colorimétrique et sont lues comme sRGB.",
  "settings.other.colours.background": "L’arrière-plan reste celui de Tervin.",
  "settings.other.profile": "Profil de terminal",
  "settings.other.profile.there": "Un profil de terminal comme celui-ci est déjà là.",
  "settings.other.profile.size":
    "Sa taille de police est {size}, et un profil de terminal en prend une entière de 9 à 24.",
  "settings.other.command": "Commande",
  "settings.other.command.note":
    "S’exécute chaque fois qu’un volet est ouvert depuis ce profil. Prise seulement avec le profil.",
  "settings.other.command.there": "Le profil est déjà là.",
  "settings.other.key.unread": "Tervin ne sait pas lire cette touche.",
  "settings.other.key.second":
    "Une autre touche pour la même action passe en premier, et Tervin en a une pour chacune.",
  "settings.other.key.chosen": "Vous avez choisi la touche de cette action dans Tervin.",
  "settings.other.key.yours": "Vous avez donné cette touche à {name} dans Tervin.",
  "settings.other.key.twice": "Une ligne antérieure a cette touche.",
  "settings.other.command.covered":
    "Une partie est couverte par le réglage Clés et mots de passe à l’écran, elle ne peut donc pas être prise sans être lue.",
  "settings.other.key.took": "À la place de la touche de Tervin pour {names}.",
  "settings.other.key.layer": "Elle prend la touche à {names}.",
  "settings.other.key.tmux": "les touches tmux, qui s’arrêtent avec elle",
  "settings.other.left": "Non pris : {n}",
  "settings.other.leftList": "Ce que Tervin ne prend pas de {app}",
  "settings.other.take": "Prendre ce qui est coché",
  "settings.other.nothing": "Rien n’est coché.",
  "settings.other.done": "Pris : {n}. Les palettes et profils de terminal sont ajoutés à côté des vôtres.",
  "settings.other.profiles.unread":
    "Vos profils de terminal n’ont pas pu être lus, aucun n’a donc été ajouté.",
  "settings.other.profiles.refused": "Les profils de terminal n’ont pas été enregistrés.",
  "settings.sets": "Jeux de réglages",
  "settings.sets.line":
    "Copies nommées de votre apparence, de vos réglages de terminal et de vos touches, entre lesquelles basculer.",
  "settings.sets.hint":
    "Chacun est aussi dans la palette de commandes. Hors d’un jeu : la quantité d’explications de Tervin, l’interrupteur Ghostty, le maintien des terminaux en cours et la mise en pause des agents, les touches que vous avez créées vous-même, et tout ce qui encadre ce qu’un programme ou un agent peut faire.",
  "settings.sets.name": "Nom",
  "settings.sets.save": "Enregistrer les réglages tels qu’ils sont maintenant",
  "settings.sets.needsName": "Donnez d’abord un nom au jeu.",
  "settings.sets.nameTaken": "Il existe déjà un jeu nommé {name}.",
  "settings.sets.full": "Tervin garde au plus {n} jeux. Supprimez-en un d’abord.",
  "settings.sets.gone": "Il n’y a plus de jeu nommé {name}.",
  "settings.sets.saved": "Enregistré sous {name}.",
  "settings.sets.none": "Aucun jeu pour l’instant.",
  "settings.sets.unread": "Les jeux n’ont pas pu être lus.",
  "settings.sets.list": "Vos jeux de réglages",
  "settings.sets.inUse": "Utilisé",
  "settings.sets.use": "Basculer",
  "settings.sets.useNamed": "Basculer vers {name}",
  "settings.sets.rename": "Renommer",
  "settings.sets.renameNamed": "Renommer {name}",
  "settings.sets.renamed": "{name} s’appelle maintenant {next}.",
  "settings.sets.delete": "Supprimer",
  "settings.sets.deleteNamed": "Supprimer {name}",
  "settings.sets.deleted": "{name} supprimé.",
  "settings.sets.same": "Rien ne diffère de {name}.",
  "settings.sets.used": "Basculé vers {name}. Réglages changés : {n}.",
  "settings.sets.history": "L’historique des changements peut remettre les réglages et les touches.",
  "settings.sets.palette": "Sa palette de terminal n’est plus là, la vôtre reste donc.",
  "settings.sets.key":
    "La touche pour {name} a été laissée telle quelle, parce que autre chose a cette touche maintenant.",
  "settings.changes.press": "Remettre les {n} changés par cet appui",
  "settings.changes.press.done": "Ce qui avait été changé ensemble a été remis : {n}.",
  "palette.settingsSet": "Utiliser les réglages {name}",
  "settings.ghostty": "Configuration Ghostty",
  "settings.ghostty.switch": "Utiliser ma configuration Ghostty",
  "settings.ghostty.hint":
    "Police, les seize couleurs du thème, curseur, scrollback en lignes, copie, atténuation et touches, lus dans les fichiers propres à Ghostty, que Tervin n’écrit jamais. Ce que vous réglez dans Tervin l’emporte.",
  "settings.ghostty.none": "Aucune configuration Ghostty n’a été trouvée.",
  "settings.ghostty.again": "La relire",
  "settings.ghostty.values": "Réglages de votre configuration Ghostty",
  "settings.ghostty.keys": "Touches de votre configuration Ghostty",
  "settings.ghostty.from": "De votre configuration Ghostty : {line} ({at})",
  "settings.ghostty.inUse": "De Ghostty",
  "settings.ghostty.otherMode": "Non utilisé : c’est pour l’autre des modes clair et sombre",
  "settings.ghostty.tervins": "Réglé dans Tervin, qui l’emporte",
  "settings.ghostty.take": "Utiliser celui de Ghostty",
  "settings.ghostty.takeNamed": "Utiliser la valeur de Ghostty pour {name}",
  "settings.ghostty.took": "À la place de la touche de Tervin pour {names}",
  "settings.ghostty.unused": "Lignes que Tervin n’utilise pas : {n}",
  "settings.ghostty.unusedList": "Lignes de votre configuration Ghostty que Tervin n’utilise pas",
  "settings.ghostty.keyTaken":
    "Votre configuration Ghostty utilise cette touche pour {name}. Enregistrez-en une ici pour la récupérer.",
  "settings.theme": "Thème",
  "settings.theme.line": "S’applique à la fenêtre autour du terminal.",
  "settings.theme.system": "Système",
  "settings.theme.dark": "Sombre",
  "settings.theme.light": "Clair",
  "settings.theme.unreadable":
    "Cette machine n’a pas répondu quand Tervin a demandé son apparence, Système est donc sombre.",
  "settings.terminalColours": "Couleurs du terminal",
  "settings.terminalColours.line": "Le terminal garde sa propre palette.",
  "settings.terminalColours.follow": "Suivre le thème",
  "settings.terminalColours.dark": "Toujours sombre",
  "settings.on": "Activé",
  "settings.off": "Désactivé",
  "settings.rules.title": "Vos règles",
  "settings.rules.readOnly":
    "Les règles que vous ajoutez ici refusent une commande chaque fois qu’elle est soumise à Tervin Rules : par un agent que Tervin contrôle, une étape de workflow, un déclencheur ou tervin ctl. Les règles intégrées sont fournies avec Tervin et ne peuvent pas être supprimées ; une règle qui demande peut être désactivée.",
  "settings.rules.none": "Aucune règle n’est configurée.",
  "settings.rules.readAsGit": "et toute écriture que Tervin lit comme la même commande git",
  "settings.rules.whose.builtIn": "Intégrée",
  "settings.rules.whose.yours": "À vous",
  "settings.rules.whose.project": "Projet {name}",
  "settings.rules.try.title": "Essayer une commande",
  "settings.rules.try.line":
    "Ce que Tervin Rules répondrait si vous l’exécutiez ici. Rien ne s’exécute, n’est retenu ni enregistré. Un agent demande la même chose avec tervin ctl try-command.",
  "settings.rules.try.field": "Commande à essayer",
  "settings.rules.try.go": "Essayer",
  "settings.rules.try.allow": "S’exécuterait",
  "settings.rules.try.ask": "Vous serait demandée",
  "settings.rules.try.deny": "Serait refusée",
  "settings.rules.try.rule": "Décidé par la règle « {name} ».",
  "settings.rules.try.check": "Demandé par le contrôle de Tervin {check}.",
  "settings.rules.try.risk": "Tervin lit cette ligne comme un risque {level}.",
  "settings.rules.try.expansion": "Les règles l’ont lue comme : {line}",
  "settings.rules.project.title": ".tervin/policy.yaml",
  "settings.rules.project.absent":
    "Absent de ce projet. Tervin ne l’écrit jamais. Un fichier commité ici peut ajouter des règles qui refusent ou demandent ; une règle qui autorise exige votre approbation du fichier.",
  "settings.rules.project.unusable": "Aucune de ses règles n’est en vigueur : {reason}",
  "settings.rules.project.inForce":
    "Ses règles qui refusent ou demandent sont en vigueur dans ce projet. Une règle qui autorise n’est en vigueur que tant que vous avez approuvé ces octets exacts ; toute modification du fichier abandonne l’approbation.",
  "settings.rules.project.needsApproval":
    "Il contient {count, plural, one {# règle qui autorise} other {# règles qui autorisent}} sans demander. Elles ne sont pas en vigueur. Lisez le fichier ci-dessous ; l’approuver n’approuve que ces octets.",
  "settings.rules.project.approved":
    "Vous avez approuvé ces octets, ses règles qui autorisent sont donc en vigueur ici.",
  "settings.rules.project.approve": "Approuver ce fichier",
  "settings.rules.project.withdraw": "Retirer l’approbation",
  "settings.rules.remove": "Supprimer",
  "settings.rules.add": "Ajouter une règle de refus",
  "settings.rules.form.name": "Nom de la règle",
  "settings.rules.form.match": "Correspond à",
  "settings.rules.form.pattern": "Motif",
  "settings.rules.form.reason": "Raison donnée à l’agent",
  "settings.rules.form.reasonDefault": "Correspond à la règle « name ».",
  "settings.rules.form.effect":
    "Toujours refuser. Les règles ajoutées ici ne font que refuser ; demander et autoriser ne s’ajoutent pas depuis la fenêtre dans cette version.",
  "settings.rules.kind.prefix": "Commence par",
  "settings.rules.kind.exact": "Exact",
  "settings.rules.kind.program": "Programme",
  "settings.rules.kind.regex": "Regex",
  "settings.rules.contract":
    "Un changement ici décide de ce qui est demandé après qu’il est fait ; une demande qui vous attend déjà reste la vôtre à répondre, sauf qu’en approuver une qu’une règle de refus couvre désormais la refuse. Un autre Tervin déjà ouvert lit le changement à son prochain démarrage.",
  "settings.rules.category.deleting": "Suppression de fichiers",
  "settings.rules.category.deleting.line":
    "rm avec -r ou -f, find -delete et git clean, dans le projet ou hors de lui.",
  "settings.rules.category.git": "Push forcé ou reset hard",
  "settings.rules.category.git.line":
    "Chaque git push, parce que la commande ne dit pas toujours ce qu’elle écrase, et git reset --hard.",
  "settings.rules.category.installing": "Installation de paquets",
  "settings.rules.category.installing.line":
    "npm install, pip install, brew install et les commandes du même genre.",
  "settings.rules.category.publishing": "Publication de paquets",
  "settings.rules.category.publishing.line":
    "npm publish, cargo publish, docker push et les commandes du même genre.",
  "settings.rules.category.sudo": "Commandes utilisant sudo",
  "settings.rules.category.sudo.line": "sudo et doas, quand la commande qu’ils exécutent est sur la ligne.",
  "settings.rules.category.ssh": "Modification de clés SSH",
  "settings.rules.category.ssh.line": "ssh-keygen et ssh-add.",
  "settings.rules.category.network": "Requêtes réseau",
  "settings.rules.category.network.line":
    "curl, wget, ssh, scp et les commandes du même genre, vers tout hôte.",
  "settings.rules.category.some": "Certaines d’entre elles sont désactivées ci-dessous.",
  "settings.rules.switch": "Demander pour {name}",
  "settings.rules.off.title": "Cesser de demander pour ceci ?",
  "settings.rules.off.warning":
    "Tervin laissera ceux-ci s’exécuter sans vous demander : {names}. Cela comprend un agent, une étape de workflow, un déclencheur et tervin ctl. Ce qu’ils modifient peut être impossible à annuler.",
  "settings.rules.off.rest":
    "Les règles qui refusent refusent toujours, et Tervin demande toujours pour tout autre élément qu’il juge risqué sur la même ligne. Vous pouvez réactiver ceci ici.",
  "settings.rules.off.keep": "Continuer à demander",
  "settings.rules.off.confirm": "Cesser de demander",
  "settings.rules.unread":
    "Tervin n’a pas pu lire ses règles, aucune n’est donc listée. Le moteur applique toujours sa propre copie. {reason}",
  "settings.rules.effect.allow": "Autoriser",
  "settings.rules.effect.ask": "Demander à chaque fois",
  "settings.rules.effect.classified": "Demander sauf si vous l’avez approuvée",
  "settings.rules.effect.deny": "Toujours refuser",
  "settings.rules.disabled": "Désactivée",
  "settings.observed.title": "Agents démarrés hors de Tervin",
  "settings.observed.line":
    "Observés seulement. Tervin enregistre leurs commandes mais ne peut ni les mettre en pause ni les arrêter, ces règles ne s’appliquent donc pas.",
  "settings.readout.tokens": "Consommation de tokens",
  "settings.readout.tokens.line": "Affichée dans l’en-tête du volet de l’agent auquel elle appartient.",
  "settings.readout.cost": "Coût",
  "settings.readout.cost.line":
    "Afficher l’argent déclaré par un runtime dans l’affichage du terminal. Utilisation montre aussi des estimations datées pour les relevés de tokens admissibles.",
  "settings.readout.load": "Charge de la machine",
  "settings.readout.versions": "Versions des outils",
  "settings.readout.python": "Environnement Python",
  "settings.readout.python.line":
    "À côté de la branche de chaque volet : l’environnement virtuel ou conda que son shell a activé.",
  "settings.readout.node": "Version de Node",
  "settings.readout.node.line":
    "À côté de la branche de chaque volet : la version, dans le dossier, du node que son shell démarrerait. Tervin n’exécute aucun programme pour cela, un node dont le dossier ne nomme aucune version n’affiche donc rien.",
  "settings.readout.kube": "Contexte Kubernetes",
  "settings.readout.kube.line":
    "À côté de la branche de chaque volet : le contexte actuel dans le fichier que son shell donne à kubectl. Tervin n’ouvre ce fichier que pour ce nom.",
  "settings.tools.unread": "Tervin n’a pas pu vérifier quels outils d’agent sont installés. {reason}",
  "settings.tools.checking": "Vérification des outils d’agent installés.",
  "settings.tools.none": "Tervin ne connaît aucun outil d’agent à chercher.",
  "settings.hostPlugins.reading": "Demande à claude, codex et muse de leurs plugins.",
  "settings.hostPlugins.unknotPane": "Un hôte démarré dans un volet ne porte aucun TERVIN_AGENT.",
  "settings.hostPlugins.unread": "Tervin n’a pas pu demander aux hôtes leurs plugins. {reason}",
  "settings.hostPlugins.readAt": "Plugins, tels que chaque hôte les a listés à {time}.",
  "settings.hostPlugins.notInstalled": "{binary} n’a pas été trouvé dans le PATH de connexion.",
  "settings.hostPlugins.unproven": "Impossible de dire si {binary} est installé : {reason}",
  "settings.hostPlugins.failed": "`{command}` a échoué : {reason}",
  "settings.hostPlugins.timedOut": "`{command}` n’a pas répondu en 10 s.",
  "settings.hostPlugins.noPlugins": "{binary} ne signale aucun plugin.",
  "settings.hostPlugins.cell": "{host} {version}",
  "settings.hostPlugins.cellDisabled": "{host} {version}, désactivé",
  "settings.hostPlugins.from": " de {marketplace}",
  "settings.hostPlugins.skills": "Skills de {host} : {names}",
  "settings.hostPlugins.family": ", lu comme {family}",
  "settings.hostPlugins.codexRemote":
    "Codex est interrogé sans son catalogue distant, ce qui peut prendre des minutes : un plugin qu’il garde chez OpenAI n’est pas listé.",
  "settings.hostPlugins.museSkills": "Skills de Muse dans ce projet : {names}",
  "settings.hostPlugins.museSkillsNone": "Muse ne liste aucune skill dans ce projet.",
  "settings.hostPlugins.museSaid": "Muse dit : {said}",
  "settings.hostPlugins.held": "Muse retient ceci tant que vous ne l’avez pas approuvé.",
  "settings.hostPlugins.activate": "Activer sur Muse",
  "settings.hostPlugins.museMarketplaces":
    "Muse n’a pas dit quelles places de marché il a, aucune installation dessus n’est donc proposée.",
  "settings.hostPlugins.museTrust":
    "Muse retient les hooks et serveurs MCP du plugin tant que vous ne les avez pas approuvés ; Tervin les liste d’abord ici.",
  "settings.hostPlugins.museActivate":
    "Chaque ligne d’approbation laisse Muse exécuter l’une des choses listées ci-dessus. La ligne précédente arrête l’exécution si cela a changé depuis.",
  "settings.hostPlugins.disabled": "Désactivé",
  "settings.hostPlugins.install": "Installer sur {host}",
  "settings.hostPlugins.consent":
    "Exécuter tape ces lignes dans le volet qui a le focus une par une, et chacune est d’abord soumise à Tervin Rules. Rien n’est envoyé tant que vous n’appuyez pas sur Exécuter.",
  "settings.hostPlugins.codexTrust":
    "Codex garde les hooks du plugin non approuvés tant que vous ne les avez pas approuvés dans codex ; Tervin ne saute jamais cette étape.",
  "settings.hostPlugins.run": "Exécuter",
  "settings.hostPlugins.cancel": "Annuler",
  "settings.hostPlugins.noPane": "Il n’y a aucun volet où exécuter ceci.",
  "settings.diagnostics": "Diagnostic",
  "settings.diagnostics.line": "Journaux, démon, index des chemins et versions des outils.",
  "settings.diagnostics.open": "Ouvrir Diagnostic",
  "settings.skills": "Skills du projet",
  "settings.skills.none":
    "Tervin n’écrit dans .tervin/skills/ que lorsque vous promouvez une note approuvée en skill dans Diagnostic, et il n’y en a aucune dans ce projet.",
  "settings.skills.some":
    "{n, plural, one {# skill} other {# skills}} dans .tervin/skills/ : {names}. Tervin n’en ajoute une que lorsque vous promouvez une note approuvée.",
  "settings.skills.reading": "Lecture de .tervin/skills/…",
  "settings.skills.open": "Ouvrir Diagnostic",
  "settings.warden": "Warden",
  "settings.warden.reading": "Recherche de la CLI Warden…",
  "settings.warden.line": "CLI {cli} · stockage {store}",
  "settings.warden.notFound": "Introuvable",
  "settings.warden.check": "Vérifier la version",
  "settings.decisions": "Historique des décisions",
  "settings.decisions.line":
    "Chaque Autoriser une fois, Refuser et commande observée, avec la vérification du sceau et l’export.",
  "settings.decisions.open": "Ouvrir dans Historique",
  "settings.field.scope": "Portée",
  "settings.field.scrollbackLinesPerPane": "Lignes de scrollback par volet",
  "settings.field.settings": "Réglages",
  "template.newBranch": "Le nom de la nouvelle branche. Elle ne doit pas encore exister.",
  "template.base": "La branche de départ. Vide désigne le commit extrait maintenant.",
  "template.pickFolder": "Choisir un dossier…",
  "template.worktree.makes": "Ouvrir crée un worktree Git à",
  "template.worktree.on": "sur la nouvelle branche",
  "template.worktree.from": "à partir de",
  "template.worktree.head": "le commit extrait maintenant",
  "template.worktree.stays": "Tervin ne le supprime jamais.",
  "template.worktree.leftUnopened":
    "Le worktree à {path} a été créé et est toujours là. Rien n’y a été ouvert et aucune commande n’a été exécutée, parce que sa revue a été fermée ou que le projet a changé avant.",
  "template.worktree.elsewhere":
    "Aucune commande n’a été exécutée. Dans le nouveau worktree, {path} mène à un autre dossier que celui que vous avez vu. Chaque commande est proposée dans son terminal.",
  "template.offered": "Non exécutée. Elle est proposée dans son terminal, et vous appuyez sur Return.",
  "template.noShell": "Son shell n’a pas démarré.",
  "template.worktree.dirs":
    "Un volet dont le dossier n’est pas dans ce commit s’ouvre à la racine du worktree.",
  "template.asksFirst":
    "Cette disposition demande avant de s’ouvrir. Avec vos réponses, tout ce qu’elle ouvrirait et exécuterait est d’abord montré ici.",
  "template.startsNothing": "Aucune commande n’est démarrée.",
  "template.starts":
    "Chaque commande ci-dessus, sauf indication contraire, est exécutée dans son propre terminal, après que Tervin Rules l’a lue. Un onglet qui s’ouvre derrière un autre démarre ses commandes quand vous y allez pour la première fois.",
  "template.open": "Ouvrir",
  "template.openAndStart": "Ouvrir et exécuter {n, plural, one {# commande} other {# commandes}}",
  "template.review": "Examiner",
  "template.back": "Retour",
  "template.cancel": "Annuler",
  "template.window": "Fenêtre {n}",
  "template.windows": "{n} fenêtres",
  "template.asks": "demande {names}",
  "template.in": "dans",
  "template.runs": "Ouvre",
  "template.notStarted": "{command} n’a pas été exécutée dans {title}. {reason}",
  "template.chosenGone":
    "La disposition qu’ouvre Nouvel onglet n’existe plus, ceci est donc un terminal. Réglages, Apparence dit ce qu’ouvre Nouvel onglet.",
  "template.opensIn": "S’ouvre dans",
  "template.opensIn.saved": "Les mêmes dossiers",
  "template.opensIn.folder": "Un dossier que vous choisissez",
  "template.opensIn.worktree": "Un nouveau worktree Git",
  "template.kind.text": "Demander un texte",
  "template.kind.folder": "Demander un dossier",
  "template.kind.branch": "Demander une branche",
  "template.kind.host": "Demander un hôte",
  "template.kind.none": "Pas une question",
  "template.everyWindow": "Toutes les fenêtres, pas seulement celle-ci",
  "template.editorHint":
    "Écrivez {example} dans une commande pour qu’on vous le demande. Une disposition qui demande vous montre chaque commande avec vos réponses, et les exécute quand vous appuyez sur Ouvrir.",
  "commandFile.title": "Exécuter ce fichier ?",
  "commandFile.where": "Fichier",
  "commandFile.target": "Mène à",
  "commandFile.internet": "macOS a marqué ce fichier comme venant d’internet.",
  "commandFile.internetFrom": "macOS a marqué ce fichier comme venant d’internet, apporté par {app}.",
  "commandFile.hiddenText":
    "Le texte contient des caractères qui ne dessinent rien ou changent l’ordre de lecture ({marks}). Chacun est nommé là où il se trouve.",
  "commandFile.hiddenName":
    "Le chemin du fichier contient des caractères qui ne dessinent rien ou changent l’ordre de lecture ({marks}), il n’est donc pas exécuté d’ici.",
  "commandFile.what": "Exécuter ouvre un nouvel onglet dans {cwd} et soumet",
  "commandFile.run": "Exécuter",
  "commandFile.cancel": "Annuler",
  "commandFile.close": "Fermer",
  "commandFile.notRun": "{path} n’a pas été exécuté. {reason}",
  "commandFile.tabEnded": "Le shell du nouvel onglet s’est terminé avant.",
  "commandFile.remote":
    "Votre profil de terminal par défaut ouvre un shell sur une autre machine, et le fichier est sur celle-ci.",
  "commandFile.denied": "Une demande sur ce qu’il contient n’a pas été approuvée.",
  "commandFile.typed": "Son nouvel onglet n’avait plus d’invite vide.",
  "commandFile.noPrompt":
    "Le shell du nouvel onglet n’a montré aucune invite vide en 20 secondes. Il demande peut-être quelque chose, ou contient une ligne que vous avez commencée.",
  "settings.app.editor": "Ouvrir les fichiers dans",
  "settings.app.editor.line":
    "Là où un appui sur le chemin d’un fichier dans un volet l’ouvre, à la ligne que nomme la sortie, et à la colonne quand l’éditeur en accepte une.",
  "settings.app.editor.panel": "Le panneau de fichiers de Tervin",
  "settings.app.editor.own": "Ma propre commande",
  "settings.app.editor.missing":
    "Aucun programme ouvrant des fichiers n’a été trouvé pour : {names}. Une app peut être installée sans son outil en ligne de commande.",
  "settings.app.editor.unproven": "N’ont pas pu être vérifiés : {names}. {reason}",
  "settings.app.editor.gone":
    "{name} est choisi et aucun programme ouvrant des fichiers n’a été trouvé pour lui, les fichiers s’ouvrent donc dans le panneau de fichiers de Tervin.",
  "settings.app.editor.command": "Votre commande",
  "settings.app.editor.command.line":
    "Un programme et ses arguments, démarrés directement et jamais par un shell. Écrivez {file}, {line} et {column} là où ils vont ; sans {file}, le fichier est le dernier argument.",
  "settings.app.editor.save": "Utiliser cette commande",
  "settings.app.web": "Ouvrir les adresses web dans",
  "settings.app.web.line":
    "Choisissez une app pour un site : github.com, *.example.com pour tout site en dessous, ou github.com/acme pour une partie. La règle la plus précise l’emporte. Sans règle, votre navigateur par défaut l’ouvre.",
  "settings.app.web.site": "Site",
  "settings.app.web.add": "Choisir une app…",
  "settings.app.web.opens": "S’ouvre dans {name}.",
  "settings.app.web.gone":
    "{name} n’est plus à {app}. Un appui sur une adresse le dit et propose votre navigateur par défaut.",
  "settings.app.web.remove": "Supprimer",
  "settings.app.web.removeWhat": "Supprimer la règle pour {site}",
  "link.layout.unreadable":
    "Un lien a nommé une disposition enregistrée qui n’a pas pu être lue. Rien n’a été ouvert.",
  "link.busy":
    "Un lien n’a pas été ouvert, parce qu’autre chose était ouvert. Fermez-le et réutilisez le lien.",
  "settings.app.login": "Démarrer à l’ouverture de session",
  "settings.app.login.line":
    "macOS ouvre Tervin quand vous ouvrez une session. Désactivé tant que vous ne l’activez pas.",
  "settings.app.dock.stored": "Le masquage est enregistré, et le prochain démarrage le réessaie.",
  "settings.app.dock.keep": "Garder l’icône",
  "settings.app.icon": "Icône de l’app",
  "settings.app.icon.line":
    "L’icône du Dock pendant que Tervin s’exécute. Le Finder, et le Dock quand Tervin est fermé, gardent l’icône standard, car elle fait partie de l’app signée.",
  "settings.app.icon.standard": "Standard",
  "settings.app.icon.light": "Clair",
  "settings.app.icon.grey": "Gris",
  "settings.app.icon.mono": "Noir et blanc",
  "settings.app.dock": "Masquer l’icône du Dock",
  "settings.app.dock.line":
    "Tervin quitte le Dock et le sélecteur d’apps, et ses menus quittent la barre des menus. Son élément de barre des menus ramène la fenêtre, et rouvrir Tervin depuis le Finder ou Spotlight aussi.",
  "pane.link.openInEditor": "Ouvrir dans mon éditeur",
  "settings.search": "Rechercher dans les réglages",
  "settings.search.results": "Réglages trouvés",
  "settings.search.none":
    "Aucun réglage ne correspond. Les noms et les explications de cette page ont été cherchés.",
  "settings.search.one": "1 réglage. Return l’ouvre.",
  "settings.search.count": "{count} réglages. Return ouvre le premier.",
  "settings.field.terminalFont": "Police du terminal",
  "settings.field.terminalFontSize": "Taille de police du terminal",
  "settings.field.terminalLineHeight": "Hauteur de ligne du terminal",
  "settings.label.accessibility": "Accessibilité",
  "settings.label.adapters": "Adaptateurs",
  "settings.label.addAModelEndpoint": "Ajouter un endpoint de modèle",
  "settings.label.addAnAcpAgent": "Ajouter un agent ACP",
  "settings.label.agentProfiles": "Profils d’agent",
  "settings.label.keepRunning": "Continuer à fonctionner à la fermeture de Tervin",
  "settings.label.secretAddress": "Secrets par une adresse locale",
  "settings.label.mcpFile": "Serveurs MCP pour les agents ACP",
  "settings.label.routingRules": "Vos règles de routage",
  "settings.label.aliasesAndFunctions": "Alias et fonctions",
  "settings.label.allowExternalControl": "Autoriser le contrôle externe",
  "settings.label.audibleBell": "Cloche sonore",
  "settings.label.auditLog": "Journal d’audit",
  "settings.label.blinkingCursor": "Curseur clignotant",
  "settings.label.bypasspermissions": "bypassPermissions",
  "settings.label.chrome": "Chrome",
  "settings.label.clipboardWritesFromPrograms": "Écritures dans le presse-papiers par des programmes",
  "settings.label.completion": "Complétion",
  "settings.label.copyOnSelect": "Copier à la sélection",
  "settings.label.cursor": "Curseur",
  "settings.label.discoveredRuntimes": "Runtimes découverts",
  "settings.label.lookAgain": "Regarder à nouveau",
  "settings.lookAgain.why":
    "La découverte s’est exécutée à l’ouverture de cette fenêtre. Un agent démarré depuis n’est pas encore dans cette liste.",
  "settings.lookAgain.busy": "Recherche…",
  "settings.lookAgain.found":
    "Regardé à nouveau : {observed} trouvés, {absent} introuvables, {unproven} n’ont pas pu être vérifiés. {names}",
  "settings.label.externalControl": "Contrôle externe",
  "settings.label.agentTeams": "Ouvrir les équipes d’agents de Claude en divisions",
  "settings.label.ctlMode": "À qui répond le contrôle externe",
  "settings.ctlMode.spawned": "Les programmes démarrés dans un volet Tervin",
  "settings.ctlMode.sameUser": "Tout programme s’exécutant en votre nom",
  "settings.label.flagCompletionFromHelp": "Complétion des options depuis --help",
  "settings.label.followTheSystemLight": "Suivre le réglage clair/sombre du système",
  "settings.label.foundOnThisMachine": "Trouvés sur cette machine",
  "settings.label.globalHotkey": "Raccourci global",
  "settings.label.quickTerminalHotkey": "Terminal rapide",
  "settings.label.howMuchTervinExplains": "Combien Tervin explique",
  "settings.label.editorVim": "Touches Vim dans l’éditeur de fichiers",
  "settings.label.fileAutosave": "Enregistrer les fichiers tout seuls",
  "settings.label.formatOnSave": "Formater à l’enregistrement",
  "settings.label.jumpToTheBottom": "Sauter en bas quand vous tapez",
  "settings.label.keyboard": "Clavier",
  "settings.label.keyboardHintBar": "Barre d’aide clavier",
  "settings.label.layout": "Disposition",
  "settings.label.ligaturesInTheInterface": "Ligatures dans l’interface",
  "settings.label.emojiWidths": "Largeurs des emojis",
  "settings.label.localFirst": "Local d’abord",
  "settings.label.mcpServer": "Serveur MCP",
  "settings.label.knowledge": "Connaissances du projet par MCP",
  "settings.label.serveKnowledge": "Laisser les agents proposer et lire des notes de projet",
  "settings.label.passages": "Fichiers du projet par MCP",
  "settings.label.servePassages":
    "Laisser les agents chercher dans les fichiers d’un projet et lire les lignes trouvées",
  "settings.label.mcpServers": "Serveurs MCP",
  "settings.label.orphanBindings": "Changements sur des actions disparues",
  "settings.label.paneSupervisor": "Superviseur de volets",
  "settings.label.pasteHistory": "Historique de collage",
  "settings.label.policyRules": "Règles de politique",
  "settings.label.projectInstructions": "Ce que ce projet dit déjà aux agents",
  "settings.label.promptEditing": "Édition du prompt",
  "settings.label.reopenLastSession": "Rouvrir la dernière session",
  "settings.label.retentionWindow": "Durée de conservation",
  "settings.label.runHelp": "Exécuter la commande avec --help quand le shell ne propose rien",
  "settings.label.sealCheck": "Contrôle du sceau",
  "settings.label.serveTheLedgerOver": "Servir le Ledger par MCP",
  "settings.label.shellIntegration": "Intégration au shell",
  "settings.label.show": "Afficher",
  "settings.label.signature": "Signature",
  "settings.label.terminalFont": "Police du terminal",
  "settings.label.terminalPalette": "Palette du terminal",
  "settings.label.terminalProfiles": "Profils de terminal",
  "settings.label.terminalRenderer": "Moteur de rendu du terminal",
  "settings.label.translucency": "Opacité de la fenêtre et flou de l’arrière-plan · non proposés",
  "settings.label.unclassified": "Messages que Tervin n’a pas pu classer",
  "settings.label.visualBell": "Cloche visuelle",
  "settings.label.whatThisTabReports": "Ce que déclare cet onglet",
  "settings.label.yourBindings": "Vos raccourcis",
  "settings.placeholder.acpCommand": "gemini --acp",
  "settings.placeholder.endpointUrl": "http://127.0.0.1:1234",
  "settings.placeholder.keyVariable": "OPENAI_API_KEY",
  "settings.placeholder.name": "Nom",
  "settings.placeholder.work": "~/work",
  "settings.placeholder.workspace": "espace de travail",
  "settings.placeholder.workspaceFont": "police de l’espace de travail",
  "settings.placeholder.yourLoginShell": "votre shell de connexion",
  "settings.title.tervinGates": "Ce runtime demande à Tervin avant d’agir, Tervin Rules décide donc.",
  "triggers.field.commandToRun": "Commande à exécuter",
  "triggers.field.pattern": "Motif",
  "triggers.field.promptForTheThread": "Prompt pour le Thread",
  "triggers.field.sampleOutput": "Exemple de sortie",
  "triggers.field.triggerName": "Nom du déclencheur",
  "triggers.label.thisProjectSOwn": "Déclencheurs propres à ce projet",
  "triggers.label.yourTriggers": "Vos déclencheurs",
  "triggers.placeholder.command": "cargo check --message-format short",
  "triggers.placeholder.prompt": "Ce build a échoué. Trouvez pourquoi.",
  "triggers.placeholder.sample": "error[E0308]: mismatched types",
  "triggers.title.offInFile": "Le fichier commité a désactivé ce déclencheur.",
  "settings.section.appearance": "Combien Tervin s’explique, et à quoi il ressemble en le faisant.",
  "settings.section.keys":
    "Le raccourci en vigueur pour chaque action, et ceux que le terminal garde pour lui.",
  "settings.section.shell":
    "Le hook qui transforme ce que vous tapez en Blocks, et les shells d’ici qui le portent.",
  "settings.label.variables": "Jeux de variables",
  "settings.section.variables":
    "Jeux de variables nommés avec lesquels ouvrir un onglet de terminal, les secrets dans votre Trousseau.",
  "settings.variables.hint":
    "Ouvrez-en un d’ici ou depuis la palette de commandes. Il démarre ce que démarre Nouveau terminal, votre profil de terminal par défaut, avec le jeu. Un volet que vous en divisez ne reçoit pas le jeu.",
  "settings.variables.whoReads":
    "Chaque programme que vous exécutez dans cet onglet peut tous les lire, les secrets aussi, et vos autres programmes peuvent les consulter pendant qu’il s’exécute. Une commande qui en affiche un le met dans la sortie du volet, que Tervin enregistre. Les variables sont conservées dans variables.toml à mesure que vous les tapez. Un secret est conservé dans votre Trousseau et n’est plus jamais affiché.",
  "settings.variables.new": "Nouveau jeu",
  "settings.variables.name": "Nom",
  "settings.variables.plain":
    "Variables, NAME=value sur chaque ligne. Pas pour les mots de passe : elles sont dans un fichier",
  "settings.variables.line": "La ligne {n} n’est pas de la forme NAME=value.",
  "settings.variables.twice": "La ligne {n} nomme une variable déjà présente.",
  "settings.variables.secret": "Nom de variable du secret",
  "settings.variables.secretName": "{name} (secret)",
  "settings.variables.value": "Valeur",
  "settings.variables.replace": "Nouvelle valeur, ou vide pour garder celle qu’il a",
  "settings.variables.addSecret": "Ajouter un secret",
  "settings.variables.takeOut": "Retirer",
  "settings.variables.save": "Enregistrer",
  "settings.variables.cancel": "Annuler",
  "settings.variables.open": "Ouvrir un onglet",
  "settings.variables.open.named": "Ouvrir un onglet avec {name}",
  "settings.variables.edit": "Modifier",
  "settings.variables.edit.named": "Modifier {name}",
  "settings.variables.delete": "Supprimer",
  "settings.variables.delete.named": "Supprimer {name} et ses secrets",
  "settings.section.terminals": "Une façon enregistrée d’ouvrir un terminal : un shell, un hôte SSH ou tmux.",
  "settings.section.ledger":
    "Ce qu’atteint l’élagage au démarrage, ce qu’un contrôle du sceau peut vous dire, et où une trace peut être copiée.",
  "settings.section.agents":
    "Trouvés sur cette machine au lancement plutôt que configurés à la main, et tout ce qui parle ACP peut être ajouté sans nouvelle version.",
  "launch.skills.named": "nommée dans le prompt ; l’hôte la charge, Tervin n’envoie aucun de ses fichiers",
  "thread.skills.toggle": "Skills",
  "thread.skills.reading": "Lecture des répertoires de skills…",
  "thread.skills.unread": "Les répertoires de skills n’ont pas pu être lus : {reason}",
  "thread.skills.unconfirmed":
    "Tervin n’a pas confirmé d’où cet hôte charge les skills, il n’en revendique donc aucune.",
  "thread.skills.outside":
    "Les dossiers de skills du projet ont été lus dans {project}, pas dans le dossier de ce Thread, seules les vôtres sont donc comparées ici.",
  "thread.skills.none": "Aucune skill trouvée là où cet hôte est documenté pour chercher.",
  "thread.skills.found": "trouvée sur le disque dans {dirs}",
  "thread.skills.reported": "déclarée par l’hôte, et trouvée sur le disque dans {dirs}",
  "thread.skills.reportedMany":
    "déclarée par l’hôte par son nom ; {n} dossiers portent ce nom, et il n’a pas dit lequel",
  "thread.skills.reportedOnly": "déclarée par l’hôte, introuvable sur le disque",
  "thread.skills.elsewhere": "pas dans un répertoire que cet hôte lit",
  "settings.nav.agentSkills": "Skills",
  "settings.section.agentSkills":
    "Dossiers de skills trouvés là où chaque hôte est documenté pour chercher, lus et jamais exécutés.",
  "settings.agentSkills.hint":
    "Chaque ligne nomme le répertoire où elle a été trouvée et les hôtes documentés pour lire ce répertoire. Trouvée là ne veut pas dire chargée : demandez à l’hôte laquelle il a utilisée.",
  "settings.agentSkills.reading": "Lecture des répertoires de skills…",
  "settings.agentSkills.asWritten": "Son dossier et son frontmatter, tels qu’écrits",
  "settings.agentSkills.unread": "Les répertoires de skills n’ont pas pu être lus : {reason}",
  "settings.agentSkills.user": "Les vôtres, dans ~/{dir}",
  "settings.agentSkills.project": "Celles de ce projet, dans {dir}",
  "settings.agentSkills.readBy": "documenté comme lu par {hosts}",
  "settings.agentSkills.readByNone": "aucun hôte confirmé par Tervin ne lit ce répertoire",
  "settings.agentSkills.projectNotOffered":
    "Non proposée sur un Role : le consentement aux skills d’un projet n’est pas construit. Un hôte peut la charger depuis le projet quoi qu’on décide ici.",
  "settings.agentSkills.scripts":
    "{n, plural, one {# script. Tervin ne l’exécute pas.} other {# scripts. Tervin n’en exécute aucun.}}",
  "settings.agentSkills.other": "Une autre skill nommée {name} est dans {folder}.",
  "settings.agentSkills.problems": "Non listées comme skills",
  "settings.agentSkills.partial":
    "Cette liste est partielle : un répertoire ci-dessous contient plus que Tervin n’en lit, ou n’a pas pu être lu.",
  "settings.agentSkills.searched": "Cherché dans",
  "settings.agentSkills.state.absent": "pas là",
  "settings.agentSkills.state.read": "lu",
  "settings.agentSkills.state.partial": "lu en partie, au-delà de la limite de Tervin",
  "settings.agentSkills.state.unreadable": "n’a pas pu être lu : {detail}",
  "settings.agentSkills.state.inside_project":
    "dans ce projet, donc lu une seule fois, comme celui du projet",
  "settings.section.bridge":
    "Ce qui passe entre Tervin et un runtime, et ce que chaque adaptateur dit ne pas pouvoir transporter.",
  "settings.section.hosts":
    "Les connexions SSH dont Tervin a été informé, modifiées ici et ouvertes depuis ⌘K.",
  "settings.section.triggers": "Ce qui démarre sans être tapé ; chacun passe quand même par Tervin Rules.",
  "settings.section.rules": "Comment le risque est classé, ce que répond la politique, et la trace des deux.",
  "settings.section.macos": "Ce que Tervin fait nativement sur cette machine, et ce qu’il ne fait pas.",
  "settings.section.roles":
    "Ce sous quoi une Task peut être lancée, défini par projet, et ce que coûterait d’en supprimer un.",
  "settings.section.boardRules":
    "Quand une Task passe dans un statut, la faire passer dans un autre ; une règle ne lance ni ne termine jamais une Task.",
  "settings.section.routines": "À une heure les jours choisis, lancer les Tasks prêtes pour un agent.",
  "settings.section.checks":
    "Les commandes que ce projet exécute sur la branche d’une Task quand son agent a fini.",
  "settings.section.reviewers":
    "Les programmes auxquels Review peut confier un ensemble de modifications, tels que les nomme votre fichier de relecteurs, que Tervin ne fait que lire.",
  "settings.section.reviewVoice":
    "Le stockage propre à votre relecteur de code : ce qu’il a enregistré, et les règles qu’il propose à partir de vos retours.",
  "settings.changes": "Historique des changements",
  "settings.changes.line":
    "Les derniers changements de vos réglages ordinaires, et un moyen d’en remettre un.",
  "settings.changes.covers":
    "Les {n} derniers changements d’apparence, de disposition, d’affichages, de quantité d’explications de Tervin et de raccourcis clavier, gardés sur cette machine.",
  "settings.changes.leftOut":
    "Non enregistrés, et non remis depuis ici : les règles et approbations, les écritures dans le presse-papiers, l’historique de collage, la réouverture de la dernière session, les déclencheurs, les notifications, les agents et leurs permissions, le contrôle externe, les connecteurs, les tokens, les profils de terminal, vos propres raccourcis et palettes, les deux raccourcis qui approuvent une demande ou changent le mode d’un agent, et l’ouverture de l’explorateur de fichiers. Changez-les là où ils se règlent.",
  "settings.changes.none": "Aucun changement enregistré pour l’instant.",
  "settings.changes.unread":
    "L’historique des changements n’a pas pu être lu, les changements ne sont donc pas enregistrés dans cette fenêtre.",
  "settings.changes.list": "Changements récents",
  "settings.changes.fromTo": "{before} à {after}",
  "settings.changes.putBack": "Remettre",
  "settings.changes.putBackNamed": "Remettre {name} à {value}",
  "settings.changes.movedOn": "Changé de nouveau depuis. Il vaut maintenant {value}.",
  "settings.changes.done": "{name} est revenu à {value}.",
  "settings.changes.refused.movedOn":
    "{name} a de nouveau changé depuis, vers {value}. Rien n’a été modifié.",
  "settings.changes.refused.palette": "La palette {value} n’est plus installée. Rien n’a été modifié.",
  "settings.changes.refused.chord":
    "{value} exécute maintenant {rivals}. Changez d’abord ce raccourci, sous Clavier. Rien n’a été modifié.",
  "settings.changes.chord": "Raccourci : {name}",
  "settings.changes.chord.none": "aucun raccourci",
  "settings.changes.chord.default": "le raccourci par défaut ({value})",
  "settings.changes.empty": "vide",
  "settings.changes.unset": "non réglé dans Tervin",
  "settings.changes.name.gridLigatures": "Ligatures dans la grille du terminal",
  "settings.changes.name.inlineSuggestions": "Suggestions en ligne",
  "settings.changes.name.commandColours": "Couleurs des commandes",
  "settings.changes.name.hideSecrets": "Clés et mots de passe à l’écran",
  "settings.changes.name.shellSuggestions": "Suggestions à partir des complétions du shell",
  "settings.changes.name.completions": "Quand les complétions sont affichées",
  "settings.changes.name.suggestionAcceptKey": "Touche qui accepte une suggestion",
  "settings.changes.name.graphemes": "Emoji mesurés par groupe de graphèmes",
  "settings.changes.name.blocksEnabled": "Blocks",
  "settings.changes.name.wordSeparators": "Caractères qui terminent un mot",
  "settings.changes.name.optionAsMeta": "Option comme Meta",
  "settings.changes.name.tabBarPosition": "Position des onglets",
  "settings.changes.name.explorerSide": "Côté de l’explorateur de fichiers",
  "settings.changes.name.explorerShowHidden": "Fichiers cachés dans l’explorateur",
  "settings.changes.name.explorerShowIgnored": "Fichiers ignorés dans l’explorateur",
  "settings.changes.name.newButtonAction": "Ce qu’ouvrent Nouveau terminal et le bouton +",
  "settings.section.about":
    "Ce qu’est cette version, où elle garde vos données, et où elle atteint le réseau.",
  "settings.group.show": "Afficher {name}",
  "settings.group.hide": "Masquer {name}",
  "settings.group.showLabel": "Afficher",
  "settings.advanced.more": "Plus de réglages avancés",
  "settings.fold.terminal": "Police du terminal et plus",
  "settings.fold.terminal.line":
    "Palette, police et taille, curseur, scrollback, ligatures, moteur de rendu, session, historique de collage, accessibilité, disposition et édition du prompt.",
  "settings.fold.approvals": "Plus de réglages d’approbation",
  "settings.fold.approvals.line":
    "Combien Tervin explique, les écritures dans le presse-papiers par des programmes, les règles de politique et le journal d’audit.",
  "settings.group.hideLabel": "Masquer",
  "settings.retention.hint":
    "Élague au lancement les transcriptions d’agents, la sortie enregistrée et le journal d’audit ; zéro le désactive. Le Ledger est exempté : la base de données refuse de supprimer un run scellé.",
  "settings.retention.never": "N’élague jamais",
  "settings.retention.days": "{n, plural, one {# jour} other {# jours}}",
  "settings.retention.unread":
    "Tervin n’a pas pu le lire. Rien n’est supprimé par une fenêtre qu’il ne peut pas lire.",
  "settings.retention.open": "Ouvrir Historique",
  "settings.retention.route":
    "Ferme les Réglages et ouvre Historique, où la durée se règle à côté des transcriptions qu’elle élague.",
  "settings.seal.hint":
    "Nomme la première ligne en désaccord avec la précédente, ou une dernière ligne qui n’est pas la fin enregistrée. Toute altération se voit, sans signature : ce qui peut écrire dans cette base peut aussi resceller chacune de ses lignes.",
  "settings.seal.unread": "Le parcours n’a pas fini : {reason}. Rien n’a changé au sujet du sceau.",
  "settings.export.hint":
    "Aucune voie n’exporte le Ledger en entier ; une trace peut être copiée dans Runs, en Markdown ou comme déclaration in-toto non signée. Le sceau révèle les altérations, et preuve est le seul mot qui ne peut pas servir à le décrire.",
  "settings.export.control": "Exporter",
  "settings.aboutKeyboard.hint":
    "Les raccourcis en vigueur ; la section Clavier contient toutes les actions et c’est là qu’on les change.",
  "settings.signature.refused":
    "Non signé par décision. La somme de contrôle fait le travail qu’une signature ferait.",
  "settings.signature.why":
    "Un Developer ID coûte 99 $ par an, chaque version publie donc une somme de contrôle et les voies d’installation refusent un téléchargement qui ne correspond pas. SECURITY.md dit ce que cela protège et ce que cela ne protège pas.",
  "settings.newer": "Chercher une version plus récente",
  "settings.newer.hint":
    "Demande à api.github.com la dernière version de Tervin, une fois par jour tant que Tervin est ouvert et avec Vérifier maintenant. Rien sur vous, ce Mac ou cette version n’est envoyé ; GitHub voit votre adresse réseau.",
  "settings.newer.check": "Vérifier maintenant",
  "settings.newer.checking": "Vérification…",
  "settings.newer.notChecked": "Pas encore vérifié.",
  "settings.newer.newer": "Tervin {latest} est publié. Cette version dit {build}.",
  "settings.newer.same":
    "Aucune version plus récente. La dernière est {latest}, c’est ce que cette version dit être.",
  "settings.newer.ahead":
    "Aucune version plus récente. Cette version dit {build}, ce qui précède la dernière publication, {latest}.",
  "settings.newer.failed": "Impossible de vérifier. {reason}",
  "settings.newer.asked": "Demandé {time}.",
  "settings.newer.numbers":
    "Seuls les numéros de version sont comparés. Une version construite depuis les sources peut contenir un autre code que ce que dit son numéro.",
  "settings.newer.steps": "Tervin ne l’installe pas. Pour la construire, dans votre copie de Tervin :",
  "settings.newer.releases":
    "Quittez ensuite Tervin et ouvrez la nouvelle version. Les publications sont sur https://github.com/QuintinBotes/tervin/releases.",
  "settings.newer.stops":
    "Les Threads ne continuent pas quand Tervin se ferme : les agents qu’il a démarrés sur ce Mac perdent leur connexion avec lui, et un agent qui l’ignore peut continuer de tourner. Les redirections de ports, gates, sidecars, revues et runs de partenaires qu’il a démarrés sont arrêtés, et les shells de ses volets continuent, sauf si le maintien des terminaux est désactivé. Une nouvelle version peut ne pas pouvoir utiliser le processus qui les tient. Elle les nomme alors et demande avant d’en terminer.",
  "settings.localFirst.hint":
    "Tervin n’envoie comme contenu d’un tour que votre prompt et les pièces jointes que vous choisissez.",
  "settings.auditLog.hint":
    "Enregistre ce qui a été demandé, ce qui a été décidé, par qui, et ce qui s’est exécuté. Les entrées plus anciennes que la durée de l’historique sont supprimées.",
  "settings.policyRules.hint":
    "Tervin est maître des approbations, quel que soit l’agent qui agit. Une approbation est liée à l’action exacte : approuver `rm -rf build` n’approuve jamais `rm -rf /`.",
  "settings.label.boardRules": "Règles du board",
  "settings.boardRules.hint":
    "Au plus 10 déplacements par règle après un changement. Une règle qui dépasse cela se désactive d’elle-même et le dit ici.",
  "settings.label.routines": "Routines",
  "settings.routines.hint":
    "Tant que Tervin est ouvert, une routine activée lance les Tasks de ce projet prêtes pour un agent, au plus 10 par déclenchement, sans que personne appuie. Chacune peut consommer des tokens payants. Ce qui exige votre approbation vous attend.",
  "routines.unread": "Tervin n’a pas pu lire les routines de ce projet, aucune n’est donc listée. {problem}",
  "routines.unreadable": "{name} ne se déclenche jamais : sa planification n’a pas pu être lue. {why}",
  "routines.line": "{name} : à {at} le {days}, lancer les Tasks prêtes pour un agent avec {agent}.",
  "routines.name": "Nom",
  "routines.at": "Heure, sur 24 heures",
  "routines.days": "Jours",
  "routines.agent": "Agent",
  "routines.unmet": "{agent} : {why}",
  "routines.change": "Modifier",
  "routines.change.off": "Une modification est enregistrée désactivée. Réactivez-la depuis sa ligne.",
  "routines.change.named": "Modifier {name}",
  "roles.level.ask": "demande avant les changements",
  "roles.level.plan": "plan seulement",
  "settings.label.checks": "Contrôles",
  "settings.checks.hint":
    "Exécutés dans cet ordre dans le worktree d’une Task chaque fois que son agent finit, jusqu’au premier qui ne passe pas. Rules lit d’abord chaque commande, et une qui exige une approbation vous attend.",
  "settings.checks.noproject":
    "Le projet ouvert n’a pas encore été lu, ses contrôles ne peuvent donc pas l’être.",
  "settings.roleForm.instructions":
    "Composé dans le prompt de lancement auquel vous consentez ; le prompt scellé du Ledger est la trace de ce qui s’est exécuté.",
  "settings.roleForm.skillsNoneLeft": "Aucune autre skill à vous n’a été trouvée à ajouter.",
  "settings.roleForm.skillsProject":
    "Les skills d’un projet ne sont pas proposées : le consentement à leurs octets n’est pas construit.",
  "settings.roleForm.skillsLaunch":
    "Un lancement nomme chacune dans son prompt là où l’hôte est documenté pour la lire, et dit pourquoi pas là où il ne l’est pas.",
  "settings.roles.hint":
    "Ce sous quoi une Task est lancée : un nom, une tuile, une couleur d’accent et le texte qui va avec. Défini par projet, et un lancement enregistre celui que vous choisissez.",
  "settings.roleForm.hint":
    "La forme de la tuile est l’une des cinq du design et sa couleur est l’accent du Role. Elle est dessinée à côté du nom, elle n’est donc jamais la seule chose qui dit de quel Role il s’agit.",
  "settings.roles.held":
    "Tenu par {live, plural, one {# Task sur le board} other {# Tasks sur le board}} et {archived, plural, one {# Task archivée} other {# Tasks archivées}}, comptées quand cette liste a été lue.",
  "settings.roles.unassign":
    "Le supprimer le retire de {live, plural, one {# Task sur le board} other {# Tasks sur le board}} et {archived, plural, one {# Task archivée} other {# Tasks archivées}}. Chacune garde sa branche, son statut et son historique.",
  "settings.roles.unassigned":
    "{name} n’existe plus. Il a été retiré de {live, plural, one {# Task sur le board} other {# Tasks sur le board}} et {archived, plural, one {# Task archivée} other {# Tasks archivées}}.",
  "settings.roles.recount":
    "La liste disait {live} sur le board et {archived} archivées ; voici ce que la suppression a compté.",
  "settings.roles.unbound":
    "Défini avant que les Roles soient par projet, il est donc proposé dans chaque projet et des Tasks de n’importe lequel peuvent le tenir. L’enregistrer ici le lie à celui-ci.",
  "settings.clipboard.hint":
    "Un programme dans un volet peut demander le presse-papiers avec OSC 52, et par SSH ce programme est sur une autre machine. Demander nomme l’hôte et la première ligne dans le bandeau de notifications. Il n’y a volontairement aucun Autoriser ici : il couvrirait tous les volets et hôtes à la fois. Une autorisation permanente se donne pour une machine nommée, ci-dessous. L’hôte est ce que le shell a déclaré par OSC 7, une session ssh sans intégration au shell est donc retenue comme cette machine plutôt qu’elle-même.",
  "settings.label.clipboardReadsFromPrograms": "Lectures du presse-papiers par des programmes",
  "settings.clipboardReads.hint":
    "Tervin demande à chaque fois, avec la taille et non le texte. Après un non, un volet ne peut plus demander pendant une minute. Un hôte peut demander une fois que vous le laissez ; son nom est celui que donne le shell distant, et un ssh démarré par un script est manqué.",
  "settings.clipboardReads.asks": "peut demander",
  "settings.acpAgent.hint":
    "Tout agent parlant l’Agent Client Protocol obtient ici un vrai gate de permission, car il demande à Tervin avant d’agir. Donnez la commande qui le démarre en mode ACP.",
  "settings.registry.read": "Lire le registre ACP depuis cdn.agentclientprotocol.com",
  "settings.registry.reading": "Lecture du registre ACP…",
  "settings.registry.head":
    "Lu {time} depuis {url}. Publié par le projet ACP. Lire cette liste n’exécute ni ne vérifie ses entrées.",
  "settings.registry.empty": "Le registre ne liste aucun agent.",
  "settings.registry.unreadable":
    "{n, plural, one {# entrée n’a pas pu être lue, ou était trop grande, et n’est pas listée.} other {# entrées n’ont pas pu être lues, ou étaient trop grandes, et ne sont pas listées.}}",
  "settings.registry.version": "Version publiée",
  "settings.registry.choose": "Choisir {kind}",
  "settings.registry.chooseFor": "Choisir {kind} pour {name}",
  "settings.registry.noDistribution": "Le registre ne nomme aucun moyen de le démarrer.",
  "settings.registry.unknownKind": "Tervin ne sait pas lire cette distribution :",
  "settings.registry.command": "Commande publiée :",
  "settings.registry.npx":
    "Au lancement, cette commande fait récupérer {package} par npm et l’exécute avec vos privilèges. `-y` saute la confirmation propre à npm, parce que l’entrée de l’agent est le protocole. npm peut exécuter une copie déjà sur cette machine au lieu d’en récupérer une.",
  "settings.registry.uvx":
    "Au lancement, cette commande fait récupérer {package} par uv et l’exécute avec vos privilèges. uv peut exécuter une copie déjà sur cette machine au lieu d’en récupérer une.",
  "settings.registry.needsEnv":
    "Cette entrée exige des variables d’environnement que le formulaire Ajouter ne peut pas porter ; configurez-la dans agents.toml.",
  "settings.registry.notTypable":
    "La commande de cette entrée ne peut pas être tapée dans le champ de ligne de commande sans la changer ; configurez-la dans agents.toml.",
  "settings.registry.notPinned":
    "Cette entrée ne nomme pas une version d’un paquet, Tervin ne peut donc pas dire ce que sa commande exécuterait ; configurez-la dans agents.toml.",
  "settings.registry.archive": "Archive publiée :",
  "settings.registry.noArchive": "Le registre ne publie aucune archive pour cette plateforme, {platform}.",
  "settings.registry.digest": "Le SHA-256 publié par le registre :",
  "settings.registry.noDigest": "Le registre n’en a publié aucun SHA-256.",
  "settings.registry.install": "Installez-le, puis saisissez son chemin ici. Tervin ne télécharge rien.",
  "settings.modelEndpoint.hint":
    "Tout ce qui parle le dialecte OpenAI à une adresse que Tervin ne sonde pas déjà. Un modèle répond aux questions et porte le contexte d’un agent à l’autre ; il ne peut ni exécuter de commandes ni modifier de fichiers.",
  "settings.unclassified.hint":
    "Tout ce qu’un runtime a envoyé et qu’aucun adaptateur n’a pu modéliser est gardé et compté ici, pas jeté. Le message enregistré est ce que Tervin a vu, pas ce qu’il en a fait.",
  "settings.externalControl.hint":
    "Désactivé par défaut. Activé, Tervin sert un socket local pour tervin ctl (lister les volets, lire un Block, mettre du texte à une invite, demander un onglet, lister les demandes de permission retenues et en refuser une) et répond à deux verbes AppleScript, new tab et run workflow ; désactivé, il n’y a aucun socket et les deux verbes refusent en toutes lettres en nommant cet interrupteur. Le texte mis à une invite est tapé sans Return et sans caractère de contrôle. Une commande envoyée avec --submit passe par Tervin Rules comme acteur externe, vous est soumise ici si elle exige une approbation, et arrive dans le journal d’audit dans les deux cas. Les trois propriétés en lecture seule du dictionnaire (nombre de volets, racine du projet, version) répondent dans les deux cas et ne peuvent pas agir. Tout ce qui s’exécute avec votre utilisateur peut atteindre le socket tant qu’il est activé ; le choix ci-dessous décide à quels de ces programmes il répond.",
  "settings.ctlMode.spawned.why":
    "Seulement un programme démarré dans un volet Tervin, vérifié à chaque demande, new tab et run workflow compris. C’est un rétrécissement, pas une frontière : un programme s’exécutant en votre nom peut toujours taper dans un volet.",
  "settings.ctlMode.sameUser.why":
    "Tervin répond à chaque programme que vous exécutez, partout sur ce Mac, comme avant l’existence de ce choix, new tab et run workflow compris. Seuls un sidecar et les programmes qu’il démarre peuvent agir sous son nom.",
  "settings.agentTeams.why":
    "Désactivé par défaut. Activé, un claude démarré à une invite dans un nouveau volet est informé qu’il s’exécute dans tmux et reçoit le substitut de Tervin, chaque membre d’une équipe d’agents s’ouvre donc en division, quatre au plus. Vous approuvez chaque membre avant qu’il démarre, une fois chacun, quoi qu’autorisent vos règles. Tout autre appel à tmux exécute votre propre tmux. Claude Code n’ouvre des volets qu’avec les équipes d’agents activées et teammateMode réglé sur auto dans ses réglages. Tant que ceci est activé, ses images, notifications et copies sont emballées pour tmux et peuvent ne pas atteindre Tervin. Un shell sur une autre machine ou dans un conteneur n’en reçoit rien.",
  "settings.agentTeams.needs":
    "Le contrôle externe est désactivé, claude garde donc son équipe dans sa propre fenêtre tant que vous ne l’activez pas.",
  "settings.mcpServer.hint":
    "Désactivé par défaut. Activé, un agent exécutant `tervin mcp` peut lire ce qui s’est exécuté sur cette machine, ce que chaque Thread d’agent faisait en dernier, et vérifier que les sceaux du Ledger concordent toujours. Il ne fait rien sur votre machine, et il n’y a aucune voie d’un client vers un shell. Il n’envoie aucune sortie de commande, aucun contenu de fichier et aucun environnement, et chaque réponse est enregistrée dans le Ledger comme un outil externe, jamais comme vous.",
  "settings.knowledge.hint":
    "Désactivé par défaut, et seulement tant que le serveur ci-dessus est activé. Activé, un agent exécutant `tervin mcp` peut proposer une note sur son projet et lire les notes que vous avez approuvées. Il ne peut pas en approuver une par Tervin : vous le faites dans Diagnostic, et aucune note n’est montrée à un agent avant cela. Un agent lancé dans un Worktree s’exécute en votre nom et pourrait en marquer une comme approuvée dans les propres fichiers de Tervin, cette promesse tient donc contre les agents dans un Conteneur ou gVisor, tant qu’aucun montage que vous avez enregistré pour le projet n’atteint le dossier de données de Tervin. Il n’envoie aucun contenu de fichier, et chaque réponse est enregistrée dans le Ledger comme un outil externe, jamais comme vous.",
  "settings.passages.hint":
    "Désactivé par défaut, et seulement tant que les deux interrupteurs ci-dessus sont activés. Activé, un agent exécutant `tervin mcp` peut chercher dans le texte d’un projet pour lequel vous avez activé la recherche dans Diagnostic, et reçoit les lignes qu’il trouve : jusqu’à 20 passages d’un fichier à chaque fois, tels qu’ils étaient à la dernière indexation. C’est du contenu de fichiers, qui va à l’agent qui exécute le serveur, c’est donc un interrupteur à part. Désactivé, la recherche répond sans aucun texte. Chaque recherche est enregistrée dans le Ledger comme un outil externe, avec ses mots et le nombre de passages partis.",
  "settings.completions.key":
    "Tervin demande à un shell ce qui complète la ligne quand vous appuyez sur ⌘E, et à aucun autre moment. Chaque Tab est à votre shell.",
  "settings.completions.tab":
    "Tab attend jusqu’à une seconde pendant que Tervin interroge un shell qu’il démarre dans ce dossier, sans réseau. Deux réponses ou plus ouvrent le menu ; sinon votre shell reçoit le Tab. Tab de nouveau dans le menu le donne à votre shell, dont la configuration peut en savoir plus. Vos scripts de complétion s’exécutent à chaque Tab de ce type, et une fois de plus quand votre shell le reçoit.",
  "settings.completions.typing":
    "Quand vous cessez de taper à l’intérieur d’un mot, Tervin interroge un shell qu’il démarre dans ce dossier, sans réseau, et liste les réponses sous la ligne. Vos scripts de complétion s’exécutent sans appui de touche, et peuvent y exécuter des programmes. ↓ entre dans la liste et Escape la ferme ; Return exécute votre ligne sauf si vous avez marqué une rangée.",
  "settings.completions.where":
    "Tab et la saisie sont laissés tranquilles dans les programmes plein écran, aux demandes de mot de passe, sur une autre machine, et là où du texte suit le curseur ou votre shell a dessiné quelque chose sous la ligne.",
  "settings.completion.hint": "Ce que Tervin n’a pas pu demander à votre shell.",
  "settings.mcpSessions.hint":
    "Serveurs qu’une session a déclarés pendant qu’elle s’exécutait, avec l’état qu’elle a déclaré. Pas lus dans mcp.json : un serveur configuré et jamais démarré n’est pas sur le pont.",
  "settings.adapters.hint":
    "Une ligne par runtime, et la prise en charge de MCP que son adaptateur déclare : une affirmation de l’adaptateur, pas une observation.",
  "settings.bypass.refused":
    "Volontairement absent. Un moyen en un clic de désactiver tous les contrôles est incompatible avec le fait de vous dire que vos actions sont examinables.",
  "settings.bypass.why":
    "Tervin le retire de la liste des modes de tout agent, le dit dans cette session, et le refuse sous toutes les écritures : bypass-permissions, bypass_all.",
  "settings.discoveredRuntimes.hint":
    "Chaque agent que Tervin reconnaît, qu’il ait ou non un adaptateur approfondi.",
  "settings.breaker.none": "Aucun à utiliser",
  "settings.breaker.link":
    "Tervin interroge `cb` seulement là où une session de disjoncteur est ouverte, et son refus tient alors quoi qu’autorisent vos règles. Le plugin ne met `cb` dans aucun PATH : liez le bin/cb propre à circuit-breaker dans un répertoire qui y est, sinon chaque action sous une session ouverte est refusée.",
  "settings.breaker.evals":
    "Ses propres évaluations ont noté le volet du plugin pire sur trois cas sur cinq et meilleur sur aucun (écart moyen -0.147), sans nouvelle notation depuis.",
  "settings.foundAgents.hint":
    "Lus dans les alias de votre shell et les répertoires de configuration, et rien n’est adopté automatiquement.",
  "settings.agentProfiles.hint":
    "Un profil par installation ou compte, et il détermine entièrement quel compte s’exécute : les alias du shell ne s’appliquent pas, et un CLAUDE_CONFIG_DIR ambiant est effacé, jamais hérité.",
  "settings.keepRunning.hint":
    "Désactivé tant que vous ne l’activez pas. Un nouveau Thread Codex que vous démarrez dans un worktree à lui continue alors après que vous quittez Tervin, jusqu’à ce que vous le rouvriez ou qu’un jour soit passé. Tout autre Thread se termine avec Tervin, comme maintenant.",
  "settings.keepRunning.asks":
    "Tant que Tervin est fermé, il ne répond à rien : ce que l’agent demande attend, et vous est soumis quand vous ouvrez Tervin. Ce que Codex fait sans demander continue sans personne pour regarder : les commandes que son bac à sable autorise, et les outils de vos propres serveurs MCP, qui s’exécutent hors de ce bac à sable.",
  "settings.keepRunning.risk":
    "Le risque : tout programme qui s’exécute en votre nom peut être en mesure d’atteindre l’agent pendant que Tervin est fermé, et d’approuver ce qu’il demande. Les contrôles de Tervin rendent cela plus difficile et ne l’empêchent pas.",
  "settings.keepRunning.limits":
    "Tervin n’a pas été vu faire cela avec un vrai tour Codex, ni au travers d’une mise à jour d’une app installée. Un Tervin plus récent placé à l’endroit de celui-ci continue avec l’agent. Un autre dans un autre dossier ne peut ni continuer avec lui ni l’arrêter. N’en ouvrez pas un plus ancien tant qu’un agent est gardé : il peut n’être capable que de l’arrêter, ou ne pas savoir qu’il est là.",
  "settings.keepRunning.switch": "Garder {name} en cours à la fermeture de Tervin",
  "settings.keepRunning.secret":
    "Ce profil utilise un secret par une adresse locale, et cette adresse se ferme avec Tervin.",
  "settings.keepRunning.none":
    "Aucun de vos profils d’agent ne peut être gardé : seul Codex, par son app-server, le peut.",
  "settings.secretAddress.hint":
    "Laisse un agent lire un site avec un secret, sans que Tervin lui remette le secret. Chaque secret vaut pour un site. Désactivé tant que vous n’en configurez pas un ici.",
  "settings.secretAddress.route":
    "{profile} reçoit un substitut sous {name}, et une adresse sur ce Mac sous {address_env}. Les requêtes vers cette adresse vont à {host}.",
  "settings.secretAddress.profile": "Profil d’agent",
  "settings.secretAddress.name": "Variable du secret",
  "settings.secretAddress.host": "Site où il va",
  "settings.secretAddress.address": "Variable pour l’adresse",
  "settings.secretAddress.value": "Le secret lui-même",
  "settings.secretAddress.valueFor": "Le secret lui-même, pour {host}",
  "settings.secretAddress.add": "Ajouter un secret",
  "settings.secretAddress.row": "{host}, pour {profile}",
  "settings.secretAddress.last": "Dernière utilisation : {method} à {time} par {thread}. {outcome}.",
  "settings.secretAddress.noOutcome": "Aucune réponse pour l’instant",
  "settings.secretAddress.unused": "Non utilisé depuis l’ouverture de Tervin.",
  "settings.secretAddress.allows":
    "Tervin n’enverra le secret qu’à {host}, par HTTPS, comme Authorization: Bearer, et seulement pour lire (GET et HEAD). Certains sites modifient des choses lors d’une lecture, et Tervin ne peut pas le savoir.",
  "settings.secretAddress.hold": "Le garder jusqu’à la fermeture de Tervin",
  "settings.secretAddress.held":
    "Tervin garde le secret en mémoire. {n, plural, one {# Thread} other {# Threads}} peuvent l’utiliser maintenant.",
  "settings.secretAddress.forget": "Oublier le secret",
  "settings.secretAddress.remove": "Supprimer",
  "settings.secretAddress.partial":
    "Tervin transmet un substitut sous chaque nom. Une copie de la valeur ailleurs peut quand même être trouvée, et un agent peut mal utiliser ce que le secret permet. Seul un Thread que vous démarrez dans la zone de saisie ou reprenez peut l’utiliser. Changer le profil oublie ses secrets ; en ajouter un autre non.",
  "settings.mcp.hint":
    "Tervin les fournit aux agents qui parlent ACP au démarrage d’une session. Claude Code et Codex lisent leur propre configuration et font leur propre connexion. Rien n’est demandé ni ouvert ici tant que vous n’appuyez pas pour cela.",
  "settings.mcp.none": "Il n’y a aucun serveur dans {path}.",
  "settings.mcp.kind": "Type",
  "settings.mcp.kind.stdio": "programme",
  "settings.mcp.kind.http": "HTTP",
  "settings.mcp.kind.sse": "SSE, l’ancien type",
  "settings.mcp.off": "désactivé dans mcp.json",
  "settings.mcp.tokenFrom": "Son jeton est lu dans {name}.",
  "settings.mcp.check": "Vérifier",
  "settings.mcp.checkFor": "Vérifier {name}",
  "settings.mcp.checking": "Interrogation de {name}…",
  "settings.mcp.answers": "{name} répond, et ne demande aucune connexion.",
  "settings.mcp.answersSignedIn": "{name} répond avec votre connexion.",
  "settings.mcp.isOlder": "{name} parle l’ancien type SSE et mcp.json dit HTTP.",
  "settings.mcp.setOlder": "L’inscrire comme SSE",
  "settings.mcp.olderSet": "{name} est inscrit comme SSE.",
  "settings.mcp.signedInAt": "Connecté avec {issuer}, {time}.",
  "settings.mcp.again": "La connexion a été refusée. Appuyez sur Vérifier pour vous connecter de nouveau.",
  "settings.mcp.unsaved":
    "Votre Trousseau n’a pas pris le jeton renouvelé. Il fonctionne jusqu’à la fermeture de Tervin, puis vous vous connectez de nouveau.",
  "settings.mcp.signOut": "Se déconnecter",
  "settings.mcp.signOutOf": "Se déconnecter de {name}",
  "settings.mcp.signingOut": "Déconnexion…",
  "settings.mcp.signedOut.yes": "Les jetons sont supprimés ici et clos auprès du service.",
  "settings.mcp.signedOut.notOffered":
    "Les jetons sont supprimés ici. Le service ne propose aucun moyen de les clore, ils expirent donc d’eux-mêmes.",
  "settings.mcp.signedOut.failed":
    "Les jetons sont supprimés ici. Le service n’a pas confirmé qu’il les a clos.",
  "settings.mcp.signedOut.nothing": "Aucun jeton n’était détenu.",
  "settings.mcp.left": "Connecté, et plus dans mcp.json :",
  "settings.mcp.remove": "Supprimer",
  "settings.mcp.removeNamed": "Supprimer {name}",
  "settings.mcp.removing": "Suppression de {name}…",
  "settings.mcp.removed": "{name} n’est plus dans mcp.json. Un agent en cours le garde jusqu’à sa fin.",
  "settings.mcp.saving": "Écriture de mcp.json…",
  "settings.mcp.waiting": "En attente de vous dans le navigateur. Cela se termine après cinq minutes.",
  "settings.mcp.cancel": "Annuler la connexion",
  "settings.mcp.signedIn": "Connecté à {name}. Un agent l’a à partir de sa prochaine session.",
  "settings.mcp.sheet.title": "Se connecter à {name}",
  "settings.mcp.sheet.server": "Le jeton va à",
  "settings.mcp.sheet.issuer": "Connexion par",
  "settings.mcp.sheet.opens": "Votre navigateur ouvre",
  "settings.mcp.sheet.exchanges": "Échangé à",
  "settings.mcp.sheet.registers": "Tervin s’enregistre à",
  "settings.mcp.sheet.scopes": "Il demande",
  "settings.mcp.sheet.noScopes": "rien de nommé, le service décide donc",
  "settings.mcp.sheet.kept":
    "Le serveur a nommé ces adresses, et personne ici n’a vérifié qui est derrière elles. Le jeton est gardé dans votre Trousseau. Un agent reçoit une adresse sur ce Mac à la place du jeton, et peut utiliser ce que la connexion permet.",
  "settings.mcp.sheet.needsId":
    "Identifiant client, dont ce service a besoin. Enregistrez-y http://127.0.0.1/callback, avec n’importe quel port",
  "settings.mcp.sheet.ownId": "Identifiant client, si vous en avez un à vous",
  "settings.mcp.sheet.idFirst": "Donnez d’abord un identifiant client.",
  "settings.mcp.sheet.signIn": "Ouvrir le navigateur et se connecter",
  "settings.mcp.close": "Fermer",
  "settings.mcp.addOne": "Ajouter un serveur…",
  "settings.mcp.form": "Ajouter un serveur MCP",
  "settings.mcp.add": "Ajouter à mcp.json",
  "settings.mcp.added": "{name} est dans mcp.json. Un agent l’a à partir de sa prochaine session.",
  "settings.mcp.name": "Nom",
  "settings.mcp.command": "Programme",
  "settings.mcp.args": "Arguments, un par ligne",
  "settings.mcp.envFrom": "Variables qu’il reçoit, par leur nom",
  "settings.mcp.url": "Adresse",
  "settings.mcp.tokenEnv": "Variable qui contient son jeton, s’il en faut un",
  "settings.mcp.willRun":
    "Un agent qui parle ACP démarre ce programme avec vos accès, à partir de sa prochaine session.",
  "settings.mcp.willReach":
    "Un agent qui parle ACP peut utiliser ce serveur à partir de sa prochaine session, s’il accepte les serveurs par HTTP. Celui qui ne le peut pas est informé qu’il a été laissé de côté.",
  "settings.mcp.hidden":
    "Cette entrée contient quelque chose que ces champs ne peuvent pas montrer, comme un caractère caché ou un argument vide, elle n’a donc pas été reportée.",
  "settings.mcp.choose": "Choisir dans une liste…",
  "settings.mcp.unreviewed":
    "Personne chez Tervin n’a relu aucun de ces serveurs. Utiliser remplit le formulaire, et rien n’est ajouté tant que vous n’appuyez pas sur Ajouter là-bas.",
  "settings.mcp.from.app": "Inscrits dans Tervin, chacun d’après la page de son éditeur :",
  "settings.mcp.from.files":
    "Nommés dans les fichiers de vos autres outils. Utiliser affiche cette seule entrée, sans les valeurs de ses variables et en-têtes :",
  "settings.mcp.from.noFiles": "Les fichiers de vos autres outils ne nomment aucun serveur.",
  "settings.mcp.from.registry":
    "D’un registre dont vous saisissez l’adresse. Tervin n’en suggère aucun. La lecture envoie la requête et les mots que vous cherchez, et rien d’autre.",
  "settings.mcp.publisher": "De {name} :",
  "settings.mcp.use": "Utiliser",
  "settings.mcp.useNamed": "Utiliser {name}",
  "settings.mcp.registry.address": "Adresse du registre",
  "settings.mcp.registry.words": "Rechercher, si vous voulez",
  "settings.mcp.registry.read": "Lire ce registre",
  "settings.mcp.registry.reading": "Lecture du registre…",
  "settings.mcp.registry.head": "{n, plural, one {# serveur} other {# serveurs}}, tels que listés à",
  "settings.mcp.registry.more": "Le registre en a plus que cette page. Cherchez pour restreindre.",
  "settings.mcp.registry.noWay": "Rien ici que Tervin puisse inscrire comme un programme ou une adresse.",
  "settings.routing.rules": "{n, plural, one {# règle} other {# règles}}",
  "settings.routing.off": "{n} désactivées",
  "settings.routing.default": "par défaut {runtime}",
  "settings.routing.refused":
    "Voici ce que Tervin a chargé, et non ce que le fichier dit maintenant, qui ne peut pas être utilisé : {problem}",
  "settings.routing.open": "Ouvrir le fichier",
  "settings.routing.outside":
    "{reason} Il est à {path}. Appuyez de nouveau sur Ouvrir le fichier pour l’ouvrir.",
  "settings.projectInstructions.hint":
    "Fichiers d’instructions que ce dépôt contient déjà, avec, pour chacun, si le runtime choisi lui obéira.",
  "settings.terminalProfileForm.hint":
    "Laissez le programme vide pour utiliser votre shell de connexion ; les arguments ont besoin d’un programme auquel les passer.",
  "settings.terminalProfiles.hint":
    "Un profil par terminal nommé : programme, arguments, répertoire, environnement, apparence. Un thème défini ici peint ce volet seulement et laisse le reste de la fenêtre tranquille.",
  "settings.helpCompletion.hint":
    "Analyser --help pour les commandes dont votre shell n’a pas de complétions. Désactivé par défaut, parce que cela exécute le programme pour lire ses options.",
  "settings.aliases.hint":
    "Lus dans votre shell pour qu’un alias soit développé avant que son risque soit classé, et que vous voyiez ce qui s’exécutera réellement.",
  "settings.supervisor.hint":
    "Quel processus possède les pseudo-terminaux de vos volets : un processus à part en arrière-plan, appelé le démon, ou cette fenêtre là où il n’a pas pu être utilisé. Le démon garde les volets en cours même après le plantage d’une fenêtre, chaque volet dit d’après ses propres preuves si sa session est revenue, et un volet dont le démon a disparu n’est jamais signalé comme terminé : rien n’a observé sa sortie.",
  "settings.pauseAgents": "Mettre en pause les agents inactifs",
  "settings.pauseAgents.hint":
    "Pour un agent dans un volet qui dit quand son tour se termine, comme le fait Claude Code. Jamais pendant qu’il travaille ou vous attend. Lui et ses serveurs MCP ne font alors rien tant que vous n’y allez pas ou ne tapez pas.",
  "settings.pauseAgents.never": "Jamais",
  "settings.pauseAgents.after": "{n} min",
  "settings.keepTerminals": "Terminaux qui continuent de tourner",
  "settings.label.keepTerminals": "Garder les terminaux en cours quand Tervin se ferme",
  "settings.keepTerminals.hint":
    "Un processus propre à Tervin les tient, ils continuent donc quand vous quittez, mettez à jour ou en cas de plantage. Il démarre avec Tervin et jamais à l’ouverture de session. Si rien ne s’y connecte pendant sept jours, il se termine avec les terminaux qu’il contient.",
  "settings.keepTerminals.next":
    "S’applique au prochain lancement. Désactivé, les nouveaux terminaux se terminent avec Tervin, et ceux déjà gardés restent jusqu’à ce que vous les arrêtiez.",
  "settings.keepTerminals.needsRestore":
    "Rouvrir la dernière session est désactivé, aucun volet ne reviendrait donc vers eux.",
  "settings.keepTerminals.none": "Aucun terminal n’est gardé.",
  "settings.keepTerminals.attach": "Tout autre terminal peut les afficher : tervin attach.",
  "settings.label.attachPrefix": "Touche préfixe de tervin attach",
  "settings.attachPrefix.hint":
    "Comme ctrl+a. Vide, c’est celle de votre tmux.conf, et sinon Ctrl-b. Une touche donnée avec --prefix passe avant les deux.",
  "settings.keepTerminals.unnamed": "Terminal",
  "settings.keepTerminals.tab": "onglet {n}",
  "settings.keepTerminals.notShown": "pas dans cette fenêtre",
  "settings.keepTerminals.otherVersion":
    "Une autre version de Tervin tient celui-ci, cette version ne peut donc pas l’afficher.",
  "settings.keepTerminals.readAgain": "Relire",
  "settings.keepTerminals.stop": "Arrêter",
  "settings.keepTerminals.stopOne": "Arrêter {name}",
  "settings.keepTerminals.stopping": "Arrêt…",
  "settings.keepTerminals.sure": "L’arrêter avec ce qui s’y exécute",
  "settings.keepTerminals.keep": "Le garder",
  "settings.shellIntegration.hint":
    "Facultatif : avec elle, chaque commande devient un Block portant son texte exact, son code de sortie, sa durée et son répertoire de travail. Tervin ajoute une ligne délimitée et sauvegarde le fichier d’abord.",
  "settings.orphanBindings.hint":
    "Actions que cette version de Tervin n’a pas : aucune d’elles n’attribue quoi que ce soit maintenant, et en supprimer une change seulement ce qui est enregistré.",
  "settings.customBindings.hint":
    "Une action sur un raccourci ou une séquence de deux raccourcis ; la transmission n’est proposée que pour les actions qui peuvent répondre si quelque chose s’est passé.",
  "settings.hotkey.hint":
    "Un raccourci, tenu par le système d’exploitation, qui amène Tervin au premier plan et le range de nouveau.",
  "settings.quickHotkey.hint":
    "Un second raccourci qui ouvre un shell sur un bord de l’écran, par-dessus toute application, et le range de nouveau. La fenêtre de l’espace de travail n’est pas touchée.",
  "settings.renderer.hint":
    "WebGL est ce qui tient un journal de build en flux à la cadence d’image ; le moteur DOM est plus lent et tout aussi correct.",
  "settings.promptEditing.hint":
    "La zone de saisie seulement ; un volet de terminal reçoit toujours chaque frappe sans modification. ⌘⏎ envoie dans chaque mode, ⏎ seul est un saut de ligne.",
  "settings.layout.hint": "Où se trouvent la barre d’onglets et l’explorateur de fichiers.",
  "settings.screenReader.hint":
    "Les lignes que dessine le terminal sont reflétées dans une région active qu’un lecteur d’écran peut lire ; elle ne couvre que la grille.",
  "settings.accessibility.hint":
    "Le cadre de l’espace de travail porte des rôles et des noms, et le compte d’attente est une région active ; la grille du terminal se lit autrement, c’est l’interrupteur ci-dessous.",
  "settings.graphemes.hint":
    "Atteint les volets ouverts après le changement. zsh et bash mesurent un emoji joint un caractère à la fois, avec ceci activé le curseur peut donc se trouver à une cellule ou plus pendant que vous modifiez une commande qui en contient un.",
  "settings.ligatures.toggle": "Affiche => et != comme des glyphes uniques, là où la police les fournit.",
  "settings.ligatures.hint":
    "Le texte à chasse fixe propre à Tervin, et la grille du terminal avec son propre interrupteur. La grille joint une liste fixe de séquences (=> != === -> et similaires), une ligature que votre police a pour autre chose n’est donc pas dessinée.",
  "settings.keyHints.hint":
    "Une rangée au-dessus de la barre d’état nommant les raccourcis en vigueur, qui liste ce qui tient et dit combien elle en a laissé de côté.",
  "settings.audibleBell.hint": "Joue une brève tonalité au volume de sortie de votre système.",
  "settings.visualBell.hint":
    "Marque un instant la bordure du volet, et l’onglet quand elle a sonné dans un volet où vous n’êtes pas.",
  "settings.editorVim.hint":
    "Dans le panneau qui s’ouvre depuis l’arborescence. Escape quitte un mode, et en mode normal ferme le panneau et garde votre modification. :w est Enregistrer.",
  "settings.guessTyping": "Afficher ce que vous tapez tout de suite sur une liaison lente",
  "settings.guessTyping.hint":
    "Dans un volet dont le shell est sur une autre machine. Les lettres sont soulignées tant qu’il ne les a pas affichées. Dessinées seulement une fois qu’il a été vu afficher ce que vous tapez, donc pas à une demande de mot de passe, et pas sur une liaison rapide.",
  "settings.fileAutosave.hint":
    "Dans le panneau de fichiers, une seconde après que vous cessez de taper et seulement tant que le fichier est à l’écran. Un fichier qui a changé sur le disque, ou qui ne peut pas être écrit, n’est jamais enregistré tout seul.",
  "settings.formatOnSave.hint":
    "Dans le panneau de fichiers, par le serveur de langage que vous avez activé pour le projet, avant chaque enregistrement. Il a six secondes. Sans réponse, le fichier est enregistré tel quel, et le panneau le dit.",
  "settings.scrollOnInput.hint":
    "Une frappe ramène la vue à la fin active ; la sortie n’entraîne jamais la vue avec elle.",
  "settings.translucency.refused":
    "Refusé, pas manquant : il faut un commutateur de compilation que cette version n’a pas.",
  "settings.translucency.why":
    "Les deux exigent une fenêtre transparente, ce qui sur macOS est une API privée que Tauri compile pour toute la version derrière macOSPrivateApi. Le substitut, estomper le terminal dans une fenêtre opaque, montrerait l’arrière-plan de Tervin, pas le bureau.",
  "settings.terminalFont.hint":
    "Les glyphes de powerlevel10k et starship exigent une Nerd Font ; sans elle, les invites affichent des carrés.",
  "settings.disclosure.hint":
    "Aucun niveau ne retire une confirmation de sécurité ni ne change ce qu’un agent a le droit de faire.",
  "settings.chrome.hint":
    "La même disposition et la même typographie sur un autre jeu de couleurs. La zone du terminal reste sombre dans les deux cas, les couleurs d’un programme ne bougent donc pas.",
  "settings.chrome.systemDeciding": "le système choisit",
  "triggers.project.hint":
    "Commités dans le dépôt dans .tervin/triggers.toml et lus de là. Tervin n’écrit pas dans .tervin/, ils sont donc listés ici et se modifient là-bas. Ils s’appliquent déjà à la sortie de ce projet, parce que trouver une correspondance n’exécute rien ; ce qui attend la réponse sur ce répertoire, c’est la commande qu’un déclencheur exécute et le Thread qu’il démarre.",
  "triggers.editing.hint": "Rien ici n’est en vigueur tant que le jeu n’est pas enregistré.",
  "triggers.own.hint":
    "Une expression régulière sur la sortie de chaque volet ouvert, comparée une ligne à la fois. La comparaison elle-même n’exécute rien et n’envoie rien : ce que fait une correspondance se choisit par déclencheur ci-dessous.",
  "connections.layouts.hint":
    "Des agencements de volets nommés que vous pouvez rouvrir. Une commande enregistrée est proposée et Return est à vous, sauf si l’agencement vous demande quelque chose : vous voyez alors chaque commande, et Ouvrir les exécute.",
  "connections.wsl.hint": "Distributions du Windows Subsystem for Linux.",
  "connections.multiplexers.hint":
    "Sessions existantes. S’y attacher réutilise la session au lieu d’en démarrer une nouvelle.",
  "connections.shells.hint":
    "Vos shells installés. Tervin les exécute comme shells de connexion, votre invite, vos alias et vos plugins ne sont donc pas touchés.",
  "connections.saved.hint":
    "Vos propres noms pour les connexions que vous utilisez. Le nom est à Tervin : il ne change pas ~/.ssh/config, et rien de secret n’est stocké.",
  "palette.text.hint":
    "Ce à travers quoi la zone du terminal est lue quand un programme ne nomme aucune couleur.",
  "palette.ansi.hint":
    "Les programmes choisissent un emplacement, pas une couleur, ces seize couleurs décident donc de l’aspect de ls, de git et d’un framework d’invite.",
  "plan.revision": "proposé {at}",
  "plan.proposedBy.fallback": "L’agent",
  "plan.save": "Enregistrer dans le fichier",
  "plan.save.busy": "Enregistrement…",
  "plan.save.why": "Écrire ceci dans {path}, en remplaçant ce que l’agent a écrit",
  "plan.save.unchanged": "Rien n’a encore été modifié",
  "plan.save.done": "Plan enregistré dans {path}.",
  "plan.save.matches": "Le fichier correspond à ce plan.",
  "plan.save.notYet": "Ce plan n’est pas encore dans le fichier.",
  "plan.rendered": "Le lire mis en forme",
  "plan.rendered.why": "Le lire mis en page, dans la vue markdown de Tervin",
  "plan.pane": "Le volet où il s’exécute",
  "plan.pane.why":
    "Afficher le volet dans lequel travaille ce Thread, et proposer le retour ici. Tervin enregistre le volet par Thread et non par étape, c’est donc le volet de tout le plan plutôt que celui d’une étape.",
  "plan.takeSteps": "{n, plural, one {Extraire son # étape} other {Extraire ses # étapes}}",
  "plan.takeSteps.why":
    "{n, plural, one {Transforme le # élément numéroté en étape} other {Transforme les # éléments numérotés en étapes}} que vous pouvez réordonner et ignorer. Ils deviennent votre révision, pas le plan de l’agent.",
  "plan.backToDocument": "Modifier le document",
  "plan.backToDocument.why":
    "Revenir au plan sous forme de document, avec chaque réordonnancement déjà dedans",
  "plan.onDisk": "Sur le disque à",
  "plan.document.note":
    "Un document plutôt qu’une liste d’étapes : rien ici à réordonner ni à ignorer, et le markdown ci-dessous est tel que l’agent l’a écrit.",
  "plan.document.asWritten": "Tel que l’agent l’a écrit",
  "plan.document.asStands": "Le plan tel qu’il est",
  "plan.steps.label": "Étapes",
  "plan.state.observedSuffix": " · observé",
  "plan.step.skipped": "ignorée",
  "plan.step.included": "incluse",
  "plan.step.skip": "Ignorer",
  "plan.step.include": "Inclure",
  "plan.dragHint": "Faites glisser une étape pour réordonner.",
  "plan.refused.staysOnRecord": "et cela reste dans la trace",
  "plan.guidance.ended":
    "Ce Thread est terminé, rien ne peut donc lui être renvoyé. Le plan peut encore être exécuté : modifiez-le ici et démarrez un nouveau Thread.",
  "plan.guidance.waiting.document":
    "L’agent attend. Approuvez-le, ou modifiez le plan ci-dessus et renvoyez la révision.",
  "plan.guidance.waiting.steps":
    "L’agent attend. Approuvez, révisez les étapes, ou passez la main depuis l’en-tête du Thread.",
  "plan.guidance.working": "L’agent est passé à autre chose que ce plan et travaille. Rien à approuver.",
  "plan.guidance.idle.document":
    "L’agent s’est arrêté et rien ici n’est sous gate. Modifiez le plan ci-dessus et renvoyez la révision comme prompt.",
  "plan.guidance.idle.steps":
    "L’agent s’est arrêté et rien ici n’est sous gate. Réviser les étapes les renvoie comme prompt.",
  "plan.sending": "Envoi…",
  "plan.approve": "Approuver et continuer",
  "plan.approve.why": "Dire à l’agent d’aller de l’avant avec ce plan",
  "plan.approve.notWaiting": "L’agent n’attend pas de décision en ce moment",
  "plan.sendRevision": "Envoyer le plan révisé",
  "plan.sendRevision.why": "Renvoyer à l’agent le plan réordonné",
  "plan.sendRevision.nothingEdited": "Réordonnez, modifiez ou ignorez d’abord une étape",
  "plan.newThread": "L’exécuter dans un nouveau Thread",
  "plan.newThread.why":
    "Mettre ce plan dans la zone de saisie comme prompt d’un nouveau Thread. Rien n’est envoyé tant que vous n’appuyez pas sur Envoyer.",
  "plan.newThread.done":
    "Le plan est dans la zone de saisie, qui démarre maintenant un nouveau Thread. Rien n’a encore été envoyé.",
  "tasks.title": "Commité dans ce dépôt",
  "tasks.couldNotRead": "N’a pas pu être lu",
  "tasks.sequences.dir": ".tervin/workflows/",
  "tasks.sequences.reading": "Lecture de .tervin/…",
  "tasks.notice.noPane": "Il n’y a aucun volet où exécuter une séquence.",
  "tasks.state.runsNothing": "listée, n’exécute rien",
  "tasks.state.consented": "consentie",
  "tasks.state.stale": "périmée, octets modifiés",
  "tasks.state.notEnabled": "listée, non activée",
  "tasks.notEnabled.stale":
    "Le .tervin/ de ce projet a changé depuis son activation, rien de ce qu’il contient ne peut donc être démarré tant qu’il n’a pas été relu.",
  "tasks.notEnabled.unasked":
    "Le .tervin/ de ce projet n’est pas activé, rien de ce qu’il contient ne peut donc être démarré tant que les lignes de commande n’ont pas été lues.",
  "tasks.openDirectory": "Ouvrir le répertoire du projet",
  "tasks.openInWorkflows": "L’ouvrir dans Workflows",
  "tasks.fillInWorkflows": "Les remplir dans Workflows",
  "tasks.run": "Exécuter",
  "tasks.cancel": "Annuler",
  "tasks.unused.keys":
    "{keys} {n, plural, one {est une clé} other {sont des clés}} sur laquelle cette version n’agit pas",
  "tasks.unused.arguments":
    "{names} {n, plural, one {est déclaré} other {sont déclarés}} et utilisé par aucune commande",
  "tasks.unused.adoptedByNothing": ". Lu et listé, et adopté par rien.",
  "tasks.detail.reading": "Lecture des commandes que cette séquence soumettrait…",
  "tasks.detail.unfilled":
    "{names} {n, plural, one {n’a} other {n’ont}} ni valeur ni valeur par défaut déclarée, cette séquence ne peut donc pas être démarrée d’ici.",
  "tasks.step.notClassified": "non classée",
  "tasks.run.inFlight": "« {name} » n’est pas terminé.",
  "tasks.run.unfilled": "Cette séquence a des valeurs sans défaut.",
  "tasks.run.unread": "Les commandes que cette séquence soumettrait n’ont pas été lues.",
  "tasks.run.unobserved": "Ce volet ne peut pas déclarer ce qu’une étape a fait.",
  "tasks.consent.noCommandLine":
    "Ce fichier ne porte aucune ligne de commande : rien à exécuter, rien à consentir.",
  "tasks.consent.stale":
    "Le .tervin/ de ce projet a changé après votre consentement. Lisez les nouvelles lignes et consentez de nouveau : Ouvrir le répertoire du projet, ci-dessus.",
  "tasks.consent.unasked":
    "Le .tervin/ de ce projet n’a pas été activé, rien ici ne peut donc être démarré. Ouvrir le répertoire du projet, ci-dessus.",
  "tasks.consent.notRead":
    "Les lignes ci-dessus sont celles du fichier. Ce que cette séquence soumettrait n’a pas été lu, Exécuter n’est donc pas proposé.",
  "tasks.consent.inFlight": "Rien ne sera soumis tant que « {name} » est encore en cours.",
  "tasks.consent.hole":
    "Une valeur sans défaut reste dans la commande comme un trou, cette séquence ne peut donc pas être démarrée d’ici.",
  "tasks.consent.unreadable":
    "Les lignes que cette séquence soumettrait n’ont pas pu être lues, rien ne peut donc en être démarré. Les lignes ci-dessus sont celles du fichier.",
  "tasks.consent.reading":
    "Les commandes sont en cours de lecture. Rien ne peut être démarré avant qu’elles soient à l’écran.",
  "tasks.consent.unobserved":
    "Une séquence s’arrête à la première étape qui ne réussit pas, et le volet qui a le focus ne peut pas déclarer ce qu’une étape a fait, rien ne lui est donc soumis.",
  "tasks.consent.ready":
    "Ce sont les lignes propres au fichier, trous compris. Chacune est soumise à Tervin Rules, tapée à l’invite du volet qui a le focus et envoyée, et le run s’arrête à la première étape qui ne réussit pas.",
  "tasks.triggers.reading": "Lecture de vos déclencheurs…",
  "tasks.triggers.inForce": "{n} en vigueur",
  "tasks.trigger.fromProject": "de .tervin/",
  "tasks.trigger.fromProject.why":
    "Commité dans le .tervin/triggers.toml de ce projet. Tervin lit ce répertoire et n’y écrit jamais, celui-ci n’est donc modifiable ni ici ni dans les Réglages.",
  "tasks.trigger.neverMatched": "N’a rien trouvé depuis l’ouverture de cette fenêtre",
  "tasks.trigger.lastMatched": "Dernière correspondance {at}",
  "tasks.background.count": "{n} dans cette session",
  "tasks.background.running": "{n} en cours",
  "tasks.reindex.why": "Remplace l’index que lisent la complétion @path et la recherche de fichiers.",
  "tasks.reindex.failed": "L’index des fichiers n’a pas pu être reconstruit : {error}",
  "impact.dependents":
    "{n, plural, one {# endroit dépend} other {# endroits dépendent}} de {what}, à trois pas au plus.",
  "impact.dependents.atLeast":
    "Au moins {n, plural, one {# endroit dépend} other {# endroits dépendent}} de {what}.",
  "impact.dependents.inferred":
    "{n, plural, one {# endroit} other {# endroits}} peuvent dépendre de {what}, certains trouvés par une correspondance de nom.",
  "impact.dependents.none": "Il n’a rien trouvé qui dépende de {what}.",
  "impact.tests": "{n, plural, one {# test l’exécute} other {# tests l’exécutent}}.",
  "impact.tests.atLeast": "Au moins {n, plural, one {# test l’exécute} other {# tests l’exécutent}}.",
  "impact.tests.inferred":
    "{n, plural, one {# test} other {# tests}} peuvent l’exécuter, certains trouvés par une correspondance de nom.",
  "impact.tests.none": "Il n’a trouvé aucun test qui l’exécute.",
  "impact.what.file": "ce fichier",
  "impact.what.one": "{name}",
  "impact.what.more": "{name} et {n} de plus",
  "impact.read.none_seen": "Proofmesh, à la lecture du commit {commit} :",
  "impact.read.other_file":
    "Proofmesh, à la lecture du commit {commit}, a lu une autre version de ce fichier que celle en cours de modification :",
  "impact.read.not_compared":
    "Proofmesh, à la lecture du commit {commit} ; Tervin n’a pas pu dire s’il a lu ce fichier tel qu’il est en cours de modification :",
  "impact.list.dependents": "En dépend",
  "thread.event.claim": "contrôle Proofmesh de l’agent : {verdict}",
  "recipe.read": "Lire la recette",
  "recipe.reading": "Lecture de la recette depuis votre Proofmesh…",
  "recipe.lead":
    "L’agent a préparé ceci pour que Proofmesh l’exécute une fois, sur une copie des fichiers de l’instantané. Approuver engage le tout :",
  "recipe.expires": "Proofmesh la garde jusqu’à {at}.",
  "recipe.state": "Proofmesh dit que cette recette est {state}, elle ne peut donc pas être approuvée ici.",
  "recipe.run": "Approuver et exécuter",
  "recipe.running": "Approbation et exécution…",
  "recipe.asYou":
    "Les deux commandes sont les vôtres : Tervin Rules est interrogé sur chacune, et chacune est une ligne à vous dans le Ledger.",
  "recipe.unsandboxed":
    "Tervin l’exécute sans conteneur : Proofmesh ne limite alors que sa durée et sa sortie. La commande s’exécute comme un processus ordinaire sur ce Mac, avec vos fichiers et votre réseau, quoi qu’en dise la liaison.",
  "review.deletion.used":
    "Proofmesh, à la lecture du commit {commit} : {n, plural, one {# endroit utilise} other {# endroits utilisent}} {name}, que ceci supprime :",
  "review.deletion.used_unnamed":
    "Proofmesh, à la lecture du commit {commit} : quelque chose utilise {name}, que ceci supprime, sans nommer d’endroit : {why}",
  "review.deletion.unused":
    "Proofmesh, à la lecture du commit {commit} : rien qu’il puisse voir n’utilise {name}, que ceci supprime.",
  "review.deletion.unknown":
    "Proofmesh, à la lecture du commit {commit}, n’a pas pu dire si quelque chose utilise {name}, que ceci supprime.",
  "impact.list.tests": "Tests qui l’exécutent",
  "impact.list.more": "et {n} de plus",
  "impact.list.inferred": "(par une correspondance de nom)",
  "impact.list.limits": "Ce qu’il dit ne pas pouvoir voir",
  "impact.mainCheckout":
    "Proofmesh lit la copie principale du projet, jamais le worktree propre à un agent, et peut avoir lu des changements que personne n’a commités ; seul ce fichier a été comparé. Il ne change rien à ce que Tervin Rules décide.",
  "unknot.map": "selon unknot {version} à {commit}",
  "unknot.noCommit": "commit inconnu",
  "unknot.stale": "périmée : carte à {mapped}, HEAD à {head} ; `unknot map` la rafraîchit",
  "unknot.reaches": "Atteint, selon la carte d’Unknot",
  "unknot.reading": "lecture de la carte d’Unknot",
  "unknot.outside": "La carte d’Unknot n’a aucun nœud à ce chemin.",
  "unknot.importer": "importé par {id}",
  "unknot.importers": "importé par {n} modules",
  "unknot.hub": "rang de hub {rank} sur les {listed} premiers par degré entrant {edge_type}",
  "unknot.cut": "{n} affichés, coupé par le plafond d’Unknot",
  "unknot.confidence": "confiance {value}",
  "unknot.mcp":
    "à l’intérieur d’un run Unknot, les serveurs MCP hors de mcp.allowed_servers d’Unknot sont refusés par les hooks d’Unknot",
  "unknot.verdict":
    "L’approbation des changements d’Unknot est séparée : `unknot approve {slice} --role <role> --as <you>` dans un volet où vous tapez ; cette tranche est {state} selon unknot",
  "unknot.override": "Approuver malgré Unknot",
  "unknot.bundle.ledger": "La première lecture inscrit le rapport d’Unknot dans le Ledger.",
  "unknot.bundle.read": "Lire le dossier de preuve d’Unknot",
  "unknot.bundle.title": "Dossier de preuve d’Unknot",
  "unknot.bundle.broker": "vérifié par le courtier d’Unknot",
  "unknot.bundle.human": "humain",
  "unknot.bundle.diff": "diff.patch",
  "unknot.bundle.uncertainties": "uncertainties.md",
  "unknot.bundle.recovery": "recovery.md",
  "unknot.architecture": "Architecture, selon Unknot",
  "unknot.hubs": "Hubs par degré entrant {type}",
  "unknot.cycleLink": " → ",
  "unknot.cycles": "Cycles",
  "unknot.cycleCut": "Unknot a abrégé cette liste de cycles.",
  "unknot.none": "Aucun signalé",
  "unknot.diagnose": "Exécuter unknot diagnose (enregistre un run dans .unknot/)",
  "unknot.ran": "Dernier diagnostic à {time}",
  "unknot.finding": "{id} · {kind} · {risk} · priorité {priority}, {source}",
  "unknot.unknown": "inconnu",
  "unknot.explain": "Expliquer",
  "unknot.noAnswer": "ne peut pas répondre",
  "unknot.alternatives": "Alternatives",
  "unknot.accept": "unknot accept {id} --rationale \"\"",
  "unknot.fill": "Remplir un volet avec {command}",
  "unknot.slice": "{state} selon unknot",
  "unknot.campaign": "Planifier à partir d’une campagne Unknot",
  "unknot.campaigns": "Campagnes",
  "unknot.write": "Écrire le fichier de Spec",
  "unknot.file": "Créer {n, plural, one {la # Task proposée} other {les # Tasks proposées}}",
  "unknot.filed": "Plan inscrit",
  "unknot.replayed": "Ce plan a déjà été inscrit. Ses Tasks sont sur le Board.",
  "unknot.created": "{n, plural, one {# Task créée} other {# Tasks créées}} sur le Board.",
  "unknot.diagnosing": "Exécution de unknot diagnose et enregistrement d’un run dans .unknot/…",
  "unknot.bundle.reading": "Lecture du dossier de preuve d’Unknot…",
  "unknot.specs.loading": "Lecture des fichiers de Spec du projet…",
  "unknot.specs.busy": "En attente de la fin de l’opération Specs en cours.",
  "approvalCard.heading": "L’agent attend une approbation",
  "approvalCard.headingObserved": "Action d’agent observée",
  "approvalCard.stages": "Comment {agent} a découpé la commande",
  "approvalCard.stage.incomplete": "(pas la totalité)",
  "approvalCard.stage.resolution": "{agent} la marque :",
  "approvalCard.stage.prefix": "{agent} suggère de toujours autoriser :",
  "approvalCard.stage.noRule": ". Tervin n’écrit aucune règle de ce genre.",
  "approvalCard.waited": "{agent} · attend depuis {age}",
  "approvalCard.age.now": "moins de 1 min",
  "approvalCard.age.minutes": "{n} min",
  "approvalCard.age.hours": "{n} h",
  "approvalCard.command": "Commande que {agent} veut exécuter",
  "approvalCard.commandObserved": "Commande que {agent} a exécutée",
  "approvalCard.why": "Pourquoi ceci a été signalé",
  "approvalCard.rule": "Correspond à votre règle {rule}.",
  "approvalCard.where": "Où",
  "approvalCard.host": "Sur {host}",
  "approvalCard.more": "Plus de réponses",
  "approvalCard.position": "Demande {n} sur {total} dans ce volet",
  "approvalCard.recorded": "Votre réponse est enregistrée dans Historique.",
  "approvalCard.paused": "{agent} est en pause jusqu’à votre réponse.",
  "tokenLimit.title": "Limite de tokens",
  "tokenLimit.field": "Tokens",
  "tokenLimit.hint":
    "À ce nombre de tokens, l’agent de la Task se met en pause et vous demande. Chaque token que son runtime déclare est compté, ceux en cache compris, et un agent qui n’en déclare aucun n’est jamais arrêté. Laissez vide pour aucune limite.",
  "tokenLimit.notANumber": "Un nombre entier supérieur à zéro, comme 50 000.",
  "tokenLimit.save": "Enregistrer",
  "tokenLimit.raise": "Relever la limite",
  "tokenLimit.raise.above": "Fixez-la au-dessus des {used} déjà utilisés.",
  "tokenLimit.stop": "Arrêter l’agent",
  "tokenLimit.stop.reason": "Arrêté à la limite de tokens de sa Task.",
  "tokenLimit.card": "{used} tokens utilisés sur {limit}",
  "tokenLimit.card.none": "Limite de {limit} tokens, aucun déclaré",
  "approvalCard.keysHeld": "La saisie dans ce volet est retenue jusqu’à votre réponse.",
  "paneHead.split": "Diviser le volet",
  "paneHead.close": "Fermer le volet",
  "paneHead.broadcast": "Diffuser",
  "paneHead.broadcast.why":
    "Les frappes tapées dans un volet membre vont à chaque membre. Un volet laissé de côté au moment de l’activation, ou ouvert depuis, n’en est pas un, et un volet d’un autre onglet non plus, sauf si vous l’avez ajouté.",
  "paneHead.keyPrefix": "{chord} en attente",
  "paneHead.keyPrefix.why":
    "{chord} commence une séquence de touches. Escape l’annule. Une touche qui n’en fait pas partie va au volet, après les touches retenues ici.",
  "paneHead.focused": "a le focus",
  "paneHead.zoomed": "Zoomé · {n} masqués",
  "paneHead.zoomed.waiting": "{n} en attente",
  "paneHead.zoomed.why":
    "Ce volet remplit son onglet. {n, plural, one {# autre volet est} other {Les # autres volets sont}} masqués et toujours en cours ; refaire Zoomer le volet les affiche.",
  "paneHead.rename": "Double-cliquez pour renommer ce volet.",
  "paneHead.runsIn.python": "py {name}",
  "paneHead.runsIn.python.why":
    "L’environnement Python que le shell de ce volet a déclaré à sa dernière invite.",
  "paneHead.runsIn.node": "node {name}",
  "paneHead.runsIn.node.why":
    "La version, dans le dossier, du node que le shell de ce volet démarrerait. Tervin ne l’a pas exécuté.",
  "paneHead.runsIn.kube": "k8s {name}",
  "paneHead.runsIn.kube.why":
    "Le contexte actuel dans le fichier que le shell de ce volet donne à kubectl, lu à la dernière invite de n’importe quel volet. Un changement fait hors de Tervin apparaît à la suivante, et --context sur une commande l’emporte.",
  "paneHead.runsIn.none":
    "Le shell du volet qui a le focus n’a déclaré aucun environnement Python, aucune version de Node que Tervin puisse lire et aucun contexte Kubernetes.",
  "paneHead.branchOutside":
    "Aucune branche n’est dessinée : ce répertoire est hors du projet ouvert, et Tervin ne lit git qu’à l’intérieur.",
  "glyph.running": "En cours",
  "glyph.waitingApproval": "En attente d’approbation",
  "glyph.waitingAnswer": "En attente d’une réponse",
  "glyph.observed": "Observé",
  "glyph.queued": "En file",
  "glyph.merging": "Fusion en cours",
  "glyph.finished": "Terminé",
  "glyph.failed": "Échoué",
  "glyph.stopped": "Arrêté",
  "glyph.exit": "code de sortie {code}",
  "glyph.done": "Fait",
  "glyph.cancelled": "Annulé",
  "glyph.notReviewed": "Non examiné",
  "glyph.accepted": "Accepté",
  "glyph.found": "Trouvé",
  "glyph.notFound": "Introuvable",
  "glyph.couldNotCheck": "Impossible à vérifier",
  "card.feed": "Commandes terminées",
  "card.copy": "Copier la sortie",
  "card.checkpoint.title":
    "Checkpoint {sha}, pris juste après la fin de cette commande : cette copie du dépôt telle qu’elle était alors. L’ouvre dans Review, où elle peut être restaurée.",
  "card.copied": "Sortie de {command} copiée",
  "card.copiedCommands": "{n, plural, one {# commande copiée} other {# commandes copiées}}",
  "card.copiedOutputs": "Sortie de {n} commandes copiée",
  "card.copiedBoth":
    "{n, plural, one {# commande et sa sortie copiées} other {# commandes et leur sortie copiées}}",
  "card.copyEmpty": "Il n’y a aucune sortie à copier, rien n’a donc été copié.",
  "card.copyRefused": "Le presse-papiers a refusé le texte, rien n’a donc été copié.",
  "card.menu": "Actions pour {command}",
  "card.menu.footer":
    "Remettre tape la commande à l’invite de ce volet. Aucun Return n’est envoyé avec ; les raccourcis de votre shell s’appliquent.",
  "card.menu.copyCommand": "Copier la commande",
  "card.menu.copyBoth": "Copier la commande et la sortie",
  "card.menu.bookmark": "Mettre en favori",
  "card.menu.unbookmark": "Retirer des favoris",
  "card.menu.put": "Remettre à l’invite",
  "card.menu.putSudo": "Remettre avec sudo",
  "card.menu.find": "Rechercher dans cette sortie",
  "card.menu.filter": "Afficher seulement les lignes correspondantes",
  "card.filter.name": "Rechercher dans la sortie de {command}",
  "card.filter.query": "Texte à chercher",
  "card.filter.regex": "Expression régulière",
  "card.filter.case": "Respecter la casse",
  "card.filter.invert": "Inverser",
  "card.filter.invert.name": "Les lignes qui ne correspondent pas",
  "card.filter.only": "Correspondantes seulement",
  "card.filter.context": "Lignes autour",
  "card.filter.prev": "Ligne correspondante précédente",
  "card.filter.next": "Ligne correspondante suivante",
  "card.filter.clear": "Effacer",
  "card.filter.reading": "Lecture de la sortie enregistrée",
  "card.filter.searching": "Recherche",
  "card.filter.invalid": "Pas encore une expression régulière complète",
  "card.filter.aside":
    "Toutes les lignes sont affichées tant que la recherche propre du volet est sur cette commande.",
  "card.filter.stopped": "Ce motif a tourné 2 secondes et a été arrêté. Toutes les lignes sont affichées.",
  "card.filter.failed": "La sortie n’a pas pu être cherchée : {detail}",
  "card.filter.count":
    "{n, plural, one {# ligne correspond} other {# lignes correspondent}} sur {total}, {hidden} masquées",
  "card.filter.at": "Correspondance {at} :",
  "card.filter.unread":
    "{n, plural, one {La première # ligne n’a pas été lue, elle n’est donc pas comptée.} other {Les # premières lignes n’ont pas été lues, elles ne sont donc pas comptées.}}",
  "card.filter.more":
    "{n, plural, one {Afficher # ligne correspondante de plus} other {Afficher # lignes correspondantes de plus}}",
  "card.filter.window":
    "Les lignes {from} à {to} sur {total} sont dessinées. Passez d’une correspondance à l’autre pour voir les autres.",
  "card.menu.save": "Enregistrer dans un fichier…",
  "card.menu.agent": "Joindre à un prompt d’agent",
  "card.menu.select": "Sélectionner",
  "card.menu.deselect": "Retirer de la sélection",
  "card.bookmarked": "En favori",
  "card.selected": "Sélectionnée",
  "card.selection": "{n, plural, one {# commande sélectionnée} other {# commandes sélectionnées}}",
  "card.selection.commands": "Copier les commandes",
  "card.selection.outputs": "Copier les sorties",
  "card.selection.both": "Copier les deux",
  "card.selection.clear": "Effacer la sélection",
  "card.put.running":
    "Une commande est en cours dans ce volet, il n’y a donc aucune invite où la mettre. Rien n’a été tapé.",
  "card.put.noShell": "Ce volet n’a aucun shell que cette fenêtre puisse atteindre, rien n’a donc été tapé.",
  "card.saved": "{bytes} octets écrits dans {path}.",
  "app.notice.noEarlierBookmark":
    "Aucune commande en favori antérieure dans ce volet. Historique liste tous les favoris.",
  "app.notice.noLaterBookmark": "Aucune commande en favori postérieure dans ce volet.",
  "card.copyFailed":
    "La sortie enregistrée de {command} n’a pas pu être lue, rien n’a donc été copié : {detail}",
  "card.fold.more": "{n, plural, one {Afficher # ligne de plus} other {Afficher # lignes de plus}}",
  "card.fold.full": "Afficher la sortie complète ({size})",
  "card.fold.fewer": "Afficher moins de lignes",
  "card.fold.showing": "Affichage des {shown} dernières lignes sur {total}",
  "card.fold.showingLast": "Affichage des {shown} dernières lignes",
  "card.earlier":
    "{n, plural, one {Afficher # ligne antérieure} other {Afficher les lignes antérieures, # au-dessus}}",
  "card.stored.failed":
    "La sortie enregistrée n’a pas pu être lue, voici donc ce que contenait l’écran : {detail}",
  "card.stored.aboveFailed":
    "{n, plural, one {# ligne} other {# lignes}} au-dessus n’ont pas pu être lues dans la sortie enregistrée : {detail}",
  "card.ended": "Terminée, aucun état déclaré pour l’instant",
  "card.stillRunning": "Toujours en cours",
  "card.interrupted": "Interrompue",
  "card.unknown": "Aucun code de sortie déclaré",
  "card.unrecorded":
    "Aucun enregistrement de cette commande n’est parvenu à la fenêtre. Dessinée à partir de l’écran.",
  "card.trimmed":
    "Ses premières lignes avaient quitté le scrollback avant la création de cette carte. Historique a la sortie enregistrée.",
  "card.source.replay": "Sortie rejouée par le superviseur de volets",
  "card.source.restore": "Restaurée de la dernière session",
  "card.source.before": "Affichée avant la première invite",
  "card.source.unpaired": "Sortie qu’aucune commande capturée par Tervin ne possède",
  "card.agent.ran": "{agent} a exécuté ceci",
  "card.agent.someone": "L’agent",
  "card.agent.excerpt": "Tel que déclaré par l’agent. Ce peut être incomplet.",
  "card.group": "Commandes que {agent} a exécutées dans ce volet, hors d’une commande capturée par Tervin",
  "typedCompletions.name": "Complétions pour le mot en cours de saisie",
  "typedCompletions.keys": "↓ pour choisir, esc pour fermer",
  "typedCompletions.keysMarked": "↵ le tape sans Return, esc pour fermer",
  "typedCompletions.count": "{count} en tout",
  "typedCompletions.quoting": "{count} de plus demandent des guillemets",
  "describe.noPrompt":
    "Tervin ne voit aucune invite dans le volet qui a le focus : un programme y lit peut-être, ou son shell ne dit pas où est son invite. Tervin n’y tape pas la ligne. Copiez-la plutôt.",
  "describe.fullScreen":
    "Un programme plein écran utilise le volet qui a le focus et lirait la ligne comme ses propres touches, Tervin ne l’y tape donc pas. Copiez-la plutôt.",
  "describe.password":
    "Le volet qui a le focus lit une saisie qu’il n’affiche pas, comme un mot de passe, Tervin n’y tape donc pas. Copiez plutôt la ligne.",
  "describe.taken": "Le volet qui a le focus n’est plus à une invite, rien n’a donc été tapé.",
  "describe.copy": "Copier",
  "describe.copied": "Ligne copiée.",
  "describe.notCopied": "La ligne n’a pas pu être copiée.",
  "aliasOffer.row": "est un alias de {expansion}",
  "aliasOffer.sentence": "{name} est un alias de",
  "aliasOffer.type": "La mettre dans la ligne",
  "aliasOffer.gone": "La ligne ou l’alias n’est plus ce qui était affiché, rien n’a donc été modifié.",
  "optionHelp.name": "Options de cette ligne",
  "optionHelp.source": "Selon les mots de {program} --help",
  "optionHelp.unsaid":
    "Le shell de ce volet ne dit pas ses fonctions et alias, un alias créé ici sous ce nom n’est donc pas vu.",
  "optionHelp.none": "aucune aide trouvée",
  "optionHelp.noneFor": "Aucune aide trouvée pour {options}.",
  "optionHelp.off":
    "Tervin ne lit l’aide propre d’un programme qu’avec l’interrupteur --help activé dans Réglages, Intégration au shell.",
  "optionHelp.notRun":
    "Aucun programme n’a été exécuté : Tervin n’exécute --help que pour un nom de votre PATH dont votre shell ne complète pas les options.",
  "optionHelp.rest": "Ce qui suit un guillemet ou un opérateur n’est pas lu.",
  "completionMenu.filter": "Filtrer les complétions",
  "completionMenu.noMatch": "Aucune des {count} complétions ne correspond à ce que vous avez tapé ici.",
  "completionMenu.tab": "Tab de nouveau le laisse à votre shell.",
  "card.correction": "Vouliez-vous dire",
  "card.correction.title":
    "Tape ceci à l’invite. Aucun Return n’est envoyé avec ; les raccourcis de votre shell s’appliquent.",
  "card.correction.busy":
    "Il y a déjà du texte à cette invite, ou une commande est en cours, rien n’a donc été tapé. Effacez la ligne et appuyez de nouveau.",
  "card.evicted":
    "{n, plural, one {# commande plus ancienne est} other {# commandes plus anciennes sont}} dans Historique",
  "paneHead.agentCommands": "{n, plural, one {# commande en cours} other {# commandes en cours}}",
  "decisions.gate.enforced_allow": "Autorisée",
  "decisions.gate.enforced_deny": "Refusée",
  "decisions.gate.enforced_unanswered": "Sans réponse",
  "decisions.gate.observed": "Observée",
  "decisions.gate.ungated": "Non demandée",
  "decisions.gate.unreadable": "Illisible",
  "glyph.connected": "Connecté",
  "glyph.ownedHere": "Détenu par cette fenêtre",
  "glyph.lost": "Perdu",
  "glyph.unreachable": "Injoignable",
  "launchpad.title": "Launchpad",
  "launchpad.where":
    "Launchpad liste les issues et pull requests ouvertes de ce dépôt, et fait d’une issue une Task. Ouvrez-le depuis la palette ou depuis un ensemble de modifications.",
  "launchpad.reading": "Lecture des issues et pull requests ouvertes par gh.",
  "launchpad.sentence":
    "Ouvertes sur github.com/{repo}, telles que gh les a lues. Créer une Task lit cette issue par gh et l’inscrit sur le Board. Cela ne change rien sur GitHub et ne démarre aucun agent.",
  "launchpad.more": "GitHub en contient peut-être plus que les {n} de chaque sorte qui sont lues.",
  "launchpad.issues": "Issues",
  "launchpad.pulls": "Pull requests",
  "launchpad.none": "Aucune ouverte.",
  "launchpad.take": "Créer une Task",
  "launchpad.takeOne": "Créer une Task de #{n}",
  "launchpad.held": "Sur {key}",
  "launchpad.voice": "Demander à Review Voice ce qui attend votre revue",
  "launchpad.voice.sentence":
    "Exécute review-voice avec la connexion que détient votre gh. Il cherche dans tout votre compte GitHub les pull requests qui vous demandent, vous sont assignées ou que vous avez relues, et liste celles des dépôts que nomme le .review-voice/config.yaml de ce projet. Ce fichier peut aussi lui faire lire vos équipes, CODEOWNERS et des pull requests sur lesquelles personne ne vous a sollicité. Il ne démarre aucune revue.",
  "launchpad.voice.title": "Attend votre revue, selon review-voice",
  "launchpad.voice.none": "Il n’en liste aucune.",
  "launchpad.voice.more":
    "{reached} non atteintes à ce passage, {outside} résultats de recherche hors des dépôts qu’il liste.",
  "launchpad.voice.cut": "Il dit que sa recherche est peut-être incomplète.",
  "launchpad.voice.asking": "Interrogation de review-voice",
  "launchpad.took": "#{n} est {key} sur le Board.",
  "mergeQueue.title": "File de fusion",
  "mergeQueue.reading": "Lecture de la file de fusion.",
  "mergeQueue.unread": "La file de fusion n’a pas pu être lue : {why}",
  "mergeQueue.empty":
    "Rien n’est en file. Approuver et fusionner fusionne une Task tout de suite quand rien ne la précède, qu’elle n’est dans aucun jeu et que sa branche a le commit le plus récent de la cible. Toute autre attend ici.",
  "mergeQueue.how":
    "Les branches fusionnent une par une, et un jeu d’un seul mouvement. Hors d’un jeu, chacune est rebasée sur la précédente, réduite à un commit et {checks}, puis ce commit est fusionné. Renvoyer ou Rejeter retire une Task.",
  "mergeQueue.checks.none": "n’est pas contrôlée, parce que ce projet n’a aucun contrôle",
  "mergeQueue.checks.one": "passe l’unique contrôle du projet",
  "mergeQueue.checks.many": "passe les {n} contrôles du projet",
  "mergeQueue.next": "Fusionner la suivante",
  "mergeQueue.first": "Prochaine à fusionner dans {target}.",
  "mergeQueue.now": "Fusion dans {target} en cours.",
  "mergeQueue.behind": "En file derrière {key}.",
  "mergeQueue.behind.paths": "En file derrière {key}. Les deux touchent {path}.",
  "mergeQueue.behind.more": "En file derrière {key}. Les deux touchent {path} et {n} autres.",
  "mergeQueue.stopped.override":
    "Fusionner la suivante la retente. Approuver et fusionner dans le verdict la fusionne telle quelle, sans ces contrôles, quand sa branche a le commit le plus récent de la cible.",
  "mergeQueue.stopped.candidate":
    "Fusionner la suivante la retente. Approuver et fusionner dans le verdict repart du candidat d’Orbit, et ces contrôles s’exécutent de nouveau.",
  "mergeQueue.breaker": "circuit-breaker, interrogé avant la fusion : {words}.",
  "mergeQueue.voice": "review-voice : {words}.",
  "mergeQueue.lane": "Voie d’arène {lane}, choisie par vous. {then}",
  "mergeQueue.check": "{name} : {said}, tel que Tervin l’a observé.",
  "mergeQueue.with": "Fusionne avec {key}, tout ou rien.",
  "mergeQueue.waits": "Approuvée. Attend {keys} de son jeu.",
  "mergeQueue.stopped.set":
    "Fusionner la suivante retente tout le jeu. Défaites le jeu pour fusionner chacune séparément.",
  "mergeSet.title": "Fusionner ensemble",
  "mergeSet.how":
    "Choisissez des Tasks en Review que la file fusionne toutes ensemble ou pas du tout. Tervin ne sait pas si les Tasks sont indépendantes. Regarder montre ce qu’il en voit.",
  "mergeSet.look": "Regarder",
  "mergeSet.looking": "Examen en cours",
  "mergeSet.dependency": "Le Board indique que {key} attend {on}.",
  "mergeSet.dependency.none":
    "Le Board n’indique aucune dépendance directe entre elles. Seules les Tasks importées d’un même tasks.md peuvent en avoir une.",
  "mergeSet.shared": "{keys} ont chacune modifié {path}.",
  "mergeSet.shared.none":
    "Aucun chevauchement vu : aucun fichier n’est modifié par plus d’une d’entre elles.",
  "mergeSet.trial":
    "Essayé sur {target} à {at}, leurs commits fusionnés l’un après l’autre sans conflit. Rien n’a été déplacé.",
  "mergeSet.trial.conflict": "Essayé à {at}, {key} n’a pas fusionné après {after} : conflit dans {files}.",
  "mergeSet.uncommitted": "Hors de cet essai : les changements qu’aucun commit ne contient, sur {keys}.",
  "mergeSet.then":
    "Un jeu attend que chaque Task soit approuvée. Les contrôles du projet s’exécutent alors une fois, sur toutes ensemble dans une copie fraîche, et toutes fusionnent ou aucune.",
};

export const READ: LanguageFile["READ"] = {};
