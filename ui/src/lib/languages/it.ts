// Written by scripts/languages.mjs. The words may be edited by hand; ui/src/lib/languages/README.md says how.
import type { LanguageFile } from "../language";

export const LINES: LanguageFile["LINES"] = {
  "app.rail.label": "Stato del workspace",
  "app.resize.label": "Ridimensiona le colonne",
  "app.profile.label": "Profilo agente",
  "app.profile.default": "I nuovi Thread usano questo profilo",
  "app.tabClose.label": "Conferma la chiusura di una scheda",
  "app.tabClose.running":
    "{n, plural, one {Un comando avviato in questa scheda non è ancora terminato:} other {# comandi avviati in questa scheda non sono ancora terminati:}}",
  "app.tabClose.conversation":
    "{n, plural, one {Un riquadro qui mostra una conversazione.} other {# riquadri qui mostrano una conversazione.}} Chiuderne uno non ferma un agente e non rimuove alcun Thread.",
  "app.tabClose.endsInTmux":
    "tmux termina ciò che vi è in esecuzione. Per lasciarlo in esecuzione, scollega invece la sessione in Connessioni.",
  "tmux.new": "Nuova sessione",
  "tmux.new.name": "Nome di una nuova sessione tmux",
  "tmux.new.placeholder": "Nome, o lascia vuoto",
  "tmux.new.why":
    "Avvia una sessione tmux su questo Mac, nella cartella del riquadro in uso, e aprila come schede. Continua a girare quando Tervin si chiude.",
  "tmux.host": "Sessioni tmux su {host}",
  "tmux.host.button": "tmux",
  "tmux.host.button.why": "Elenca le sessioni tmux su questo host, per aprirne una come schede.",
  "tmux.host.why":
    "Esegue tmux list-sessions su {host} tramite ssh, una volta a ogni pressione. Lì non viene avviato nulla. In una sessione che apri, quel tmux conserva per un po' nel suo registro dei messaggi ciò che digiti, anche una password.",
  "tmux.host.ask": "Chiedi a {host}",
  "tmux.host.asking": "Richiesta in corso…",
  "tmux.host.none": "tmux su {host} non ha sessioni.",
  "tmux.host.windows": "finestre: {n}",
  "tmux.host.attached": "collegata",
  "tmux.host.ours": "Tenuta da Tervin: aprila dalla scheda del Task o dalla riga della shell",
  "tmux.host.live": "{session} su {host}, aperta come schede",
  "tmux.host.lost": "Ricollegati da Connessioni, con il pulsante tmux accanto all'host.",
  "tmux.notTyped":
    "Tervin non può confermare che ciò che hai digitato a un prompt nascosto in {session} sia arrivato: {reason}. Non è stato inviato di nuovo, e ciò che hai digitato subito dopo non è stato inviato. Premi Control-U per cancellare la riga, poi digitala di nuovo.",
  "tmux.ended":
    "Tervin non ha terminato nulla nella sessione. Se tmux la esegue ancora, ricollegati da Connessioni.",
  "place.tab": "scheda {tab}, riquadro {pane}",
  "place.tabAlone": "scheda {tab}",
  "place.float": "riquadro mobile {pane} sopra la scheda {tab}",
  "place.dock.left": "riquadro {pane} ancorato a sinistra",
  "place.dock.right": "riquadro {pane} ancorato a destra",
  "place.dock.bottom": "riquadro {pane} ancorato in basso",
  "place.inSpace": "{place}, nello spazio “{space}”",
  "space.strip": "Spazi",
  "space.named": "Spazio {n}",
  "space.rename": "Nome di questo spazio",
  "space.waiting": "{n} in attesa",
  "space.help": "Fai doppio clic per rinominare. Trascina qui una scheda per spostarla in questo spazio.",
  "innerTabs.label": "Schede in questa divisione",
  "innerTabs.columns": "Colonne",
  "innerTabs.new": "Nuova scheda in questa divisione",
  "innerTabs.toWaiting": "Vai a un riquadro qui che è in attesa di te",
  "innerTabs.none": "Questo riquadro non ha schede accanto nella sua divisione.",
  "innerTabs.noNeighbour": "In questa scheda non c'è un'altra divisione a cui unirsi.",
  "space.none": "C'è un solo spazio. Nuovo spazio ne crea un altro.",
  "space.taken": "Esiste già uno spazio chiamato “{name}”.",
  "space.tmux":
    "tmux dispone questa scheda, quindi un riquadro non può lasciarla. Sposta l'intera scheda nello spazio.",
  "aside.float": "Mobile",
  "aside.dock": "Ancorato",
  "aside.bar":
    "Trascina per spostarlo. Sul bordo sinistro, destro o inferiore si ancora; sopra il nome di una scheda si unisce alla scheda.",
  "aside.toFloat": "Rendi mobile",
  "aside.toDock": "Ancora a destra",
  "aside.back": "Rimetti nella scheda",
  "aside.resize": "Ridimensiona questo riquadro",
  "aside.onlyPane":
    "Questo è l'unico riquadro della sua scheda, quindi sotto non resterebbe nulla. Dividi prima la scheda, o ancora il riquadro.",
  "aside.onlyTab":
    "Questa è l'unica scheda qui, quindi accanto al riquadro ancorato non resterebbe nulla. Apri un'altra scheda o dividi prima questa.",
  "aside.noOther": "Qui nessun riquadro è mobile o ancorato.",
  "app.notice.ctlSpaceRefused":
    "{actor} ha chiesto {verb}, che avrebbe cambiato lo spazio che stai guardando. Nulla è stato cambiato.",
  "palette.space.go": "Vai allo spazio: {name}",
  "palette.space.move": "Sposta la scheda nello spazio: {name}",
  "palette.space.moveNew": "Sposta la scheda in un nuovo spazio",
  "palette.space.rename": "Rinomina questo spazio",
  "palette.space.prompt": "Lo spazio prende questo nome. Return lo rinomina; Escape chiude senza rinominare.",
  "palette.space.placeholder": "Nuovo nome per questo spazio",
  "layout.nothingToUndo":
    "Non c'è più alcuna divisione, spostamento, ridimensionamento o chiusura da annullare.",
  "layout.nothingToRedo": "Non c'è alcuna modifica al layout da ripetere.",
  "layout.changedSince":
    "I riquadri sono cambiati nel frattempo, quindi non è possibile tornare a quella modifica del layout ed è stata scartata.",
  "layout.closeIsGone":
    "Quella chiusura non si può annullare. Il suo processo è terminato, e ciò che un riquadro chiuso mostrava viene conservato per un minuto, solo per l'ultimo chiuso.",
  "tmux.arranges":
    "tmux dispone questa scheda, e Tervin non ha modo di chiederglielo. Qui funzionano dividere, scambiare, zoom, ridimensionare, chiudere e spostare in un'altra scheda della sessione.",
  "tmux.held": "{size}, impostata da tmux",
  "tmux.held.why":
    "tmux mantiene questa finestra a {size}, perché un altro client la mostra o lo dice la sua opzione window-size. Tervin la disegna a quella dimensione e non la rimpicciolisce per nessun altro. Tornerà a riempire la scheda quando tmux lo consentirà.",
  "tmux.held.divider":
    "Nulla è stato ridimensionato. tmux mantiene questa finestra a {size}, perché un altro client la mostra o lo dice la sua opzione window-size.",
  "tmux.shared": "dimensione condivisa",
  "tmux.shared.why":
    "Anche un altro client mostra questa finestra, e tmux non la ingrandisce lì più di quanto sia disegnata qui. Scollega la sessione qui per lasciarla.",
  "tmux.unobserved":
    "tmux esegue questo riquadro, e qualsiasi altra cosa vi sia collegata può avviarvi un comando.",
  "app.tabClose.ends":
    "Chiudere la scheda termina le sue shell. Quelle tenute da tmux non vengono terminate.",
  "app.tabRename.help":
    "Return per rinominare, Escape per annullare. Un nome vuoto torna a seguire il titolo del riquadro.",
  "app.tabGroup.help":
    "Return per mettere la scheda in questo gruppo, Escape per annullare. Un nome vuoto la toglie dal gruppo.",
  "app.tabTitle.typed": "Questo nome è stato digitato, quindi nessun programma nella scheda può cambiarlo.",
  "app.tabPicked": "Selezionata",
  "app.tabPinned": "Fissata",
  "app.tabMuted": "silenziata",
  "app.tabMuted.some": "in parte silenziata",
  "app.tabMuted.tab":
    "Questa scheda è silenziata: nessun banner di macOS, suono o rimbalzo. Ciò che è in attesa di te viene comunque mostrato.",
  "app.tabMuted.project":
    "Il suo progetto è silenziato: nessun banner di macOS, suono o rimbalzo. Ciò che è in attesa di te viene comunque mostrato.",
  "app.tabMuted.some.why":
    "Un riquadro qui è in un progetto silenziato: da esso nessun banner di macOS, suono o rimbalzo.",
  "app.folderColour": "Colore della cartella: {colour} ({folder})",
  "app.notice.tabPulls": "L'impostazione non è stata salvata, quindi resta com'era: {reason}",
  "app.notice.folderColour":
    "Il colore della cartella non è stato salvato, quindi nulla è cambiato: {reason}",
  "app.tabClose.confirm": "{n, plural, one {Chiudi scheda} other {Chiudi # schede}}",
  "app.tabClose.unobserved":
    "Non è stato osservato se qualcosa sia ancora in esecuzione in {n, plural, one {questa scheda} other {queste schede}}.",
  "sideTab.search": "Cerca schede",
  "sideTab.shown": "{shown} di {n} schede",
  "sideTab.hiddenWaiting":
    "{n, plural, one {# scheda non mostrata ti cerca} other {# schede non mostrate ti cercano}}",
  "sideTab.old": "vecchio",
  "sideTab.old.why": "Letto alle {time}, e non da allora: {reason}",
  "sideTab.readAt": "Letto alle {time}.",
  "sideTab.unread": "git non letto",
  "sideTab.detached": "staccato",
  "sideTab.noBranch": "nessun branch",
  "sideTab.clean": "nessuna modifica",
  "sideTab.files": "{n, plural, one {# file modificato} other {# file modificati}}",
  "sideTab.lines": "{added} righe aggiunte, {removed} rimosse",
  "sideTab.linesNotCounted": "Le righe non sono state contate.",
  "sideTab.moreAgents": "+{n} altri",
  "sideTab.pull.open": "aperta",
  "sideTab.pull.draft": "bozza",
  "sideTab.pull.closed": "chiusa",
  "sideTab.pull.merged": "unita",
  "sideTab.pull.unread": "pull request non letta",
  "sideTab.pull.old": "Non riletta: {reason}",
  "settings.label.sideTabs": "Schede laterali",
  "settings.sideTab.folder": "Cartella",
  "settings.sideTab.branch": "Branch",
  "settings.sideTab.changes": "Righe modificate",
  "settings.sideTab.agent": "Agente",
  "settings.sideTab.pull": "Pull request",
  "settings.sideTab.pull.hint":
    "Questi compaiono quando Schede è a sinistra o a destra. Pull request interroga github.com tramite il tuo gh, con i nomi del repository e del branch. È disattivata finché non la attivi.",
  "settings.changes.name.sideTabFolder": "Cartella nelle schede laterali",
  "settings.changes.name.sideTabBranch": "Branch nelle schede laterali",
  "settings.changes.name.sideTabChanges": "Righe modificate nelle schede laterali",
  "settings.changes.name.sideTabAgent": "Agente nelle schede laterali",
  "tabMenu.pin": "Fissa scheda",
  "tabMenu.unpin": "Sblocca scheda",
  "tabMenu.pinSeveral": "Fissa {n} schede",
  "tabMenu.unpinSeveral": "Sblocca {n} schede",
  "tabMenu.mute": "Silenzia scheda",
  "tabMenu.unmute": "Riattiva notifiche della scheda",
  "tabMenu.muteSeveral": "Silenzia {n} schede",
  "tabMenu.unmuteSeveral": "Riattiva notifiche di {n} schede",
  "tabMenu.groupSeveral": "Raggruppa {n} schede…",
  "tabMenu.closeSeveral": "Chiudi {n} schede",
  "tabMenu.closeOthers": "Chiudi le altre schede",
  "tabMenu.folder": "Colore per {folder}…",
  "tabMenu.folderColour": "{folder}: {colour}",
  "tabMenu.folderNone": "{folder}: nessun colore",
  "settings.label.tabStripHidden": "Nascondi la barra delle schede",
  "settings.tabStripHidden.hint":
    "La barra laterale indica allora quante schede ci sono e quali ti cercano, e il suo menu le elenca e riporta la barra.",
  "settings.label.tabCloseSide": "Pulsante di chiusura",
  "settings.tabCloseSide.left": "A sinistra del nome",
  "settings.tabCloseSide.right": "A destra del nome",
  "hiddenTabs.count": "{n, plural, one {# scheda} other {# schede}}",
  "hiddenTabs.waiting": "{n} in attesa di te",
  "hiddenTabs.ended": "{n} finite o terminate",
  "hiddenTabs.broadcast": "La trasmissione è attiva",
  "hiddenTabs.tab.waiting": "in attesa di te",
  "hiddenTabs.tab.running": "un comando è in esecuzione",
  "hiddenTabs.tab.finished": "un comando è finito ({status})",
  "hiddenTabs.tab.ended": "un riquadro è uscito",
  "hiddenTabs.tab.broadcast": "la trasmissione raggiunge {panes}",
  "hiddenTabs.new": "Nuovo terminale",
  "hiddenTabs.show": "Mostra la barra delle schede",
  "app.tabBroadcast": "trasmissione",
  "app.tabBroadcast.why": "Ciò che digiti in un riquadro della trasmissione va anche a {panes}",
  "broadcast.addPane": "Trasmetti anche a {pane} in {at}, “{tab}”",
  "broadcast.addTab": "Trasmetti anche a {at}, “{tab}”: {panes}",
  "broadcast.added.one":
    "{names} è stato aggiunto alla trasmissione: ciò che digiti in qualsiasi membro raggiunge anche lui.",
  "broadcast.added.many":
    "{names} sono stati aggiunti alla trasmissione: ciò che digiti in qualsiasi membro raggiunge anche loro.",
  "broadcast.leftOut.files":
    "{n, plural, one {1 riquadro che mostra un file è stato escluso} other {# riquadri che mostrano un file sono stati esclusi}}: {names}.",
  "broadcast.leftOut.talks":
    "{n, plural, one {1 riquadro che mostra una conversazione è stato escluso} other {# riquadri che mostrano una conversazione sono stati esclusi}}: {names}.",
  "broadcast.leftOut.pages":
    "{n, plural, one {1 riquadro che mostra una pagina web è stato escluso} other {# riquadri che mostrano una pagina web sono stati esclusi}}: {names}.",
  "broadcast.leftOut.unseen":
    "{n, plural, one {1 riquadro non visibile è stato escluso} other {# riquadri non visibili sono stati esclusi}}: {names}.",
  "broadcast.otherTabs": "Per un riquadro in un'altra scheda, cerca “Trasmetti anche a” nella palette.",
  "settings.label.tabCycle": "Ctrl+Tab",
  "settings.tabCycle.recent": "Ultima usata",
  "settings.tabCycle.position": "Posizione",
  "settings.tabCycle.recent.why":
    "Va alla scheda in cui eri prima di questa. Tieni premuto Ctrl per andare più indietro; Shift inverte il verso.",
  "settings.tabCycle.position.why": "Va alla scheda successiva nella barra. Shift inverte il verso.",
  "app.tabBell": "Un riquadro in questa scheda ha suonato il campanello o inviato una notifica",
  "app.tabThreadWaiting": "Un Thread in questa scheda è in attesa di te",
  "app.tabBellAndThread":
    "Un riquadro in questa scheda ha suonato il campanello o inviato una notifica, e un suo Thread è in attesa di te",
  "pane.waiting": "in attesa di te",
  "app.tabProgramBlocked": "Un programma in questa scheda dichiara di essere in attesa di input",
  "app.tabPassword": "Un comando in questa scheda chiede una password",
  "app.notice.passwordAsked": "Un comando in {at} chiede una password.",
  "pane.programWaiting": "un programma qui dichiara di essere in attesa di input",
  "pane.head.externalStatus": "dichiarato da {actor}: {text}",
  "farshell.offer": "Mostra i suoi comandi come schede di comando",
  "farshell.title": "Mostra come schede di comando ciò che esegue la shell qui dentro",
  "farshell.sends": "Tervin digita questa riga, tutta come la vedi, e un Return nella shell interna",
  "farshell.changes":
    "Modifica quella shell finché non termina, e non vi crea alcun file. Funziona in bash 5.1 o successivo e in zsh. La seconda metà vi associa un tasto, che Tervin preme solo quando apri i completamenti.",
  "farshell.history.bash": "a bash viene detto di togliere la riga dalla cronologia.",
  "farshell.history.zsh":
    "zsh conserva la riga nella sua cronologia, che può salvare lì nel file di cronologia, a meno che HIST_IGNORE_SPACE sia impostata.",
  "farshell.history.unknown":
    "a bash viene detto di togliere la riga dalla cronologia. zsh la conserva, e può salvarla lì nel suo file di cronologia, a meno che HIST_IGNORE_SPACE sia impostata.",
  "farshell.word":
    "Le schede di comando mostrano allora ciò che quella shell dichiara. Tervin non può controllarlo, e lì non esegue passi.",
  "farshell.send": "Invia questa riga",
  "farshell.again": "Riprova",
  "farshell.close": "Chiudi",
  "farshell.waiting": "Inviata. Attendo la risposta della shell per al massimo {n} secondi.",
  "farshell.seeing": "schede dalla shell qui dentro",
  "farshell.asking": "Chiedo alla shell dentro `{command}`…",
  "farshell.completes":
    "La shell dentro `{command}` ha offerto questi, sulla sua macchina. Tervin non può controllarli. Per chiederli le ha inviato un tasto e non ha digitato nulla.",
  "farshell.none": "La shell dentro `{command}` non ha offerto nulla per questa riga.",
  "farshell.cut": "Sono più di quanti Tervin ne legga, quindi ne mancano alcuni.",
  "farshell.left":
    "{n, plural, one {# nome va messo tra apici e non è elencato} other {# nomi vanno messi tra apici e non sono elencati}}. Il Tab di quella shell può digitarlo.",
  "farshell.reports":
    "Le schede di comando in questo riquadro sono ciò che la shell dentro `{command}` dichiara. Tervin non può controllarlo.",
  "pane.zoomed": "ingrandito, {n, plural, one {# altro riquadro nascosto} other {# altri riquadri nascosti}}",
  "program.status.idle": "inattivo",
  "program.status.working": "al lavoro",
  "program.status.done": "finito",
  "program.status.blocked": "bloccato",
  "program.status.error": "errore",
  "program.reportedBy": "dichiarato dal programma",
  "pane.agentPaused": "[=] in pausa per Tervin",
  "pane.agentPaused.title":
    "Nessuno ha usato questo agente per un po', quindi Tervin lo ha messo in pausa. Riprende quando fai clic qui o digiti.",
  "app.keyHints.hide": "Nascondi i suggerimenti da tastiera. Impostazioni, in Aspetto, li riporta.",
  "board.view.tasks": "Task",
  "board.view.specs": "Spec",
  "board.view.label": "Cosa mostra la Board",
  "board.handoff.tests":
    "Passaggio di consegne pronto: a {role}, perché i test sono passati nel Block {block} alle {time}",
  "board.handoff.ended":
    "Passaggio di consegne pronto: a {role}, perché l'ultimo turno del suo Thread è terminato alle {time}",
  "board.handoff.launch": "Avvia il passaggio",
  "launch.runsOn": "Gira su {runtime} {version} in {path}",
  "launch.handoff.title": "Passa questo Task",
  "launch.handoff.lanes":
    "Un agente prende in carico il Task. Con due o più, ognuno lavora nel proprio checkout dallo stesso pacchetto, e ne scegli uno in Review.",
  "checks.title": "Controlli, secondo lo stack",
  "checks.run": "Esegui Ponytail",
  "checks.asking": "Chiedo a Claude i suoi plugin",
  "checks.with": "Esegui {name}",
  "checks.running":
    "{name} è in esecuzione come Thread in questo checkout. I suoi rilievi arrivano qui quando finisce.",
};

export const READ: LanguageFile["READ"] = {};
