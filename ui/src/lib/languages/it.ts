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
  "checks.notStarted": "Il controllo non è partito: {reason}",
  "checks.empty":
    "Nessun rilievo di un controllo è conservato su questo set di modifiche. Eseguine uno qui sopra.",
  "checks.sends":
    "Avvia Claude Code con {profile}, con gli argomenti e l'account propri di quel profilo, e gli invia questo messaggio. File modificati inclusi: {count}. È un run di agente a pagamento.",
  "checks.held":
    "In {cwd}, avviato senza gli strumenti propri di Claude Code per modificare, eseguire un comando o avviare un altro agente. Può leggere file, e gli strumenti di un server MCP non sono esclusi: Tervin Rules li decide solo finché il suo hook è in posizione, come dice il Thread.",
  "checks.held.ponytail":
    "Ponytail è stato trovato nell'elenco dei plugin fornito da `claude`, non cercato in un profilo con impostazioni proprie.",
  "checks.held.tool":
    "All'agente viene detto di chiamare {tool}, e quel server può inviare il set di modifiche altrove. Tervin non lo chiama né sa se questo profilo lo abbia. Un rilievo viene conservato solo dove Tervin ha visto lo strumento rispondere, ed è il resoconto dell'agente di quella risposta.",
  "checks.files": "File inviati",
  "checks.send": "Esegui",
  "checks.cancel": "Annulla",
  "clarify.ask": "Chiarisci questa spec",
  "clarify.reading": "Leggo ciò che verrebbe inviato all'agente",
  "clarify.sends": "Invia il messaggio qui sotto a {profile}, modello {model}, e lo avvia.",
  "clarify.profile": "Profilo",
  "clarify.sent": "Messaggio inviato all'agente",
  "clarify.send": "Invia e avvia",
  "clarify.cancel": "Annulla",
  "clarify.starting": "Avvio dell'agente.",
  "clarify.started":
    "Clarify è in esecuzione come Thread. Le sue domande sono elencate sulla funzionalità quando termina.",
  "clarify.notStarted": "Clarify non è partito: {reason}",
  "clarify.asked": "Chiesto da un Clarify di questa funzionalità",
  "clarify.raw": "il resto della risposta di Clarify, come scritto",
  "judge.ask": "Chiedi a un giudice",
  "judge.asking": "Leggo ciò che verrebbe inviato a un giudice",
  "judge.title": "Chiedi a un giudice sulle corsie",
  "judge.sends":
    "Avvia Claude Code con {profile}, modello {model}, con l'account e le impostazioni propri di quel profilo e senza i suoi argomenti aggiuntivi, e gli invia il messaggio qui sotto. È un run di agente a pagamento.",
  "judge.model.own": "quello che il profilo usa di suo",
  "judge.held":
    "Non riceve strumenti: Tervin non gliene offre e rifiuta ogni sua chiamata. Parte in una directory vuota, non in questo progetto né in una corsia.",
  "judge.beside":
    "Claude Code aggiunge il proprio prompt di sistema, e ciò che le sue impostazioni per esso aggiungono: il tuo CLAUDE.md a livello utente e l'output dei tuoi hook. Tervin non li legge e non li mostra qui.",
  "judge.opinion": "La sua risposta è un'opinione. Non sceglie alcuna corsia e non registra alcun verdetto.",
  "judge.profile": "Profilo del giudice",
  "judge.lanes": "Corsie inviate",
  "judge.lane.files":
    "Corsia {letter} a {tip}: {n, plural, one {# file con commit} other {# file con commit}}, {files}",
  "judge.lane.out": "Corsia {letter}: non inviata, perché {why}",
  "judge.lane.uncommitted":
    "{n, plural, one {# file senza commit lì non viene inviato} other {# file senza commit lì non vengono inviati}}",
  "judge.lane.unread": "non è stato possibile leggere se lì qualcosa sia senza commit",
  "judge.sent": "Messaggio inviato al giudice",
  "judge.send": "Invia e avvia il giudice",
  "judge.cancel": "Annulla",
  "judge.starting": "Avvio del giudice.",
  "judge.running":
    "Un giudice è in esecuzione come Thread. La sua risposta arriva qui quando termina. La scelta non la aspetta, e un verdetto dato in questa finestra lo ferma. Se Tervin si chiude prima, la sua risposta non viene conservata.",
  "judge.notStarted": "Il giudice non è partito: {reason}",
  "judge.by": "Opinione di {profile}, modello {model}",
  "judge.shown":
    "Gli sono state inviate {lanes}. Un'opinione non sceglie nulla e non registra alcun verdetto.",
  "judge.shown.lane": "Corsia {letter} a {tip}",
  "judge.moved": "La corsia {letter} ha ora commit diversi da quelli che gli sono stati inviati.",
  "judge.unread":
    "Il branch della corsia {letter} non è stato letto, quindi non si sa se sia cambiato da allora.",
  "criterion.passed":
    "{text}: il test {test} è stato visto passare qui, in {command} alle {time}. Le modifiche successive non vengono verificate rispetto a esso.",
  "criterion.failed":
    "{text}: il test {test} è stato visto fallire qui, in {command} alle {time}. Le modifiche successive non vengono verificate rispetto a esso.",
  "criterion.notSeen":
    "{text}: nel più recente output dei test qui non si è visto alcun risultato del test {test}",
  "criterion.noTest": "{text}: non nomina alcun test, quindi non è stato cercato nulla",
  "partner.review": "Review del partner",
  "partner.hand": "Passa a un partner",
  "partner.title.review": "Review del partner, tramite stack-partner",
  "partner.title.implement": "Passa a un partner, tramite stack-partner",
  "partner.agent": "Partner",
  "partner.base": "Base",
  "partner.spec": "File di incarico",
  "partner.scope": "Ambito (glob, separati da spazi)",
  "partner.model": "Modello",
  "partner.effort": "Impegno",
  "partner.timeout": "Limite di tempo (secondi)",
  "partner.optional": "Facoltativo; passato solo se digitato.",
  "partner.reading": "Interrogo stack-partner check…",
  "partner.command": "Comando",
  "partner.sendsTo": "Invia a",
  "partner.sends": "Invia",
  "partner.allowedBy": "Consentito da",
  "partner.requested": "Chiesto al partner",
  "partner.confirm": "Invia al partner",
  "partner.launching": "Avvio di stack-partner…",
  "partner.cancel": "Annulla",
  "partner.close": "Chiudi",
  "partner.stop": "Ferma",
  "partner.running": "{agent} è in esecuzione tramite stack-partner, da {elapsed}.",
  "partner.printed": "stack-partner ha stampato",
  "partner.observed": "Osservato da Tervin",
  "partner.selfReported": "{agent}, tramite stack-partner (dichiarato da sé): {text}",
  "partner.noAnswer": "Il partner non ha lasciato alcuna risposta strutturata.",
  "partner.saidLast": "Ultima riga di errore di {agent}: {line}",
  "partner.invalid": "last.json non corrisponde allo schema {schema} di stack-partner: {violation}",
  "partner.stateDir":
    "File: {path} (packet.md, events.jsonl, stderr.log; Tervin ha letto last.json, e la fine di stderr.log quando last.json mancava)",
  "partner.looked":
    "La directory di stato di stack-partner non è stata trovata; Tervin ha guardato in {path}.",
  "partner.sent": "Inviato a: {to}",
  "settings.stack.title": "Lo stack",
  "settings.stack.reading": "Lettura dello stack…",
  "settings.stack.graph": "Grafo del codice, secondo stack-graph",
  "settings.stack.tools": "Strumenti usati dallo stack",
  "settings.stack.health": "Salute dello stack",
  "settings.stack.doctor": "Esegui stack-doctor",
  "settings.stack.doctoring": "stack-doctor è in esecuzione…",
  "settings.stack.doctorNote":
    "stack-doctor legge la tua configurazione di Claude, la tua configurazione git e il tuo PATH. Secondo la sua stessa descrizione non cambia nulla; Tervin non l'ha verificato.",
  "settings.stack.per": "secondo stack-doctor, stack {version}",
  "settings.stack.exit": "uscita {code}, osservata",
  "settings.stack.noExit":
    "fermato al limite di tempo di Tervin; non è stato osservato alcun codice di uscita",
  "settings.stack.fill": "Riempi un riquadro",
  "settings.stack.partners": "Partner",
  "settings.stack.partial": "configurato e consentito, non ancora osservato da Tervin",
  "settings.stack.observedOn": "è stato osservato funzionare da Tervin, il {day}",
  "settings.stack.muse":
    "Le risposte di Muse non sono state osservate da Tervin contro un Muse reale; stack-partner analizza la sua risposta finale in modo generico.",
  "settings.stack.notListed": "stack-partner fa parte del plugin stack, che nessun host elenca",
  "board.view.scf": "SCF",
  "scf.read.board": "Board",
  "scf.read.approvals": "Approvazioni",
  "scf.read.specs": "Spec",
  "scf.read.runs": "Run",
  "scf.read.label": "Cosa leggere da SCF",
  "scf.project": "Progetto SCF",
  "scf.runId": "Id del run SCF",
  "scf.reading": "Interrogo {cli}…",
  "scf.provenance": "Da SCF su {server}, letto alle {at}, tramite {cli}. Osservato, non di Tervin.",
  "scf.none": "SCF ha risposto senza righe.",
  "scf.raw": "JSON grezzo da SCF",
  "scf.approval.open": "Apri",
  "scf.approval.close": "Chiudi",
  "scf.approval.reading": "Chiedo a SCF questa approvazione…",
  "scf.approval.from": "Approvazione {gate} di SCF, {status}. Da {server}, letta alle {at}.",
  "scf.approval.missing":
    "SCF non ha ciò su cui verte questa approvazione, quindi Approva non viene offerto: {why}",
  "scf.approval.runHeld": "SCF dice che nessun agente potrebbe girare anche una volta approvata: {why}",
  "scf.approval.cannot": "SCF non ha accettato la tua risposta: {why}",
  "scf.approval.needsToken":
    "Sola lettura. Trattieni qui sopra un token decisionale per rispondere qui, oppure rispondi in SCF.",
  "scf.approval.whose":
    "Questo gate è di SCF, non di Tervin. La tua risposta viene inviata a SCF, che la registra e decide cosa cambia.",
  "scf.approval.note": "Nota, inviata a SCF con la tua risposta (facoltativa)",
  "scf.approval.sending": "Invio a SCF…",
  "scf.approval.closed": "Approvazione SCF {id}: {words}",
  "scf.approval.again": "Rileggi",
  "scf.action.approve": "Approva in SCF",
  "scf.action.reject": "Rifiuta in SCF",
  "scf.action.request_changes": "Chiedi modifiche in SCF",
  "scf.action.escalate": "Inoltra in SCF",
  "scf.part.requirements": "Requisiti",
  "scf.part.diff": "Modifica",
  "scf.part.verification": "Verifica",
  "scf.part.traceability": "Criteri",
  "scf.part.knowledge_refs": "Fatti su cui si basa",
  "scf.part.confidence": "Confidenza, come la dichiara SCF",
  "scf.part.risk_flags": "Rischi",
  "scf.part.precedents": "Decisioni precedenti",
  "scf.deciding.label": "Token decisionale per {server}",
  "scf.deciding.hold": "Trattieni finché Tervin non si chiude",
  "scf.deciding.forget": "Dimenticalo",
  "scf.deciding.held": "Tervin trattiene un token decisionale per {server} finché non si chiude.",
  "scf.deciding.why":
    "Per rispondere serve un token che SCF ha emesso per decidere, per la superficie tervin. Tervin lo tiene in memoria solo per questo server e non lo scrive da nessuna parte. Non metterlo in una variabile: ogni agente in un riquadro potrebbe leggerlo e rispondere al proprio gate.",
  "scf.noRunList": "forge-cli non ha un comando che elenchi i run. Indica l'id di un run.",
  "scf.follow": "Segui questo run come Thread",
  "scf.following": "Seguo il run SCF {id} in Agenti.",
  "scf.unfollow": "Smetti di seguire",
  "scf.start.row": "Avvia in SCF",
  "scf.start.follow": "Segui il suo run SCF",
  "scf.start.title": "Avvia {key} in SCF",
  "scf.start.what":
    "Questo è tutto ciò che viene inviato, solo a SCF: nessun file, diff, output del terminale o ambiente. Il run è di SCF, e questo Task non si muove con esso.",
  "scf.start.before":
    "A SCF è già stato chiesto un run da questo Task: {id}. Avviando di nuovo, il nuovo run prende il suo posto qui e non ferma né cambia quello in SCF.",
  "scf.start.beforeUnseen":
    "A SCF è già stato inviato un avvio da questo Task e la sua risposta non è stata vista. Guarda in SCF prima di inviarne un altro.",
  "scf.start.server": "Server SCF",
  "scf.start.repo": "Repository",
  "scf.start.objective": "Obiettivo",
  "scf.start.description": "Descrizione",
  "scf.start.criteria": "Criteri di accettazione",
  "scf.start.needsTask":
    "SCF esegue i suoi gate su un task della propria board, e un token che avvia run potrebbe non poterne creare uno. Scegli il task SCF per cui è questo run; se non ce n'è, crealo prima in SCF. Viene inviato anche il suo id.",
  "scf.start.readBoard": "Leggi la board di SCF",
  "scf.start.pick": "Task sulla board di SCF",
  "scf.start.taskId": "Id del task SCF",
  "scf.start.press": "Invia e avvia in SCF",
  "scf.start.close": "Chiudi",
  "scf.card": "Run SCF {id} su {server}, chiesto alle {at}. È di SCF, non lo stato di questo Task.",
  "scf.card.unseen": "A SCF è stato inviato un avvio alle {at}, e la sua risposta non è stata vista.",
  "scf.steer": "Questo run è di SCF. Guidalo in SCF.",
  "scf.runner.label": "Eseguilo su questo Mac",
  "scf.runner.what":
    "SCF può affidare a un runner un run non ancora avviato. Tervin ne prende uno solo quando lo premi tu, uno alla volta, e solo di un repository che questo progetto ha come remote.",
  "scf.runner.token":
    "Per registrarsi serve un token che SCF ha emesso con start_runs e register_runners. A SCF viene inviato il nome Tervin e nulla su questo Mac.",
  "scf.runner.register": "Registra con {server}",
  "scf.runner.registered": "Registrato con {server} come runner {id}.",
  "scf.runner.holding":
    "Tervin tiene il run SCF {id}. Invialo o restituiscilo dal suo Task prima di prenderne un altro.",
  "scf.runner.runId": "Id del run SCF da prendere",
  "scf.runner.asking": "Chiedo a SCF…",
  "scf.runner.look": "Guarda questo run",
  "scf.runner.says": "SCF dice",
  "scf.runner.once":
    "SCF concede un run in lease una sola volta. Se Tervin si chiude o il lease va perso, SCF fa fallire il run. Diventa qui un Task che avvii tu, e ciò che il suo agente fa viene riferito a SCF come nomi di strumenti, decisioni e conteggi, senza alcun testo.",
  "scf.runner.lease": "Prendi in lease e crea un Task",
  "scf.result.row": "Run SCF e risultato",
  "scf.result.title": "{key} per SCF",
  "scf.result.what":
    "Invia a SCF spedisce questi commit e ciò che è elencato qui. SCF li verifica e li consegna da sé. Restituiscilo chiude il run in SCF come fallito, non invia lavoro e lo lascia nel worktree.",
  "scf.result.commits": "Commit",
  "scf.result.range": "{n} da {base}, inviati come {branch}",
  "scf.result.each": "Ogni commit va con la propria modifica, anche ciò che un commit successivo ha tolto",
  "scf.result.commit": "{id} di {author}",
  "scf.result.committed": "{id} di {author}, commit fatto da {committer}",
  "scf.result.summary": "Riepilogo",
  "scf.result.model": "Modello",
  "scf.result.isolation": "Isolamento",
  "scf.result.tools": "Strumenti usati",
  "scf.result.notObserved": "Non osservato, quindi non dichiarato",
  "scf.result.notText": "Non è testo.",
  "scf.result.ask": "Chiedi a SCF",
  "scf.result.giveBack": "Restituiscilo",
  "scf.result.send": "Invia a SCF",
  "scf.lease.card": "Run SCF {id}: {words}",
  "integrations.scf": "Swarm Code Factory (SCF)",
  "integrations.scf.url": "Server SCF",
  "integrations.scf.tokenEnv": "Variabile del token",
  "integrations.scf.tokenLine": "Tervin conserva il nome e legge il valore quando si connette.",
  "integrations.scf.mcp":
    "Il server MCP di SCF parla HTTP, e Tervin passa un server HTTP a un agente ACP che dichiara di supportarlo. Salvare qui non ne aggiunge alcuno: scrivilo in {file} come tipo http, con il suo url e bearerTokenEnv che nomina questa variabile.",
  "integrations.scf.sends":
    "Invia solo su pressione: una lettura tramite scf-cli o forge-cli, la lettura di un'approvazione o la tua risposta, il testo di un Task quando lo avvii in SCF, o il flusso di eventi di un run mentre lo segui. Se prendi un run SCF su questo Mac, invia anche rinnovi del lease e i nomi degli strumenti, le decisioni e i conteggi dell'agente finché il lease termina, e i commit quando premi Invia a SCF. Un token passa solo come quella variabile o come header bearer.",
  "grill.row": "Sottoponi a Grill questo Task",
  "grill.noSpec": "Grill ha bisogno di una Spec a cui agganciare le sue domande",
  "grill.assumed": "presunto",
  "grill.assumed.line": "Il Grill di {task} ha risposto a questo da sé: {option}. {reason}",
  "grill.overturn": "Ribalta",
  "grill.overturn.why":
    "La registra come domanda aperta. Sotto questa Spec non parte alcun avvio o run di implementazione finché non riceve risposta.",
  "grill.overturned": "Registrata come domanda aperta.",
  "grill.busy": "Qualcos'altro su questa Spec è ancora in esecuzione.",
  "grill.raw": "il resto della risposta di Grill, come scritto",
  "grill.whole": "l'intera risposta",
  "grill.asked": "Chiesto dal Grill di {task}",
  "grill.asked.gone": "Chiesto da un Grill di un Task poi eliminato",
  "grill.recommends": "Consiglia {option}: {reason}",
  "grill.evidence": "Cita: {evidence}",
  "grill.proof": "La risposta diventa anche un criterio non soddisfatto del Task.",
  "grill.unread":
    "Non è stato possibile leggere tutte le domande così come sono state poste, quindi le loro opzioni non sono mostrate.",
  "orbit.run": "Esegui con Orbit",
  "orbit.resume": "Riprendi run Orbit",
  "orbit.card": "Run Orbit {id}. Fai clic per selezionare questo Task.",
  "orbit.pill.running": "In esecuzione",
  "orbit.pill.waiting_on_you": "In attesa di te",
  "orbit.pill.paused": "In pausa",
  "orbit.pill.failed": "Fallito",
  "orbit.cost": "${amount}",
  "orbit.name": "Orbit",
  "orbit.check": "Controlla Orbit",
  "orbit.check.why":
    "Esegui orbit doctor per controllare questo repository e vedere le correzioni proposte. Se il repository ha .orbit/config.yaml, controlla Orbit dal foglio Esegui con Orbit di un Task, dopo aver letto il file.",
  "orbit.check.sheet": "Doctor esegue i provider nominati da questo file; parte solo con questa pressione.",
  "orbit.config": ".orbit/config.yaml, come Orbit lo leggerà",
  "orbit.tests": "test:",
  "orbit.checking": "Controllo di Orbit…",
  "orbit.version": "Orbit {version}",
  "orbit.mode": "Modalità",
  "orbit.mode.supervised": "supervisionato",
  "orbit.mode.autonomous": "autonomo",
  "orbit.detach": "Scollega",
  "orbit.goal": "Obiettivo",
  "orbit.spec": "Spec",
  "orbit.command": "Riga di comando",
  "orbit.install": "Comando di installazione",
  "orbit.checks": "Controlli",
  "orbit.digest": "SHA-256 di .orbit/config.yaml",
  "orbit.leaves": "Cosa lascia questa macchina",
  "orbit.reading": "Lettura dell'anteprima di Orbit…",
  "orbit.retry": "Rileggi l'anteprima",
  "orbit.launch": "Avvia con Orbit",
  "orbit.launching": "Avvio con Orbit…",
  "orbit.cancel": "Annulla",
  "orbit.question.since": "Run Orbit {id}, BLOCKED dalle {time}",
  "orbit.question.blocked": "Run Orbit {id}, BLOCKED",
  "orbit.question.note": "Run Orbit, parcheggiato finché non rispondi; nulla è in esecuzione",
  "orbit.question.specs": "Apri Spec",
  "orbit.question.answer": "Rispondi qui; orbit decide lo registra per il run {id}.",
  "orbit.question.recorded": "Registrato da orbit come {id}.",
  "orbit.trace": "Traccia di {id}, come dichiarata da orbit",
  "orbit.criterion": "{text} · orbit: {status}, {n, plural, one {# artefatto} other {# artefatti}}",
  "orbit.own": "Orbit ha aggiunto {n, plural, one {# criterio} other {# criteri}} di suo",
  "orbit.range": "Modifiche per intervallo {range}",
  "orbit.cut":
    "Approva e unisci crea il branch {branch} sul candidato {candidate} di Orbit, lo schiaccia in {target} ed elimina quel branch. Se è in attesa un'altra approvazione, o {target} è andato avanti, aspetta nella coda di merge in un checkout proprio.",
  "orbit.cut.delivered":
    "Orbit ha lasciato gli stessi file sul branch {branch}. Quel branch è di Orbit e viene conservato.",
  "orbit.cut.kept": "Il precedente worktree {path} del Task non è ciò che viene unito, ed è conservato.",
  "orbit.cut.done":
    "Unito il candidato {candidate} di Orbit come un unico commit squash; il branch {branch} è stato eliminato.",
  "orbit.report.loading": "Attesa del rapporto di Orbit su questo run",
  "orbit.diff.title": "Candidato di Orbit",
  "orbit.diff.loading": "Attesa del diff del candidato di Orbit",
  "orbit.diff.failed": "Non è stato possibile leggere il diff del candidato di Orbit: {why}",
  "orbit.diff.again": "Rileggi il diff del candidato",
  "orbit.diff.below":
    "Il diff qui sotto è il candidato di Orbit rispetto al commit da cui il suo run è partito: ciò che Approva e unisci schiaccia. Il lavoro senza commit in questo checkout non vi è incluso.",
  "orbit.diff.not":
    "Il diff qui sotto sono le modifiche dell'albero di lavoro e dell'indice di questo checkout, non il candidato di Orbit.",
  "orbit.verify": "Verifica con Orbit",
  "orbit.verifying": "Attesa della verifica di Orbit",
  "orbit.recording": "Registrazione del verdetto",
  "orbit.override": "Motivo per approvare nonostante la verifica di Orbit",
  "orbit.override.required": "Scrivi un motivo per approvare nonostante la verifica di Orbit.",
  "history.view.runs": "Run",
  "history.view.decisions": "Decisioni",
  "history.view.label": "Cosa mostra la Cronologia",
  "nav.places": "Luoghi",
  "nav.search": "Cerca",
  "nav.more": "Altro",
  "nav.more.on": "Altro, su {place}",
  "nav.surface": "Superficie",
  "waiting.label": "In attesa di te",
  "waiting.none": "Nulla è in attesa di te",
  "waiting.agents": "{n, plural, one {# agente è} other {# agenti sono}} in attesa di te",
  "waiting.commands": "{n, plural, one {# comando è} other {# comandi sono}} in attesa di te",
  "waiting.command": "Un comando che hai eseguito",
  "waiting.kind.approval": "approvazione",
  "waiting.kind.question": "domanda",
  "waiting.kind.plan": "piano",
  "waiting.kind.review": "review",
  "waiting.kind.waiting": "in attesa",
  "problem.count": "{n, plural, one {# problema} other {# problemi}}",
  "problem.daemonLost":
    "Tervin non riesce a raggiungere il demone che tiene questi riquadri: {reason}. Non può dire se i loro comandi siano ancora in esecuzione.",
  "problem.deliveryFailed": "Una notifica {channel} non è arrivata: {outcome}",
  "problem.logErrors":
    "{n, plural, one {# errore} other {# errori}} registrati dall'ultima apertura di Diagnostica",
  "problem.remoteEnded": "La sessione verso {host} è terminata",
  "app.notice.planReady":
    "Un piano è pronto per la tua decisione. È elencato in cima alla barra laterale e sotto Spec nella Board.",
  "app.waiting.title": "Apre la superficie Agenti.",
  "app.trigger.suppressed":
    "Un trigger sta trovando corrispondenze nell'output più velocemente di quanto Tervin le riporti. Alcune corrispondenze non sono state mostrate.",
  "app.rail.agents": "Thread al lavoro, e Thread fermi in attesa di te. La superficie Agenti li elenca.",
  "app.rail.tasks": "Lavoro in background avviato da Tervin, compreso quello terminato.",
  "app.rail.mode":
    "La modalità che questa sessione dichiara di usare. Non ne ha elencato alcuna descrizione.",
  "app.rail.back": "Torna alla superficie, al Thread e al riquadro da cui sei venuto.",
  "app.rail.decisions": "{n, plural, one {# decisione} other {# decisioni}}",
  "app.remote.ended": "La sessione su questo host è terminata. Riconnetti nel riquadro ne avvia una nuova.",
  "app.remote.pending": "Tervin ha chiesto una sessione su questo host e non ha ricevuto risposta.",
  "app.remote.other": "Questo riquadro gira su un'altra macchina.",
  "app.remote.noHost":
    "Per questo riquadro non è stato dichiarato alcun altro host. Un ssh avviato da uno script o da una shell al suo interno non si vede, quindi conta come questa macchina.",
  "clipboardRead.ask":
    "Un programma in {at}, su {where}, chiede di leggere gli appunti: {bytes, plural, one {# byte} other {# byte}} di testo. Se li consegni, il programma li ha per intero.",
  "clipboardRead.offer":
    "Un programma in {at} ha chiesto di leggere gli appunti ed è stato rifiutato: è su {where}, che non può chiedere. Se gli permetti di chiedere, rispondi comunque ogni volta.",
  "clipboardRead.refuse": "Rifiuta",
  "clipboardRead.handOver": "Consegna",
  "clipboardRead.keepRefusing": "Continua a rifiutare",
  "clipboardRead.mayAsk": "Permetti a quell'host di chiedere",
  "clipboardRead.refused":
    "Un programma in {at} ha chiesto di leggere gli appunti. Non è stato consegnato nulla: {why}",
  "clipboardRead.why.not-in-front": "questa finestra non era in primo piano.",
  "clipboardRead.why.no-place-to-ask":
    "Tervin non può chiedere riguardo a un riquadro tenuto da tmux o al terminale rapido.",
  "clipboardRead.why.unknown-host": "è su una macchina che Tervin non sa nominare.",
  "clipboardRead.why.no-command": "la sua shell non dice a Tervin quale comando abbia chiesto.",
  "clipboardRead.why.bad-request": "ha nominato appunti che non esistono.",
  "clipboardRead.why.no-text": "gli appunti non contengono testo.",
  "clipboardRead.why.too-large": "il testo è più grande di 256 KB.",
  "clipboardRead.why.timed-out": "nessuno ha risposto entro 30 secondi.",
  "clipboardRead.why.program-gone": "il programma è terminato.",
  "clipboardRead.why.clipboard-changed": "gli appunti sono cambiati dopo la domanda.",
  "app.notice.noPaneToClose": "Nessun riquadro ha il focus, quindi non ce n'è uno da chiudere.",
  "app.notice.noTabToClose": "Nessuna scheda è aperta, quindi non ce n'è una da chiudere.",
  "app.notice.nothingToReopen":
    "Nell'ultimo minuto non è stato chiuso nulla, quindi non c'è nulla da riaprire.",
  "app.notice.noPaneForText": "Nessun riquadro ha il focus, quindi non c'è dove inviare il testo.",
  "app.notice.noShellForText":
    "Il riquadro con il focus non ha una shell raggiungibile da questa finestra, quindi non è stato inviato nulla.",
  "app.notice.notOneLine":
    "Il comando è di più di una riga, e un riquadro esegue ogni riga terminata da un'interruzione, quindi non è stato digitato nulla e nulla è stato eseguito.",
  "app.notice.controlCharacter":
    "Il testo contiene un carattere di controllo, che una shell legge come una pressione di tasto e alcuni dei quali eseguono la riga, quindi non è stato digitato nulla e nulla è stato eseguito.",
  "app.notice.completionDoesNotExtend":
    "Questo completamento non inizia con la parola al prompt, quindi digitarlo significherebbe cancellare prima quella parola, e cosa cancelli Backspace lo decidono le associazioni di tasti della tua shell, che Tervin non vede. Non è stato digitato nulla e nulla è stato eseguito.",
  "app.notice.dropNoShell":
    "Il riquadro su cui sono stati rilasciati i file non ha una shell raggiungibile da questa finestra, quindi non è stato digitato nulla.",
  "app.notice.storedCommandNoShell":
    "Il riquadro in cui è stato ripristinato questo comando non ha una shell raggiungibile da questa finestra, quindi non è stato digitato.",
  "app.toast.storedCommand":
    "“{title}” ha un comando in attesa. Digitalo lo mette al prompt del riquadro. Nessun Return viene inviato con esso; valgono le associazioni di tasti della tua shell. Il comando: {command}",
  "app.toast.storedCommand.type": "Digitalo",
  "app.toast.resumeAgent":
    "In “{title}” è stata vista una sessione di Claude Code prima del riavvio di Tervin. Digitalo mette al prompt del riquadro il comando che la continua. Nessun Return viene inviato con esso; valgono le associazioni di tasti della tua shell. Eseguirlo può consumare token. Il comando: {command}",
  "app.toast.heldCommand":
    "“{title}” è stato aperto con un comando che può avviare un agente, quindi Tervin non lo ha avviato da solo. Digitalo lo mette al prompt del riquadro. Nessun Return viene inviato con esso; valgono le associazioni di tasti della tua shell. Eseguirlo può consumare token. Il comando: {command}",
  "app.notice.noThreadToInterrupt": "Nessun Thread è selezionato, quindi non c'è un turno da interrompere.",
  "app.notice.noPaneToClear": "Nessun riquadro ha il focus, quindi non c'è un terminale da pulire.",
  "app.notice.directoryGone": "{gone} non c'è, quindi questa shell è partita in {root}.",
  "app.notice.noPaneWaiting": "Nessun altro riquadro è in attesa di te.",
  "app.notice.nothingToArrange": "Nulla da disporre: questa scheda ha un solo riquadro.",
  "app.notice.programNotification": "Un programma in un riquadro: {text}",
  "app.notice.programNotificationEmpty": "Un programma in un riquadro ha inviato una notifica.",
  "app.notice.ctlActed": "{actor} ha eseguito {verb} tramite il controllo esterno.",
  "app.notice.ctlSplitRefused":
    "Nessun riquadro è stato aperto: {actor} ha chiesto {verb} in una scheda che tmux dispone. Quella la divide tmux.",
  "app.notice.ctlCloseRefused":
    "Non è stato chiuso nulla: {actor} ha chiesto {verb}, e qualcosa è partito o la scheda è cambiata dopo che Tervin ha guardato.",
  "app.notice.noPaneToSelect": "Nessun riquadro ha il focus, quindi non c'è un terminale in cui selezionare.",
  "app.notice.noPaneForBlocks":
    "Nessun riquadro ha il focus, quindi non ci sono confini di comando tra cui muoversi.",
  "app.notice.noBlockBoundaries":
    "In questo riquadro non sono ancora stati registrati confini di comando, quindi non c'è nulla tra cui muoversi.",
  "menu.label": "Menu dell'applicazione",
  "menu.title":
    "Tervin: questa build, e dove si trovano le sue impostazioni, la tastiera, il log e la documentazione.",
  "menu.heading": "Tervin",
  "menu.version": "Versione {version}",
  "menu.newer": "È stato pubblicato Tervin {latest}",
  "menu.settings": "Impostazioni",
  "menu.settings.title": "Apre le Impostazioni sopra la superficie in cui sei.",
  "menu.keyboard": "Scorciatoie da tastiera",
  "menu.welcome": "Benvenuto in Tervin",
  "welcome.title": "Benvenuto in Tervin",
  "welcome.close": "Ho capito",
  "menu.keyboard.title": "Apre il riferimento della tastiera: ogni associazione, com'è ora.",
  "menu.log": "Log di debug",
  "menu.log.title":
    "Apre Debug: le righe che questa finestra ha tenuto in memoria. Gli eventi stessi sono su disco.",
  "menu.docs": "Documentazione",
  "menu.releases": "Note di rilascio",
  "menu.issues": "Segnala un problema",
  "menu.external.title": "Apre {url} nel tuo browser, o nell'app che hai scelto.",
  "menu.external.none": "Questa build non ha un apritore, quindi non si può passare un link al browser.",
  "inspector.label": "Ispettore del contesto",
  "inspector.noThread": "Nessun Thread",
  "inspector.tierUnknown": "Livello sconosciuto",
  "inspector.pin.unpinHeld":
    "Segui di nuovo il Thread attivo. La domanda spostata qui tiene in vista questo Thread finché non riceve risposta.",
  "inspector.pin.unpin": "Segui di nuovo il Thread attivo",
  "inspector.pin.pinHeld":
    "Tieni questo Thread nell'ispettore dopo che la domanda spostata qui ha ricevuto risposta",
  "inspector.pin.pin": "Tieni questo Thread nell'ispettore mentre il focus si sposta",
  "inspector.pin.on": "Sblocca",
  "inspector.pin.off": "Fissa",
  "inspector.close": "Chiudi l'ispettore",
  "inspector.close.label": "Chiudi",
  "inspector.risk": "rischio {level}",
  "inspector.observed": "osservato",
  "inspector.observed.why":
    "Tervin ha classificato e registrato questa azione, e può fermare l'intero Thread, ma scegliere Nega qui non impedisce questa particolare azione.",
  "inspector.deny": "Nega",
  "inspector.approve": "Approva una volta",
  "inspector.acknowledge": "Prendi atto",
  "inspector.deciding": "Registrazione della tua decisione…",
  "inspector.allDecisions": "Tutte le decisioni",
  "inspector.allDecisions.why": "La richiesta completa: un comando modificabile e gli ambiti più ampi.",
  "inspector.activity": "Attività",
  "inspector.changedFiles": "File modificati",
  "inspector.noGitStatus": "Nessuno stato git.",
  "inspector.noChanges": "Nessuna modifica senza commit.",
  "inspector.openFile": "Apri {path} in Review",
  "inspector.openDirectory": "Tutto ciò che non è tracciato sotto {path}, in Review",
  "inspector.moreFiles": "Altri {n} in Review",
  "inspector.allFiles": "Ogni file modificato, con il suo diff",
  "inspector.state.waitingForPermission":
    "In attesa di un permesso. Tervin non ha alcuna richiesta per questo Thread, quindi questo pannello non può mostrare la domanda.",
  "inspector.state.awaitingInput":
    "L'agente ha fatto una domanda. Si risponde dalla casella del messaggio nella superficie Agenti.",
  "inspector.state.reviewRequired": "Finito e in attesa di una review di ciò che ha modificato.",
  "inspector.state.completed": "Finito. Nulla è in attesa di te.",
  "inspector.state.failed":
    "Fallito. La cronologia degli eventi nella superficie Agenti ne riporta il motivo.",
  "inspector.state.interrupted": "Fermato. Nulla è in attesa di te.",
  "inspector.state.disconnected": "Tervin non è più connesso a questa sessione. Nulla è in attesa di te.",
  "inspector.state.unknown": "Tervin non ha ricevuto notizie da questo Thread.",
  "inspector.state.idle": "Inattivo. Nulla è in attesa di te.",
  "inspector.state.derived": "{label}. Nulla è in attesa di te.",
  "inspector.block.label": "Block",
  "inspector.block.note": "Nota",
  "inspector.block.clear": "Cancella",
  "inspector.block.clear.why": "Smetti di mostrare questo Block. Il pannello torna al Thread in primo piano.",
  "inspector.block.output": "Output",
  "inspector.block.reading": "L'anteprima salvata, mentre si legge l'output completo.",
  "inspector.block.full": "L'intero output, come è stato salvato quando il comando è terminato.",
  "inspector.block.unreadable":
    "Non è stato possibile leggere l'output completo: {reason}. Sopra c'è l'anteprima salvata.",
  "inspector.block.empty": "Questo comando non ha prodotto output.",
  "workspace.label": "Directory del progetto",
  "workspace.header.at": ".tervin/ in {root}",
  "workspace.header.reading": "Lettura di .tervin/…",
  "workspace.close": "Chiudi",
  "workspace.truncated":
    "La ricerca si è fermata al suo limite, quindi questo è solo una parte di ciò che c'è e non tutto.",
  "workspace.member.workflow": "Workflow",
  "workspace.member.notebook": "Notebook",
  "workspace.member.savedCommands": "Comandi salvati",
  "workspace.member.layout": "Configurazione di avvio",
  "workspace.member.triggers": "Trigger",
  "workspace.member.sidecars": "Programmi di contorno",
  "workspace.member.routing": "Regole di instradamento",
  "workspace.member.policy": "Regole per Tervin Rules",
  "workspace.policy.rules": "{n, plural, one {# regola} other {# regole}}",
  "settings.section.sidecars":
    "Programmi che il file .tervin/sidecars.toml di questo progetto chiede a Tervin di tenere in esecuzione.",
  "settings.section.extensions":
    "Palette, workflow, comandi salvati e programmi che hai installato da una cartella o da un indirizzo Git.",
  "extensions.about":
    "Un'estensione è una cartella di file che Tervin copia e conserva per te, qualunque sia il progetto aperto. Può anche eseguire un programma, che parte solo quando premi Avvia. Un workflow di un'estensione lo avvii tu, e ogni passo passa da Tervin Rules.",
  "extensions.heading.installed": "Installate",
  "extensions.heading.notUsed": "Tervin non le usa",
  "extensions.heading.add": "Aggiungi un'estensione",
  "extensions.loading": "Lettura delle estensioni installate.",
  "extensions.none": "Nessuna estensione installata.",
  "extensions.unread":
    "Tervin non ha potuto leggere quali estensioni sono installate, quindi un elenco qui può essere più vecchio.",
  "extensions.unread.again": "Rileggi l'elenco",
  "extensions.switch": "Usa {id}",
  "extensions.switchedOff": "{id} è disattivata. Nulla di essa viene offerto o avviato.",
  "extensions.stillNotUsed": "{id} non è in uso. {why}",
  "extensions.busy": "Tervin sta ancora facendo ciò che hai premuto prima. Premi di nuovo quando ha finito.",
  "extensions.switchedOn": "{id} è attiva. Non è stato avviato nulla.",
  "extensions.pick": "Installa da una cartella",
  "extensions.git.address": "Indirizzo Git",
  "extensions.git.revision": "Commit, branch o tag",
  "extensions.git.pick": "Installa da un indirizzo Git",
  "extensions.git.about":
    "Tervin contatta quell'indirizzo solo quando premi il pulsante. Non invia alcun accesso. Per un indirizzo github.com chiede anche ad api.github.com il numero del repository, per proprietario e nome, così un controllo successivo può capire se il nome appartiene a un altro repository. Non cerca un commit più recente finché non premi Cerca un aggiornamento.",
  "extensions.git.reading": "Lettura di {address}",
  "extensions.fromUnknown": "Tervin non ha alcun registro della provenienza di questi file.",
  "extensions.fromSource": "Installata da {source}, {when}.",
  "extensions.update.check": "Cerca un aggiornamento",
  "extensions.update.check.label": "Cerca un aggiornamento per {id}",
  "extensions.update.revision": "Commit, branch o tag di {id}",
  "extensions.update.none": "{id}: nessun file è diverso. I file in {source} sono quelli che hai.",
  "extensions.update.title": "Aggiornare {id} da {was} a {now}?",
  "extensions.update.take": "Aggiorna",
  "extensions.update.leave": "Lascia com'è",
  "extensions.update.until":
    "La versione {version} resta installata finché non premi Aggiorna. Tervin poi la conserva, così puoi tornarci.",
  "extensions.update.untilSame":
    "La versione {version} resta installata finché non premi Aggiorna. I file sono gli stessi, quindi cambia la provenienza che Tervin indica e non conserva nulla a cui tornare.",
  "extensions.update.untilProgram":
    "Il suo programma resta com'è fino ad allora. Aggiorna prima lo ferma, e non avvia nulla.",
  "extensions.update.anotherRepository":
    "Questo è un repository diverso da quello da cui hai installato. Il numero di GitHub era {was} ed ora è {now}, quindi trattalo come un nuovo editore: leggi tutto ciò che contiene come faresti la prima volta.",
  "extensions.update.elsewhere":
    "Questi file non provengono da dove provengono quelli installati. Quelli venivano da {source}. Trattalo come un nuovo editore: leggi tutto ciò che contiene come faresti la prima volta.",
  "extensions.update.sameRepository": "Il numero di GitHub per il repository è ancora {now}.",
  "extensions.update.notKnown": "Non si sa se sia ancora lo stesso editore.",
  "extensions.update.wider": "Arriverebbe a più cose della versione che hai:",
  "extensions.update.asks": "Chiede ora a Tervin in più:",
  "extensions.update.off": "L'avevi disattivata, e resta disattivata.",
  "extensions.update.dropped": "Non chiede più:",
  "extensions.update.program.new":
    "La versione {version} non aveva un programma. Questa esegue un programma:",
  "extensions.update.program.gone": "Non esegue più un programma. Questo era il suo comando:",
  "extensions.update.program.was": "Il suo comando è cambiato. Era:",
  "extensions.update.program.now": "Sarebbe:",
  "extensions.update.nothingNew": "Non chiede a Tervin nulla di nuovo, e il suo comando è lo stesso.",
  "extensions.update.noFile": "Nessun file è diverso dalla versione {version}.",
  "extensions.update.files":
    "{n, plural, one {# file è diverso} other {# file sono diversi}} dalla versione {version}.",
  "extensions.update.everything": "Tutto ciò che c'è nella versione {version}",
  "extensions.update.differs": "Cosa è diverso dalla versione {version}",
  "extensions.update.added": "Nuovo file.",
  "extensions.update.gone": "Rimosso.",
  "extensions.update.madeExecutable": "Ora può essere eseguito come programma.",
  "extensions.update.notExecutable": "Non può più essere eseguito come programma.",
  "extensions.update.sameBytes": "Il contenuto è lo stesso.",
  "extensions.update.notText": "Non è testo, quindi Tervin non può mostrare cosa è cambiato.",
  "extensions.update.tooLong":
    "Non mostrato: questa differenza è oltre ciò che Tervin disegna in una pagina.",
  "extensions.update.notCompared": "Non mostrato: Tervin non ha potuto confrontare il testo.",
  "extensions.update.failed": "Tervin non ha potuto confrontare il testo dei file. {why}",
  "extensions.update.hash.was": "SHA-256 prima: {hash}",
  "extensions.update.hash.now": "SHA-256 ora: {hash}",
  "extensions.previous":
    "Tervin conserva la versione precedente a questa, {version}, da {source}. SHA-256 {digest}.",
  "extensions.previous.back": "Torna a {version}",
  "extensions.previous.back.label": "Torna alla versione {version} di {id}",
  "extensions.previous.done": "{id} è di nuovo alla {version}. Non è stato avviato nulla.",
  "extensions.source.git": "{address} al commit {commit}",
  "extensions.source.folder": "la cartella {folder}",
  "extensions.source.unknown": "un luogo di cui Tervin non ha registro",
  "extensions.dataOnly": "Solo dati",
  "extensions.runsProgram": "Esegue un programma",
  "extensions.kindUnknown": "Non si sa se esegue un programma",
  "extensions.program.warning":
    "Esegue un programma con il tuo utente. Tervin non ferma ciò che quel programma fa da sé.",
  "extensions.program.confined":
    "macOS tiene questo programma lontano dai tuoi file e dalla rete. Tervin l'ha controllato su questo Mac all'avvio. Il programma può leggere la propria cartella e quelle di macOS, Xcode e Homebrew, e scrivere in una cartella propria.",
  "extensions.program.confined.network":
    "Può usare la rete, compresi i server su questo Mac. macOS lo tiene lontano dai tuoi file.",
  "extensions.program.confined.unchecked":
    "Esegue un programma che macOS deve tenere lontano dai tuoi file e dalla rete. Tervin lo controlla su questo Mac prima di avviare il programma, e non lo avvia se il controllo fallisce.",
  "extensions.program.confined.network.unchecked":
    "Esegue un programma che può usare la rete, compresi i server su questo Mac, e che macOS deve tenere lontano dai tuoi file. Tervin lo controlla su questo Mac prima di avviare il programma, e non lo avvia se il controllo fallisce.",
  "extensions.program.network.asked": "Chiede di usare la rete, compresi i server su questo Mac.",
  "extensions.program.starts":
    "L'installazione non lo avvia. Lo avvii tu qui in Impostazioni, e Tervin Rules decidono questo comando ogni volta. Rimuovere l'estensione lo ferma, ma Tervin non sa cosa abbia scritto altrove.",
  "extensions.program.asks": "Cosa può chiedere a Tervin:",
  "extensions.program.asksNothing": "Non chiede nulla a Tervin.",
  "extensions.program.switches":
    "Cosa può chiedere a Tervin. Ciò che disattivi viene rifiutato dalla chiamata successiva. Un interruttore non cambia ciò che il programma fa da sé.",
  "extensions.program.switch": "{ask}, per {id}",
  "extensions.program.reason": "Il motivo dell'autore:",
  "extensions.program.start.label": "Avvia il programma di {id}",
  "extensions.program.stop.label": "Ferma il programma di {id}",
  "extensions.program.log.label": "Log di {id}",
  "extensions.program.loading": "Lettura dello stato del programma.",
  "extensions.program.unread": "Tervin non ha potuto leggere lo stato del programma: {why}",
  "extensions.executable": "Può essere eseguito come programma",
  "extensions.summary":
    "{palettes, plural, one {# palette} other {# palette}}, {workflows, plural, one {# workflow} other {# workflow}}, {commands, plural, one {# comando salvato} other {# comandi salvati}}.",
  "extensions.notUsed": "Non in uso.",
  "extensions.again": "Leggi i suoi file",
  "extensions.again.label": "Rileggi i file di {id}",
  "extensions.remove": "Rimuovi",
  "extensions.remove.label": "Rimuovi {id}",
  "extensions.installed": "Installata {id}.",
  "extensions.removed":
    "Rimossa {id}. Tervin ha eliminato la sua copia, la versione precedente se ne conservava una, e l'eventuale cartella privata creata per essa, e nient'altro.",
  "extensions.bytes": "{n, plural, one {# byte} other {# byte}}",
  "extensions.adds.manifest": "Dà il nome all'estensione.",
  "extensions.adds.program": "Il programma che esegue.",
  "extensions.adds.palette": "Palette del terminale:",
  "extensions.adds.workflow": "{n, plural, one {Workflow con # comando:} other {Workflow con # comandi:}}",
  "extensions.adds.commands": "{n, plural, one {# comando salvato.} other {# comandi salvati.}}",
  "extensions.adds.nothing": "Non aggiunge nulla. Viene copiato con il resto.",
  "extensions.sheet.title": "Installare {id} {version}?",
  "extensions.sheet.adds": "Cosa aggiunge",
  "extensions.sheet.program": "Il suo programma",
  "extensions.sheet.noProgram": "Il suo manifest non nomina alcun programma.",
  "extensions.sheet.files": "I suoi file",
  "extensions.sheet.off": "Hai disattivato {id}. Resta disattivata finché non la attivi.",
  "extensions.file.hash": "SHA-256 {hash}",
  "extensions.sheet.what":
    "{n, plural, one {Questo è il # file} other {Questi sono tutti i # file}} nella cartella. Tervin li copia, e nessuno li ha revisionati per te. Se una delle copie cambia in seguito, Tervin smette di usare l'estensione e ti chiede di nuovo.",
  "extensions.sheet.from": "Da {address} al commit {commit}.",
  "extensions.sheet.whatGit":
    "{n, plural, one {Questo è il # file} other {Questi sono tutti i # file}} a quel commit. Tervin li copia, e nessuno li ha revisionati per te. Se una delle copie cambia in seguito, Tervin smette di usare l'estensione e ti chiede di nuovo.",
  "extensions.sheet.replaces":
    "Hai già {id}, e quella copia non è in uso, quindi Tervin non confronta questi file con essa. Installando questa la sostituisci.",
  "extensions.sheet.digest": "SHA-256 su ogni nome, ogni byte e quali file possono essere eseguiti: {digest}",
  "extensions.sheet.install": "Installa",
  "extensions.sheet.cancel": "Annulla",
  "extensions.sheet.listed":
    "Elencata dal catalogo a {address}. I file corrispondono agli hash del catalogo. Nessuno ha revisionato il codice per te.",
  "extensions.revoked":
    "Il catalogo a {by} ha revocato questi file, come Tervin l'ha letto il {when}. Il motivo che dà:",
  "extensions.revoked.on": "L'hai riattivata.",
  "extensions.turnOn": "Riattiva",
  "extensions.turnOn.label": "Riattiva {id}",
  "extensions.turnedOn":
    "{id} riattivata. Un nuovo motivo da un catalogo la disattiva di nuovo. Il suo programma, se ne ha uno, non è stato avviato.",
  "catalogues.title": "Cataloghi",
  "catalogues.about":
    "Un catalogo è un elenco firmato di estensioni che qualcuno tiene in un repository Git pubblico. Tervin non ne include nessuno. Contatta un indirizzo solo quando premi un pulsante qui, quindi ciò che un catalogo revoca ti arriva solo quando lo rileggi.",
  "catalogues.loading": "Lettura dei cataloghi che hai aggiunto.",
  "catalogues.none": "Nessun catalogo in elenco.",
  "catalogues.unread": "Tervin non ha potuto leggere quali cataloghi hai aggiunto.",
  "catalogues.address": "Indirizzo del catalogo",
  "catalogues.look": "Leggi un catalogo per aggiungerlo",
  "catalogues.read": "Rileggi",
  "catalogues.read.label": "Rileggi {address}",
  "catalogues.read.when":
    "Ultima lettura il {when}. Il suo elenco è il numero {number}, con {n, plural, one {# estensione} other {# estensioni}}.",
  "catalogues.stopped":
    "La lettura del {when} è stata fermata, e ciò che era stato letto prima è conservato.",
  "catalogues.key": "Firmato con {key}",
  "catalogues.search": "Cerca nei nomi e nelle descrizioni",
  "catalogues.listed":
    "Elencata non significa revisionata: un catalogo dice dove sono i file di un'estensione, e nessuno ha revisionato il codice per te. L'elenco non dice cosa esegue un programma; lo dice la pagina che vedi prima di installare.",
  "catalogues.found": "{n, plural, one {# estensione.} other {# estensioni.}}",
  "catalogues.found.first": "Sono disegnate le prime {n}.",
  "catalogues.more": "Disegnane altre {n}",
  "catalogues.entry.from": "Da {repository}, elencata da {address}",
  "catalogues.install": "Installa",
  "catalogues.install.label": "Installa {id} {version} da {address}",
  "catalogues.sheet.title": "Aggiungere questo catalogo?",
  "catalogues.sheet.key": "L'elenco è firmato con la chiave che ha questa impronta:",
  "catalogues.sheet.means":
    "Confrontala con quella che il suo manutentore pubblica altrove. Tervin non sa di chi sia la chiave. D'ora in poi ferma una lettura che trovi un'altra chiave.",
  "catalogues.sheet.lists":
    "L'elenco è il numero {number}, con {n, plural, one {# estensione} other {# estensioni}}.",
  "catalogues.sheet.add": "Aggiungi",
  "extensions.from": "da {id}",
  "extensions.planChanged":
    "I file di {id} sono cambiati dopo che queste righe sono state elencate. Non è stato eseguito nulla. Queste sono le sue righe ora.",
  "extensions.notice":
    "L'estensione {id} non è in uso. {why} La trovi in Impostazioni, Avanzate, Estensioni.",
  "sidecars.unread": "Tervin non ha potuto leggere i sidecar di questo progetto: {why}",
  "sidecars.none": "{project} non dichiara alcun sidecar.",
  "sidecars.held": "Tervin Rules hanno chiesto se avviare {name}. Rispondi nel foglio di approvazione.",
  "sidecars.cwd": "Gira in {cwd}",
  "sidecars.file": "{path}, un file in questo repository, SHA-256 {sha}…",
  "sidecars.start": "Avvia",
  "sidecars.stop": "Ferma",
  "sidecars.log": "Log",
  "sidecars.log.whose": "Parole di {name}, come le ha stampate:",
  "sidecars.log.none": "Tervin non l'ha avviato.",
  "contributions.title": "Dai sidecar",
  "contributions.none": "Nessun sidecar ha contribuito con nulla.",
  "contributions.from": "Dal sidecar {name}",
  "contributions.badge": "Dal sidecar {name}, riguardo {target}",
  "contributions.extension.title": "Cosa mostra",
  "contributions.extension.from": "Dall'estensione {name}",
  "contributions.extension.badge": "Dall'estensione {name}, riguardo {target}",
  "contributions.said": "{from}: {text}",
  "contributions.said.warn": "{from}, come avvertimento: {text}",
  "contributions.more": "{n} altri in Impostazioni, Sidecar",
  "contributions.answer": "Rispondi alla domanda di {name}: {title}",
  "form.asks": "{name} chiede",
  "form.no_password": "Non digitare una password qui. Questo va a {name}.",
  "form.send": "Invia a {name}",
  "form.decline": "Declina",
  "form.choose": "Non scelto",
  "form.required": "{label} richiede una risposta prima di poter inviare.",
  "form.requiredMark": "(richiede una risposta)",
  "form.whole": "{label} vuole un numero intero.",
  "form.number": "{label} vuole un numero.",
  "workspace.entry.panes": " · {n, plural, one {# riquadro} other {# riquadri}}",
  "workspace.tag.notRunning": "non in esecuzione",
  "workspace.tag.notRunning.why": "Questo trigger non è in esecuzione, quindi non corrisponde a nulla.",
  "workspace.tag.offInFile": "disattivato nel file",
  "workspace.tag.offInFile.why": "Il file con commit ha disattivato questo trigger. Non corrisponde a nulla.",
  "workspace.tag.outputAttached": "output allegato",
  "workspace.tag.outputAttached.why":
    "Questo trigger chiede che l'output del comando in cui ha trovato corrispondenza venga inviato con quel prompt.",
  "workspace.tag.noOutputAttached": "nessun output allegato",
  "workspace.tag.noOutputAttached.why":
    "Non ha chiesto di allegare l'output del comando corrispondente, e quell'azione senza non fa nulla.",
  "workspace.tag.enabled": "abilitato",
  "workspace.tag.enabled.why": "Coperto dalla risposta registrata qui sotto.",
  "workspace.tag.notEnabled": "non abilitato",
  "workspace.tag.notEnabled.why":
    "Tervin l'ha trovato e non gli è stato detto che può usarlo. Il trigger corrisponde comunque; questa azione non avviene.",
  "workspace.tag.found": "trovato · non abilitato",
  "workspace.tag.found.why": "Tervin ha trovato questo file e non gli è stato detto che può usarlo.",
  "workspace.tag.matchingNow": "corrisponde ora",
  "workspace.tag.matchingNow.why":
    "Compilato all'apertura del progetto e applicato all'output di questo progetto. La risposta qui sotto decide per singola azione.",
  "workspace.tag.unreadable": "impossibile da leggere",
  "workspace.tag.unreadable.why":
    "Tervin non ha potuto leggere questo file, quindi qui non c'è nulla da abilitare.",
  "workspace.action.runs": "Esegue",
  "workspace.action.startsThread": "Avvia un Thread",
  "workspace.action.highlight": "Evidenzia la riga",
  "workspace.action.notify": "Lo segnala",
  "workspace.action.capture": "Lo annota sul Block",
  "workspace.active.highlight":
    "Non eseguita: nulla in questa build evidenzia una riga dentro un riquadro. Il segno che una corrispondenza lascia è la nota sul suo Block.",
  "workspace.active.notify":
    "Già attiva: una riga nella barra degli avvisi con il nome di questo trigger da questo file. Non esegue nulla e non invia nulla.",
  "workspace.active.capture": "Già attiva: non esegue nulla e non invia nulla.",
  "workspace.reach.notebook.prose": "Solo testo: questo notebook non ha celle di comando.",
  "workspace.reach.notebook.cells": "Celle di comando, eseguite una alla volta dal pannello Notebook.",
  "workspace.reach.savedCommands":
    "Elencati qui e non adottati: Comandi salvati offre quelli che hai salvato su questa macchina. Abilitare non aggiunge questi.",
  "workspace.reach.layout":
    "Si apre solo da qui, con Review: elenca la directory e il comando di ogni riquadro, e scarta tutto ciò che il file indica di eseguire, prima che si apra qualcosa, e nulla si apre finché non premi Apri lì. Per leggerlo serve questa directory abilitata. Connessioni → Configurazioni di avvio offre solo quelle salvate su questa macchina.",
  "workspace.layout.review": "Review",
  "workspace.reach.sidecars":
    "Programmi che questo progetto chiede a Tervin di tenere in esecuzione. Abilitare non ne avvia nessuno: ognuno parte solo quando premi Avvia in Impostazioni, Avanzate, Sidecar, con il controllo esterno attivo, e la sua riga di comando passa comunque da Tervin Rules. Ciò che un sidecar invia sulla rete è affar suo, e Tervin non lo osserva.",
  "workspace.reach.routing":
    "Regole che propongono a quale agente va un Task. Abilitare permette alle regole attive di scegliere l'agente prima del tuo, tra i tuoi profili; una regola nomina un runtime e nient'altro, e non esegue nulla.",
  "workspace.reach.policy":
    "Non coperto dall'abilitazione di questa directory. Impostazioni, Approvazioni dice quali di queste regole sono in vigore, ed è lì che si approva una regola che consente.",
  "workspace.reach.policy.allows":
    "{n, plural, one {# di esse consente, ed è} other {# di esse consentono, e sono}} in vigore solo finché hai approvato lì i byte esatti di questo file.",
  "workspace.routing.keywords": "quando il Task dice",
  "workspace.routing.categories": "o per la categoria",
  "workspace.routing.off.why": "Il file con commit ha disattivato questa regola. Non sceglie nulla.",
  "workspace.routing.always": "mai da sé: nessuna parola chiave né categoria",
  "workspace.decision.rules":
    "{lines} e {n, plural, one {# regola di instradamento} other {# regole di instradamento}}",
  "workspace.reach.triggers":
    "Questi stanno corrispondendo all'output di questo progetto ora. Abilitare copre solo le due azioni che escono dal riquadro: eseguire un comando e avviare un Thread con l'output del comando corrispondente allegato. Un comando eseguito da un trigger passa comunque da Tervin Rules, come uno digitato da te.",
  "workspace.stale":
    "Questi file sono cambiati da quando li hai abilitati il {when}, quindi quella risposta non copre più ciò che c'è sopra. Nulla da qui gira o parte finché non sono stati riletti.",
  "workspace.stale.matching":
    " {n, plural, one {Il suo # trigger sta} other {I suoi # trigger stanno}} ancora corrispondendo all'output di questo progetto, il che non esegue nulla.",
  "workspace.unattended.lead": "Cosa avvia l'abilitazione senza di te: ",
  "workspace.unattended.runs": "{n, plural, one {# comando} other {# comandi}} che un trigger qui esegue",
  "workspace.unattended.threads": "{n, plural, one {# Thread} other {# Thread}} che un trigger qui avvia",
  "workspace.unattended.and": ", e ",
  "workspace.unattended.rules":
    ". Un trigger scatta quando un modello corrisponde all'output di questo progetto, senza nessuno presente. Un comando che esegue viene sottoposto a Tervin Rules come ogni altro: fermano ciò che una regola nomina e ciò che il classificatore chiama rischioso, e consentono il resto senza chiedere.",
  "workspace.unattended.output":
    " Un Thread che chiede anche di allegare l'output del comando corrispondente invia quell'output a qualunque agente lo esegua; è l'unica cosa in questa directory che lascia questa macchina.",
  "workspace.decision.lines": "{n, plural, one {questa # riga di comando} other {queste # righe di comando}}",
  "workspace.decision.above": "ciò che c'è sopra",
  "workspace.decision.notPolicy": "{lines}, non policy.yaml",
  "workspace.decision.given":
    "Abilitato il {when}, esattamente per {lines}. Qualsiasi modifica a una di esse richiede di nuovo.",
  "workspace.decision.pending":
    "Abilitando registri di aver letto {lines}. Un workflow, una cella di notebook e una configurazione di avvio si avviano comunque a mano, e ogni passo di uno di essi passa da Tervin Rules; una modifica a uno di questi file richiede di nuovo anziché ereditare questa risposta.",
  "workspace.decision.withdraw": "Ritira",
  "workspace.decision.enable": "Abilita per questo progetto",
  "keymap.scope.global": "Ovunque",
  "keymap.scope.global.hint":
    "In vigore ovunque si trovi la tastiera, anche dentro un riquadro. Una combinazione qui non raggiunge mai il terminale.",
  "keymap.scope.terminal": "In un riquadro di terminale",
  "keymap.scope.terminal.hint":
    "Valutata prima delle associazioni globali mentre un riquadro ha il focus, quindi un'associazione qui ne oscura una globale della stessa forma invece di entrarvi in conflitto.",
  "keymap.scope.overlay": "Mentre è aperta una sovrapposizione",
  "keymap.scope.overlay.hint":
    "La palette, la ricerca, le Impostazioni e il resto. Questi tengono già la tastiera, quindi qui Escape è un'associazione e una lettera da sola ancora no.",
  "keymap.scope.composer": "In una casella del messaggio di un agente",
  "keymap.scope.composer.hint": "La casella del prompt nella superficie Agenti.",
  "keymap.scope.approval": "In un riquadro che mostra un'approvazione",
  "keymap.scope.approval.hint":
    "Un riquadro il cui agente è in attesa di una richiesta che Tervin può ancora fermare. Anche i tasti del terminale funzionano qui. Solo un rifiuto è associato: consentire richiede una pressione sulla scheda.",
  "keymap.none.searchNext":
    "Nulla la esegue. Scorrere le corrispondenze esiste solo nella ricerca in sovrapposizione, con Enter e ⇧Enter.",
  "keymap.none.searchPrev": "Nulla la esegue. ⇧Enter va all'indietro nella ricerca in sovrapposizione.",
  "keymap.none.agentMode":
    "Nulla la esegue, e non c'è una modalità agente da alternare: un Thread gira sotto un profilo agente, che ⇧⌘P apre.",
  "keymap.component.composerSend":
    "Gestita dalla casella del messaggio del Thread; riassociare qui non la sposta. ⌘⏎ e ⌃⏎ inviano entrambi.",
  "keymap.component.agentInterrupt":
    "Gestita dalla casella del messaggio del Thread; riassociare qui non la sposta. Escape interrompe il turno solo nella modalità nativa di modifica del prompt, e solo dove il runtime dice che un turno si può interrompere; in vim ed emacs lo fa ⌘..",
  "keymap.component.composerRoute":
    "Gestita dalla casella del messaggio del Thread; riassociare qui non la sposta. ⌘I e ⌃I cambiano entrambi il percorso, e il controllo Agente | Terminale sulla casella è lo stesso interruttore con un clic.",
  "keymap.sendText.empty": "Non c'è nulla da inviare. Scrivi il testo, sequenze di escape comprese.",
  "keymap.sendText.controlChar":
    "Il testo contiene un carattere di controllo letterale, che l'etichetta dell'associazione non può mostrare. Scrivilo invece come \\r, \n, \\t o \\xHH.",
  "keymap.tabGoto.hint": "La posizione della scheda nella barra, contata da 1.",
  "keymap.tabGoto.refusal": "L'argomento è la posizione di una scheda: un numero intero, contato da 1.",
  "keymap.hotkey.modifierOnly":
    "Quello è un modificatore da solo, cioè l'inizio di una combinazione e non una combinazione.",
  "keymap.hotkey.noModifier":
    "Una scorciatoia globale senza modificatore viene trattenuta dal sistema operativo per ogni applicazione, quindi il tasto smetterebbe di raggiungere ciò in cui stai digitando. {advice}",
  "keymap.hotkey.unnameable":
    "Tervin non sa nominare quel tasto al sistema operativo. Usa una lettera, una cifra, un tasto funzione, una freccia o un segno di punteggiatura.",
  "keymap.advice.apple": "Aggiungi Command, Control o Option.",
  "keymap.advice.other": "Aggiungi Control o Alt.",
  "keymap.terminal.tab": "Tab completa una parola in zsh e fish.",
  "keymap.terminal.escape": "Escape è un tasto da cui dipendono vim e readline.",
  "keymap.terminal.enter": "Enter esegue il comando.",
  "keymap.terminal.backspace": "Backspace modifica la riga di comando.",
  "disclosure.note.guided": "Una frase in inglese semplice sotto un comando, e nessuna seconda.",
  "disclosure.note.standard": "Il predefinito. Spiegazioni dove una superficie ne ha una da dare.",
  "disclosure.note.expert":
    "Nessun testo esplicativo, e nessuna conferma che non riguardi la sicurezza. Le conferme di sicurezza restano: nessun livello in Tervin ne toglie una.",
  "disclosure.readsToday":
    "Una superficie legge il livello: in Guidato, un Block porta una frase sotto il comando dove il classificatore di Tervin ne ha una, e nessuna dove non ce l'ha. Per ora non cambia altro. Esperto non toglie testo, e nessun livello toglie una conferma di sicurezza.",
  "ledger.unread":
    "Non è stato possibile leggere il Ledger: questa finestra non ha potuto chiedere, il che non dice nulla su ciò che è stato eseguito. {detail}",
  "ledger.reading": "Lettura del Ledger…",
  "ledger.actor.you": "Tu, a un prompt su questa macchina.",
  "ledger.actor.agent": "Un turno di agente. Il runtime si è chiamato {id}.",
  "ledger.actor.trigger": "Un trigger configurato da te, di nome {name}.",
  "ledger.actor.external":
    "Qualcosa fuori da Tervin che si è chiamato {tool}. Un socket non può provare chi vi si è collegato.",
  "ledger.actor.sidecar":
    "Il sidecar {name} di .tervin/ di questo progetto, avviato da Tervin: la richiesta portava il nonce consegnato da Tervin. Un processo che gira con il tuo utente e leggesse l'ambiente del sidecar avrebbe lo stesso nonce.",
  "ledger.actor.extension":
    "Il programma dell'estensione {id}, che hai chiesto di avviare. Lo hanno deciso Tervin Rules, e Tervin non ferma ciò che il programma fa da sé.",
  "ledger.actor.unresolved":
    "Tervin non ha potuto capire chi l'abbia eseguito. È stato eseguito in un riquadro aperto per un Thread, e nessun invio visto da Tervin vi è stato abbinato.",
  "ledger.actor.unreadable": "Un attore che questa build non sa leggere. Qui non si sa chi l'abbia eseguito.",
  "ledger.gate.unreadable":
    "Un gate che questa build non sa leggere. Nulla qui dice se avrebbe potuto fermarlo.",
  "ledger.gate.held": "Tervin lo ha trattenuto prima che venisse eseguito e ha aspettato una risposta.",
  "ledger.gate.observed": "Tervin l'ha visto e non poteva fermarlo. È registrato, non approvato.",
  "ledger.gate.ungated":
    "Nessuna regola ha chiesto di questo, quindi nulla l'ha trattenuto. Non è lo stesso che consentirlo.",
  "ledger.column.stoppable":
    "Se Tervin lo ha trattenuto prima che venisse eseguito, o lo ha solo visto passare.",
  "ledger.when.unrecorded": "Tervin non ha registrato quando è iniziato.",
  "ledger.filter.notYou": "Agenti, trigger e tutto ciò che è fuori da Tervin.",
  "ledger.filter.couldntStop": "Tervin li ha visti passare e non avrebbe potuto impedirli.",
  "ledger.filter.stopped": "Rifiutato prima di essere eseguito, o fermato a metà.",
  "ledger.controls.label": "Restringi il Ledger",
  "ledger.search.label": "Restringi il Ledger per testo",
  "ledger.search.placeholder": "restringi per comando, chi l'ha eseguito o directory",
  "ledger.count": "{shown} di {loaded} mostrati · dal più recente",
  "ledger.count.paged":
    "{shown} di {loaded} mostrati · dal più recente · i {limit} più recenti, fin dove arriva questo elenco",
  "ledger.thread.open": "Thread",
  "ledger.thread.why":
    "Apri il registro di Tervin della sessione agente sotto cui è archiviato questo run: i suoi prompt, ciò che ha modificato e ciò che è stato rifiutato.",
  "ledger.thread.gone":
    "Quel Thread non è più in questo workspace. La conservazione sfoltisce la cronologia degli agenti, e una riga del Ledger sopravvive a ciò che nomina.",
  "ledger.back": "Torna al Ledger",
  "ledger.seal.check": "Controlla il sigillo",
  "ledger.seal.checking": "Controllo…",
  "ledger.seal.checkRunning": "la scansione è in corso",
  "ledger.seal.export": "Esporta il Ledger",
  "ledger.seal.exportRefused":
    "Nessuna via esporta il Ledger per intero; una traccia si può copiare in Run, come Markdown o come dichiarazione in-toto non firmata.",
  "ledger.seal.state.checking": "controllo del sigillo",
  "ledger.seal.detail.checking": "scansione di ogni riga",
  "ledger.seal.why.checking": "Nulla è verificato finché la scansione non termina.",
  "ledger.seal.state.unchecked": "sigillo non controllato",
  "ledger.seal.detail.unchecked": "nulla lo ha scandito",
  "ledger.seal.why.unchecked":
    "Nulla ha verificato questo file in questa finestra. Un sigillo non controllato non è un sigillo integro.",
  "ledger.seal.state.intact": "sigillo controllato",
  "ledger.seal.detail.empty": "il Ledger è vuoto",
  "ledger.seal.detail.walked": "{n, plural, one {# riga scandita} other {# righe scandite}}",
  "ledger.seal.why.intact": "Il sigillo di ogni riga concorda con la riga precedente.",
  "ledger.seal.state.broken": "sigillo rotto",
  "ledger.seal.detail.broken": "la riga {seq} non concorda",
  "ledger.seal.why.broken": "Una riga non corrisponde al proprio sigillo.",
  "ledger.seal.state.unsealable": "sigillo indecidibile",
  "ledger.seal.detail.unsealable": "la riga {seq} non può essere sigillata",
  "ledger.seal.why.unsealable":
    "Una riga contiene il byte con cui il sigillo separa i campi, quindi nulla può dire se sia stata modificata.",
  "ledger.seal.state.unreadable": "sigillo illeggibile",
  "ledger.seal.detail.unreadable": "la riga {seq} non può essere letta",
  "ledger.seal.why.unreadable":
    "Una riga contiene un gate, un esito o un attore che questa build non sa leggere, quindi il suo sigillo non può essere controllato qui.",
  "ledger.unreadable": "illeggibile",
  "ledger.seal.state.endMismatch": "la fine non corrisponde",
  "ledger.seal.detail.endMismatch": "l'ultima riga non è la fine registrata",
  "ledger.seal.why.endMismatch":
    "Ogni riga presente concorda con quella precedente, e la registrazione del Ledger della sua ultima riga manca o indica una fine diversa.",
  "ledger.endMismatch.empty": "La fine non corrisponde: {detail}.",
  "ledger.endMismatch":
    "La fine non corrisponde: {detail}. {n, plural, one {La # riga presente risulta verificata.} other {Le # righe presenti risultano verificate.}}",
  "ledger.intact.empty": "Non ci sono righe. Un Ledger vuoto è integro.",
  "ledger.intact.walked":
    "{n, plural, one {Scandito # run. Il suo sigillo corrisponde.} other {Scanditi tutti i # run. Ogni sigillo corrisponde alla riga precedente.}}",
  "ledger.row.seal": "Riga {seq}, sigillo {hash}",
  "ledger.intact.head":
    "L'ultima riga scandita è la riga {seq}, sigillo {hash}. Righe tagliate dalla fine insieme alla registrazione della sua fine nel Ledger non si potrebbero distinguere da qui.",
  "ledger.broken":
    "La riga {seq} non concorda: {detail} {n, plural, one {La # riga precedente risulta verificata.} other {Le # righe precedenti risultano verificate.}}",
  "ledger.unsealable":
    "La riga {seq} non può essere sigillata: {detail} {n, plural, one {La # riga precedente risulta verificata.} other {Le # righe precedenti risultano verificate.}}",
  "ledger.row.refusal": "{by}: {detail}",
  "ledger.row.refusal.why": "Cosa dice il registro di audit di questo rifiuto. Il sigillo non lo copre.",
  "ledger.row.does":
    "Lo digita al prompt del riquadro con il focus. Nessun Return viene inviato con esso; valgono le associazioni di tasti della tua shell.",
  "ledger.fill.noPane": "Nessun riquadro ha il focus, quindi non c'è dove mettere il comando.",
  "ledger.fill.noShell":
    "Il riquadro con il focus non ha una shell raggiungibile da questa finestra, quindi non è stato digitato nulla.",
  "ledger.nomatch.lead": "Nessun run corrisponde.",
  "ledger.nomatch.way":
    "{n, plural, one {L'unica riga caricata da questa finestra non è quella.} other {Nessuna delle # righe caricate da questa finestra è quella.}}",
  "ledger.nomatch.clear": "Cancella ricerca e filtri",
  "history.list.commands": "Cronologia",
  "history.list.prompts": "Prompt",
  "history.controls.label": "Cerca e restringi la cronologia",
  "history.count.noMatches": "Nessuna corrispondenza",
  "history.count.nothingCaptured": "Ancora nulla di registrato",
  "history.count.blocks": "{n, plural, one {# Block} other {# Block}}",
  "history.count.shownOf": "{shown} di {matched} Block",
  "history.count.running": "{n} in esecuzione",
  "history.count.searches": "cerca nel testo dei comandi, nell'output e nelle note",
  "history.count.capped":
    "le {n} corrispondenze più recenti; la query si ferma lì, quindi oltre potrebbero essercene di più vecchie",
  "history.filter.all": "Tutti",
  "history.filter.all.hint": "Ogni comando restituito da questa query, senza filtri che lo restringano",
  "history.filter.failed": "Falliti",
  "history.filter.failed.hint":
    "Solo i comandi usciti con codice diverso da zero o che hanno prodotto errori",
  "history.filter.slow": "Lenti",
  "history.filter.slow.hint":
    "Solo i comandi che hanno impiegato un secondo o più, cioè dove la durata sulla riga smette di essere in millisecondi",
  "history.filter.noted": "Annotati",
  "history.filter.noted.hint": "Solo i comandi su cui hai scritto una nota",
  "history.filter.bookmarked": "Nei segnalibri",
  "history.filter.bookmarked.hint": "I comandi che hai conservato di proposito",
  "history.filter.thisProject": "Questo progetto",
  "history.filter.thisProject.hint": "Solo i comandi eseguiti nel progetto attualmente aperto",
  "history.filter.tag": "Mostra solo i Block con tag {name}",
  "history.filter.host": "Host",
  "history.filter.host.hint":
    "Solo i comandi registrati su una macchina. Un Block il cui host non è mai stato dichiarato è elencato come sconosciuto e non si può scegliere qui.",
  "history.filter.host.all": "Tutti gli host",
  "history.search.placeholder": "Cerca in comandi, output e note",
  "history.search.label": "Cerca nella cronologia",
  "history.stat.blocks": "Block",
  "history.stat.failures": "Fallimenti",
  "history.stat.withTests": "Con risultati dei test",
  "history.stat.outputStored": "Output salvato",
  "history.stat.truncated": "Troncati",
  "history.stat.truncated.hint":
    "L'output ha superato il limite in linea ed è finito su disco. Espandendo una riga si recupera tutto.",
  "history.notes":
    "Si cerca anche nelle note. Apri un Block e scrivine una, e le parole che hai scelto lo ritrovano in seguito anche se nulla nell'output le contiene.",
  "history.about.show": "Mostra il totale di questi risultati",
  "history.about.hide": "Nascondi il totale di questi risultati",
  "history.group.today": "Oggi",
  "history.group.yesterday": "Ieri",
  "history.group.noProject": "nessun progetto registrato",
  "history.group.why":
    "Un riquadro, su un branch, in un giorno. Un comando eseguito altrove, o dopo mezzanotte, avvia il gruppo successivo.",
  "history.view.commands": "Comandi",
  "history.view.commands.hint": "Ogni comando che hai eseguito, cercabile per il suo output",
  "history.view.prompts": "Prompt",
  "history.view.prompts.hint": "Tutto ciò che hai chiesto a un agente, e ciò che ha risposto",
  "history.detail.narrow":
    "La finestra è troppo stretta per l'ispettore, quindi una riga si apre nell'elenco.",
  "history.detail.closed": "L'ispettore è chiuso, quindi una riga si apre nell'elenco.",
  "history.detail.request":
    "L'ispettore sta trattenendo una richiesta di permesso, quindi una riga si apre nell'elenco.",
  "block.noCommand": "(nessun comando registrato)",
  "block.noExitStatus": "nessun codice di uscita dichiarato",
  "block.noExitStatus.why": "Il runtime ha dichiarato l'esito ma non un codice di uscita",
  "block.truncated.shell": "output troncato al limite di cattura",
  "block.truncated.agent": "solo estratto: un campione limitato dal runtime, non il log completo",
  "host.unknown": "una macchina che Tervin non sa nominare",
  "block.host.recorded": "Registrato su {host}",
  "block.host.unknown":
    "Per questo Block non è stato registrato alcun host. Tervin non sa su quale macchina sia stato eseguito, e non presume che sia questa.",
  "gate.stoppable": "si può fermare",
  "gate.unstoppable": "non si può fermare",
  "inbox.label": "Decisioni in attesa di te",
  "inbox.count": "{n, plural, one {# decisione in attesa di te} other {# decisioni in attesa di te}}",
  "inbox.order": "ordinate per ciò che raggiungono",
  "inbox.held": "in attesa da {age}",
  "inbox.gate.stoppable.why": "Tervin sta trattenendo questa azione e non la eseguirà finché non rispondi.",
  "inbox.gate.unstoppable.why":
    "Tervin ha visto questa azione e non può trattenerla. La tua risposta viene registrata su di essa.",
  "inbox.reach.named":
    "{n, plural, one {# percorso nominato, il più ampio} other {# percorsi nominati, il più ampio}}",
  "inbox.reach.none": "Tervin non ha trovato percorsi qui, quindi non si sa dove arrivi.",
  "inbox.reach.none.why":
    "blast_radius legge una riga di comando in cerca dei percorsi che nomina. Questa richiesta non ne contiene che abbia potuto leggere.",
  "inbox.observed": "Tervin non avrebbe potuto fermarlo; rispondere registra ciò che hai deciso.",
  "inbox.tooLate":
    "L'agente ha smesso di aspettare questa. La tua risposta viene comunque registrata e crea comunque l'autorizzazione che scegli.",
  "inbox.detail": "Dettaglio",
  "inbox.detail.why": "Categorie di rischio, effetti collaterali, ogni percorso nominato, e cosa segue.",
  "inbox.detail.elsewhere":
    "Il foglio risponde a qualunque richiesta sia stata posta per prima, non a questa. Rispondi qui.",
  "approval.notConfirmed.reEvaluate":
    "La richiesta originale è stata negata. Solo un workflow, un notebook o un trigger in esecuzione può eseguire la modifica, e deve prima passare da Tervin Rules.",
  "approval.notConfirmed.unknown":
    "Non più in attesa: qualcos'altro ha risposto. Qui non è stato deciso nulla.",
  "approval.notConfirmed.unconfirmed":
    "Touch ID non ha confermato, quindi non è stato deciso nulla. L'azione non è stata eseguita e la richiesta è ancora in attesa. Premi di nuovo la stessa risposta per riprovare.",
  "approval.notConfirmed.notNow":
    "Non è stato possibile rispondere ora, quindi non è stato deciso nulla. L'azione non è stata eseguita e l'agente sta ancora aspettando. L'avviso dice perché.",
  "approval.notConfirmed.unavailable":
    "Tervin non ha potuto chiedere un'impronta, quindi non è stato deciso nulla. L'azione non è stata eseguita e la richiesta è ancora in attesa. Impostazioni → macOS → Sicurezza e sistema dice cosa ha riferito questo Mac, e disattivando lì “Richiedi un'impronta” si torna a rispondere nel foglio.",
  "approval.notConfirmed.undelivered":
    "L'agente aveva smesso di aspettare questa risposta, quindi non l'ha sentita e nulla è stato eseguito in base a essa.",
  "approval.notConfirmed.onceOnly":
    "Tervin non ha accettato quella risposta, quindi non è stato deciso nulla, e la richiesta è ancora in attesa.",
  "approval.onceOnly":
    "Questo agente agisce direttamente sulla risposta di Tervin, quindi questa singola richiesta si può consentire una volta o negare, e da essa non si crea nulla di permanente.",
  "approval.where.inspector": "l'ispettore",
  "approval.where.queue": "la coda",
  "approval.risk": "rischio {level}",
  "approval.position": "1 di {n}",
  "approval.heading.required": "Approvazione richiesta",
  "approval.heading.observed": "Azione osservata",
  "approval.held": "È trattenuta in attesa della tua risposta. Rifiutare rifiuta davvero.",
  "approval.heldPast": "Era trattenuta in attesa della tua risposta, e la sua scadenza è passata.",
  "approval.observed": "Tervin non avrebbe potuto fermarla, e rispondere non la annulla.",
  "approval.action.label": "la riga che verrà eseguita",
  "approval.action.claim": "come verrà eseguita: una variabile compare come sé stessa, mai il suo valore",
  "approval.action.writtenOut": "Scritta per esteso, con ogni carattere invisibile nominato:",
  "approval.external.who": "strumento esterno",
  "inbox.attach.sheetOnly":
    "La lettura di un'anteprima si allega solo nel foglio di approvazione, che mostra l'indirizzo da cui è stata presa.",
  "inbox.external.sheetOnly":
    "Un comando dall'esterno è consentito solo nel foglio di approvazione, dove ogni suo carattere è scritto per esteso.",
  "approval.external.claim":
    "Il nome è come lo strumento si chiama sul socket di controllo; Tervin non può verificarlo.",
  "approval.external.onceOnly":
    "Un comando dall'esterno viene eseguito solo con la tua risposta qui: una volta, esattamente come mostrato, o per niente. Da esso non si crea nulla di permanente.",
  "approval.section.why": "Perché ti viene chiesto",
  "approval.section.affects": "Cosa riguarda",
  "approval.section.sideEffects": "Effetti collaterali previsti",
  "approval.section.pointed": "Dove punta",
  "approval.leavesWorktree": "Questo arriva fuori dalla copia del repo data a questo Thread.",
  "approval.tooLate.lead": "L'agente ha smesso di aspettare questa.",
  "approval.tooLate.rest":
    "Rispondere registra comunque la tua decisione e crea l'autorizzazione che scegli, ma non può fermare l'azione già lasciata andare.",
  "approval.cannotStop.lead": "Tervin non può fermare questa azione.",
  "approval.cannotStop.rest":
    "La esegue il runtime dell'agente, che decide i propri permessi. Tervin l'ha classificata e registrata, e può fermare l'intero Thread, ma rifiutare qui non ferma questa. Non è una sandbox.",
  "approval.matchedRule": "Regola corrispondente: {rule}",
  "approval.deciding": "Registrazione della tua decisione…",
  "approval.answerable.label": "Si può rispondere da",
  "approval.answerable.window": "questa finestra",
  "approval.answerable.socket":
    "questa finestra, e tervin ctl answer, che può solo rifiutarla (il controllo esterno è attivo)",
  "approval.refusedVia": "Rifiutato tramite {tool}.",
  "approval.refusedVia.audit": "Audit",
  "approval.defer.held":
    "Non si decide nulla. La richiesta resta in attesa e l'azione resta bloccata; la rispondi in {where}.",
  "approval.defer.observed":
    "Non si decide nulla. La richiesta resta in attesa e passa in {where}. Tervin non avrebbe potuto fermare questa azione in ogni caso.",
  "approval.defer.label": "Rispondi in {where}",
  "approval.edit.why":
    "Nega la riga originale. Solo un workflow, un notebook o un trigger in esecuzione può eseguire la modifica, e deve prima passare da Tervin Rules. La richiesta di un agente non si può modificare: il suo runtime non ha modo di ricevere un comando diverso.",
  "approval.edit.label": "Esegui la riga modificata se Tervin Rules la consentono",
  "approval.allowOnce": "Consenti una volta",
  "approval.attachOnce": "Allega una volta",
  "approval.refuseAttach": "Rifiuta",
  "approval.acknowledge": "Prendi atto",
  "approval.allowTask": "Consenti per questo task",
  "approval.acknowledgeTask": "Prendi atto per questo task",
  "approval.allowWorkspace": "Consenti per questo workspace",
  "approval.acknowledgeWorkspace": "Prendi atto per questo workspace",
  "approval.workspace.why": "Si applica solo a questa esatta azione, non a quelle simili",
  "approval.dontRun": "Non eseguirlo",
  "approval.recordRefusal": "Registra un rifiuto",
  "approval.alwaysDeny": "Nega sempre questo",
  "approval.alwaysDeny.why":
    "Rifiuta questo e aggiunge una regola che da ora rifiuta questa riga, comunque sia spaziata e chiunque chieda. Puoi rimuoverla nelle Impostazioni.",
  "approval.alwaysDeny.name": "Sempre negato da un'approvazione",
  "approval.alwaysDeny.reason": "L'utente lo nega sempre.",
  "deck.group.waiting": "In attesa di te",
  "deck.group.working": "Al lavoro",
  "deck.group.failed": "Falliti",
  "deck.group.done": "Finiti",
  "deck.group.idle": "Inattivi o sconosciuti",
  "deck.group.heading": "{heading} · {n}",
  "deck.background.label": "Ciò che Tervin sta facendo per conto suo",
  "deck.background.heading": "In background · {n}",
  "deck.background.line": "Niente di tutto questo è un agente e niente di tutto questo è in attesa di te.",
  "deck.heading.reading": "Lettura di ciò che questo progetto ha eseguito",
  "deck.heading.unread": "Non è stato possibile leggere ciò che questo progetto ha eseguito",
  "deck.heading.none": "Ancora nessun agente",
  "deck.heading.waiting":
    "{waiting} di {total, plural, one {# agente} other {# agenti}} {waiting, plural, one {ha} other {hanno}} bisogno di te",
  "deck.heading.calm":
    "{n, plural, one {# agente, nessuno in attesa di te} other {# agenti, nessuno in attesa di te}}",
  "deck.newThread.why": "Avvia un Thread, lasciando continuare quello in corso",
  "deck.newThread.whyChord": "Avvia un Thread, lasciando continuare quello in corso ({chord})",
  "deck.forgetAll": "Cancella cronologia",
  "deck.forgetAll.why": "Dimentica ogni Thread registrato. I Block non vengono toccati.",
  "deck.forgetAll.confirm":
    "{n, plural, one {Dimenticare # Thread registrato? La sua cronologia sparisce; i Block che ha prodotto restano.} other {Dimenticare # Thread registrati? Le loro cronologie spariscono; i Block che hanno prodotto restano.}}",
  "deck.forgetAll.confirmAtLeast":
    "Dimenticare ogni Thread registrato, {n} o più? Le loro cronologie spariscono; i Block che hanno prodotto restano.",
  "deck.forgetAll.do": "Dimenticali",
  "deck.forgetAll.cancel": "Annulla",
  "deck.filter.placeholder": "Filtra per titolo, runtime o directory",
  "deck.filter.label": "Filtra i Thread",
  "deck.filter.count": "{shown} di {total}",
  "deck.filter.clear": "Cancella",
  "deck.filter.clear.why": "Mostra di nuovo ogni Thread",
  "deck.decisions": "{n, plural, one {# decisione} other {# decisioni}}",
  "deck.decisions.why":
    "{decisions, plural, one {# decisione} other {# decisioni}} su {threads, plural, one {# Thread in attesa} other {# Thread in attesa}}, comprese quelle che non appartengono ad alcun Thread",
  "deck.rename": "Rinomina",
  "deck.rename.label": "Rinomina {title}",
  "deck.rename.why": "Dai a “{title}” un nome tuo",
  "deck.title.why": "{title}\nFai doppio clic per rinominare",
  "deck.age.why": "Dall'ultimo evento di questo Thread",
  "deck.interrupted": "non è sopravvissuto al riavvio · stava {doing}",
  "deck.interrupted.why":
    "Questo Thread non è sopravvissuto al riavvio. L'agente girava come figlio della finestra che si è chiusa, quindi non è rimasto nulla a cui ricollegarsi. Stava {doing}{where}.",
  "deck.interrupted.in": " in {cwd}",
  "deck.providerGated": "gestito dal provider",
  "deck.gate.why":
    "Tervin trattiene le azioni di questo Thread e aspetta una risposta prima che vengano eseguite.",
  "deck.cost.why": "Quanto questo runtime ha dichiarato di aver speso finora.",
  "deck.cost.none": "non dichiarato",
  "deck.cost.none.why":
    "Non è arrivata alcuna istantanea dei costi. Un runtime che non prezza i suoi turni non ne invia, e un Thread salvato non ha eventi finché non viene aperto.",
  "deck.plan": "Piano",
  "deck.plan.why": "Apri il piano di questo Thread",
  "deck.forget": "Dimentica",
  "deck.forget.why": "Dimentica “{title}”: la cronologia sparisce, i suoi Block restano",
  "agents.role.none": "nessun role",
  "agents.role.why": "Il Role dato al Task che ha avviato questo Thread, com'era all'avvio.",
  "agents.role.level.why":
    "Il Role con cui è stato avviato questo Thread, e il suo livello di permessi, fissato all'avvio. Il livello è più restrittivo delle tue regole, mai più permissivo, e copre le azioni per cui questo agente chiede a Tervin.",
  "agents.role.none.why":
    "Questo Thread non è stato avviato da un Task con un Role, quindi non ne viene indicato alcuno. Un profilo indica una configurazione e un id di runtime un programma, e nessuno dei due è un Role.",
  "agents.spec.none": "nessuna spec",
  "agents.spec.none.why":
    "Nulla in questa build scrive una spec, quindi nessun Thread ne ha una a cui collegarsi. La superficie Spec la compila nella fase 3.",
  "agents.duration.why":
    "Tra la prima cosa che questo Thread è stato visto fare e l'ultima. L'ultima cosa di un Thread in esecuzione non è finita, quindi il conteggio sale.",
  "agents.duration.none.why":
    "Su questo Thread non è stato osservato nulla, quindi non ci sono due estremi tra cui misurare. Un Thread riletto dal database non ha eventi finché non viene aperto.",
  "agents.isolation.worktree": "Worktree",
  "agents.isolation.container": "Container",
  "agents.isolation.gvisor": "gVisor",
  "agents.isolation.shared": "Condiviso",
  "agents.absent": "non registrato",
  "agents.isolation.none.why":
    "Tervin non ha collocato questo Thread, quindi dove finiscano le sue modifiche non è qualcosa che Tervin ha visto decidere.",
  "agents.kebab.terminal": "Apri nel Terminale",
  "agents.timeline.close": "Tutti gli agenti",
  "agents.timeline.close.why":
    "Mostra di nuovo ogni agente. “{title}” continua a girare, resta selezionato, e la casella qui sotto continua a inviargli.",
  "agents.inbox.way": "Le tue risposte sono registrate nella Cronologia.",
  "agents.start": "Avvia agente",
  "agents.group.waiting": "In attesa di te",
  "agents.group.running": "In esecuzione",
  "agents.group.finished": "Finiti",
  "agents.flagged": "Segnalato perché {reason}",
  "agents.openTerminal": "Apri nel terminale",
  "agents.openPane": "Apri il suo riquadro",
  "agents.answerTerminal": "Rispondi nel terminale",
  "agents.open": "Apri",
  "agents.stop": "Ferma",
  "agents.running.for": "in esecuzione da {span}",
  "agents.pinned.label": "Agenti, fissati accanto al terminale",
  "agents.pinned.title": "Agenti",
  "agents.pinned.word": "Fissato",
  "agents.pinned.close": "Chiudi il pannello Agenti fissato",
  "agents.pinned.narrow":
    "Il pannello Agenti è fissato e non viene disegnato: accanto a esso il terminale avrebbe meno di 80 colonne. Allarga la finestra per vederlo.",
  "agents.pinned.none": "Ancora nessun Thread di agente.",
  "agents.stop.why": "Ferma il turno in corso. La sessione resta aperta.",
  "agents.reviewChanges": "Rivedi le modifiche",
  "agents.reviewChanges.why": "Tervin ha dato a questo agente un proprio worktree; Review lo legge.",
  "agents.terminal": "Apri terminale",
  "agents.terminal.why":
    "Una tua shell nel worktree di questo agente. Ciò che esegui lì è tuo e non viene attribuito all'agente.",
  "agents.outside": "Non avviato da Tervin",
  "agents.outside.note": "Tervin vede i comandi di questo agente ma non può metterli in pausa né fermarli.",
  "agents.observedAt": "osservato alle {time}",
  "agents.question.absent":
    "Tervin non ha alcuna domanda aperta di questo agente, quindi non può disegnare qui le risposte. Se sta chiedendo, la domanda è nel suo terminale.",
  "agents.question.mayEnd": "Finché non inizi una domanda, {agent} può chiuderla senza risposta.",
  "agents.question.pickSeveral": "Se ne può scegliere più di una, poi inviate insieme.",
  "agents.question.send": "Invia risposta",
  "agents.question.sent": "Scelta: {answer}. {agent} non l'ha ancora confermata.",
  "agents.question.together":
    "Le domande poste insieme si rispondono insieme, quando ognuna ha una risposta.",
  "agents.question.timedOut": "scaduta, senza risposta",
  "agents.approval.elsewhere":
    "Tervin non sta trattenendo questa richiesta, quindi non si può rispondere qui. L'agente sta chiedendo nel suo terminale.",
  "agents.review.elsewhere": "L'agente ha chiesto una review. Il suo terminale dice di cosa.",
  "agents.rebuild": "Ricostruisci indice",
  "agents.rebuild.why":
    "Percorri di nuovo il progetto. La riga aggiunta sotto dice cosa ha trovato la scansione, o perché si è fermata.",
  "thread.profile.shadowed":
    "Due profili sono salvati con l'id \"{id}\", e tutto ciò che risolve un profilo prende il primo, quindi questa riga non si può selezionare né avviare. Dai a uno un id diverso.",
  "thread.profile.shadowedIn":
    "Due profili sono salvati con l'id \"{id}\", e tutto ciò che risolve un profilo prende il primo, quindi questa riga non si può selezionare né avviare. Dai a uno un id diverso in {path}.",
  "thread.fill.multiline":
    "Il testo è di più righe, e un riquadro esegue ogni riga terminata da un ritorno a capo, quindi non è stato inserito nulla e nulla è stato eseguito. Invialo invece a un agente: ⌘I cambia il percorso.",
  "thread.fill.noPane": "Nessun riquadro ha il focus, quindi non c'è dove inserirlo.",
  "thread.fill.noShell":
    "Il riquadro con il focus non ha una shell raggiungibile da questa finestra, quindi non è stato inserito nulla.",
  "thread.turnLimit.unstated":
    "Questo runtime dichiara un turno già in corso. Non ha detto perché un secondo viene rifiutato.",
  "thread.turnLimit.held":
    "{reason} Tervin trattiene il tuo prossimo prompt e lo invia quando questo turno finisce.",
  "thread.held.overCap":
    "Tervin non ha potuto conservare {count, plural, one {# evento} other {# eventi}} arrivati per “{title}” prima che questa finestra avesse registrato il Thread. Qui la sua cronologia non li contiene.",
  "thread.held.evicted":
    "Sono arrivati eventi per più di {max} Thread che questa finestra non aveva ancora registrato, e il più vecchio è stato scartato per fare spazio. Qui la cronologia di quel Thread non li contiene.",
  "thread.return.why": "Torna alla superficie, al Thread e al riquadro da cui sei venuto.",
  "thread.interrupt": "Interrompi",
  "thread.interrupt.why":
    "Ferma il turno in corso. La sessione resta aperta e le si può dare un altro prompt.",
  "thread.interrupt.failed": "Il turno non è stato interrotto, quindi è ancora in esecuzione: {reason}",
  "thread.route.line": "Percorso: {rule} · {runtime} · profilo {profile}",
  "thread.route.good": "Buono",
  "thread.route.wrongAgent": "Agente sbagliato",
  "thread.route.failed": "Fallito",
  "thread.route.rateFailed": "La valutazione non è stata salvata: {reason}",
  "thread.none": "Nessun Thread in esecuzione",
  "thread.timeline.label": "Cronologia del Thread",
  "thread.earlier.count.one": "1 evento precedente non è mostrato.",
  "thread.earlier.count": "{n} eventi precedenti non sono mostrati.",
  "thread.earlier.show": "Mostra gli eventi precedenti",
  "thread.earlier.asking": "Lettura degli eventi precedenti",
  "thread.earlier.none": "Non ci sono eventi precedenti.",
  "thread.earlier.unreadable.one": "1 evento salvato non è stato letto.",
  "thread.earlier.unreadable": "{n} eventi salvati non sono stati letti.",
  "thread.perms.tervin": "Tervin Rules controllano questo Thread",
  "thread.perms.provider": "Approvazioni native del provider",
  "thread.protocol.acp": "Parla ACP v{version}, come l'agente ha risposto all'avvio di questa sessione.",
  "thread.route.label": "Invia a",
  "thread.route.agent": "Agente",
  "thread.route.terminal": "Terminale",
  "thread.route.agent.why": "Invia il testo all'agente come prompt. ⌘I cambia il percorso.",
  "thread.route.terminal.why":
    "Digita il testo al prompt del riquadro con il focus. Nessun Return viene inviato con esso; valgono le associazioni di tasti della tua shell. ⌘I cambia il percorso.",
  "thread.profile.label": "Profilo agente",
  "thread.profile.why": "Quale agente e account usare",
  "thread.profile.shadowedTag": " · secondo profilo con questo id",
  "thread.profile.sensitive": "Questo profilo usa un account di lavoro o condiviso",
  "thread.profile.badge": "account {badge}",
  "thread.profile.badge.shared": "condiviso",
  "thread.profile.none": "Nessun profilo agente configurato",
  "thread.share": "Condividi la directory del progetto",
  "thread.share.why":
    "Un Thread riceve di norma un proprio worktree git, il che tiene gli agenti fuori dai file l'uno dell'altro. La condivisione lo punta alla directory in cui stai lavorando, dove vive il lavoro senza commit.",
  "thread.appliesToNext": " Si applica al prossimo Thread, non a quello in esecuzione.",
  "thread.vim.why": "Escape per la modalità normale, i per inserire",
  "thread.vim.normal": "NORMALE",
  "thread.vim.insert": "INSERIMENTO",
  "thread.reasoning.show": "Mostra ragionamento",
  "thread.reasoning.hide": "Nascondi ragionamento",
  "thread.reasoning.why": "Il ragionamento è tenuto compresso di norma",
  "thread.reasoning.measured":
    "Ancora nessun testo di ragionamento in questo Thread. Ne è arrivato un conteggio, mostrato sopra la casella mentre un turno è in esecuzione.",
  "thread.reasoning.absent":
    "Nessun ragionamento in questo Thread: non è arrivato né il testo né un conteggio.",
  "thread.reasoning.meter": "Ragionamento · ",
  "thread.reasoning.tokens": "~{n} token",
  "thread.composer.terminal":
    "Scrivi una riga. ⌘⏎ la digita al prompt del riquadro senza Return; valgono le associazioni di tasti della tua shell.",
  "thread.composer.reply": "Rispondi all'agente… @ allega un file o si rivolge a un Thread attivo",
  "thread.composer.steer": "Guida il turno in corso. ⌘⏎ ci invia questo.",
  "thread.composer.joins":
    "L'agente sta lavorando. ⌘⏎ invia questo nella stessa conversazione senza fermare il turno.",
  "thread.composer.start": "Descrivi un task. @ allega un file o si rivolge a un Thread attivo, ⌘⏎ invia.",
  "thread.composer.label": "Prompt",
  "thread.composer.restReply": "Messaggio a {handle}",
  "thread.composer.restStart": "Descrivi un task per un nuovo agente",
  "thread.composer.restTerminal": "Scrivi una riga per il prompt di questo riquadro",
  "thread.composer.sends": "per inviare",
  "thread.composer.interrupts": "per interrompere",
  "thread.attachments.clear": "Cancella",
  "thread.attachments.lead":
    "{n, plural, one {# allegato va con questo prompt} other {# allegati vanno con questo prompt}}",
  "thread.attachments.remove": "Rimuovi",
  "thread.held":
    "{n, plural, one {Trattenuto da Tervin. Inviato quando questo turno finisce.} other {Trattenuti da Tervin. Inviati in ordine, uno per turno, a partire da quando questo turno finisce. # in attesa.}}",
  "thread.held.attachments": "{n, plural, one {# allegato} other {# allegati}}",
  "thread.held.cancel": "Annulla",
  "thread.held.cancel.why": "Scarta questo prompt. Non è stato inviato nulla, quindi nulla viene interrotto.",
  "thread.held.stopped":
    "Trattenuti da Tervin. Il primo non è stato inviato, e nulla qui parte finché non lo invii di nuovo o lo annulli.",
  "thread.held.unsent": "Invio fallito: {reason}",
  "thread.held.ended": "La sessione è terminata prima che si potesse inviare.",
  "thread.held.again": "Invia di nuovo",
  "thread.held.drop.why": "Rimuovi questo prompt e ciò che vi è allegato.",
  "thread.send.type": "Digita nel riquadro",
  "thread.send.working": "Al lavoro…",
  "thread.send.hold": "Trattieni",
  "thread.send.send": "Invia",
  "thread.send.start": "Avvia Thread",
  "thread.send.stop": "Ferma",
  "threads.column.label": "Thread",
  "threads.feedLost":
    "Questa finestra non sta ricevendo gli aggiornamenti dei Thread, quindi ciò che mostra può non essere aggiornato.",
  "threads.feedLost.reload": "Ricarica",
  "threads.rate": "{rate} tok/s",
  "threads.rate.why":
    "Misurato tra le ultime due istantanee di utilizzo inviate da questo runtime. Non è una media del run.",
  "threads.deadline.open": "aspetta la tua risposta",
  "threads.deadline.open.why": "L'agente aspetta tutto il tempo che ti serve.",
  "threads.deadline.hook": "trattenuta per circa {n} secondi",
  "threads.deadline.hook.why":
    "Un hook di Claude Code: trattenuta per circa {n} secondi, poi la chiamata allo strumento viene negata. La richiesta resta qui, e la tua risposta viene comunque registrata.",
  "threads.deadline.passed": "non risposta in tempo",
  "threads.kebab.pause": "Metti in pausa",
  "threads.kebab.kill": "Termina",
  "threads.kebab.cleanup": "Pulisci worktree",
  "threads.kebab.bundle": "Copia pacchetto di contesto",
  "threads.kebab.window": "Apri in una nuova finestra",
  "threads.kebab.split": "Apri in una divisione",
  "threads.kebab.resume": "Riprendi",
  "threads.kept.back":
    "{n, plural, one {# agente ha} other {# agenti hanno}} continuato mentre Tervin era chiuso. Ciò che {n, plural, one {ha} other {hanno}} chiesto nel frattempo non ha avuto risposta, e viene chiesto ora.",
  "threads.kept.unread":
    "Tervin non ha potuto cercare gli agenti tenuti in esecuzione mentre era chiuso, quindi uno potrebbe essere ancora in esecuzione: {reason}",
  "threads.resume.offer":
    "Riprendi, nel suo menu, lo avvia di nuovo con la ripresa propria del suo runtime, dove girava, con il profilo, la modalità, il Role e il limite di token del suo registro. Tervin non gli invia alcun prompt, e il turno in cui si trovava non viene continuato da Tervin.",
  "threads.resume.unrecorded":
    "Tervin non ha alcun registro di come questo Thread è stato avviato, quindi non può riprenderlo: è stato avviato prima che Tervin ne conservasse uno, visto in un riquadro, eseguito in un container, o fermato.",
  "threads.resume.noSession":
    "{runtime} non ha dichiarato alcun id di sessione per questo Thread, quindi non c'è nulla da riprendere.",
  "threads.resume.done":
    "Tervin ha avviato di nuovo “{title}” con il suo id di sessione salvato e non gli ha inviato alcun prompt. Se il runtime abbia ripreso la sessione si vede quando risponde.",
  "threads.kebab.fork": "Crea un fork in un nuovo worktree",
  "threads.fork.ask":
    "Creare un fork? Un nuovo Thread riceve una copia della conversazione e un proprio worktree, partendo dall'ultimo commit qui. Le modifiche senza commit non vengono portate. Non viene inviato alcun prompt, e Tervin non cambia nulla in questo Thread.",
  "threads.fork.confirm": "Crea fork",
  "threads.fork.done":
    "Avviato un fork di “{title}” nel proprio worktree. Le modifiche senza commit non sono state portate, e non è stato inviato alcun prompt.",
  "threads.fork.from": "Fork di “{title}”",
  "threads.fork.fromForgotten": "Fork di un Thread che questa finestra non elenca",
  "threads.fork.off": "Il fork è disattivato: {why}",
  "threads.fork.busy": "un turno è in corso. Crea il fork di questo Thread quando finisce.",
  "threads.fork.task":
    "questo Thread lavora su un Task, e un solo agente alla volta tiene un Task. Copia il pacchetto di contesto, poi incollalo in un nuovo Thread.",
  "threads.fork.unrecorded":
    "Tervin non ha alcun registro di una conversazione che possa copiare per questo Thread. Copia il pacchetto di contesto, poi incollalo in un nuovo Thread.",
  "threads.fork.unseen":
    "Tervin non ha visto questo runtime copiare una conversazione. Copia il pacchetto di contesto, poi incollalo in un nuovo Thread.",
  "threads.kebab.compact": "Accorcia la conversazione",
  "threads.compact.ask":
    "Chiedere all'agente di accorciarla? Sostituisce la parte più vecchia di ciò che ricorda con un riepilogo che scrive lui. Si possono perdere dettagli, qui non si può annullare, e usa token. Questa cronologia resta intera.",
  "threads.compact.confirm": "Accorcia",
  "threads.compact.off": "Accorcia è disattivato: {why}",
  "threads.compact.busy": "un turno è in corso. Accorcia la conversazione quando finisce.",
  "threads.compact.none": "Tervin non ha alcuna sessione di questo Thread a cui chiedere.",
  "threads.compact.unseen": "Tervin non conosce alcun modo con cui questo runtime possa farlo.",
  "threads.kebab.reason.record":
    "Tervin non ha alcuna sessione per questo Thread, quindi non c'è nulla da mettere in pausa o terminare. Tervin non ha nemmeno un comando che apra una seconda finestra su un Thread.",
  "threads.kebab.reason.window":
    "Tervin non ha un comando che apra una seconda finestra su un Thread, quindi Apri in una nuova finestra per ora non fa nulla.",
  "threads.pause.none":
    "Nessun turno era più in corso quando è stato premuto Pausa, quindi non è stato messo in pausa nulla.",
  "threads.kebab.reason.idle":
    "Nessun turno è in corso, quindi non c'è nulla da mettere in pausa. Tervin non ha nemmeno un comando che apra una seconda finestra su un Thread.",
  "threads.kebab.reason.both":
    "Questo runtime non ha dichiarato che un turno si possa interrompere, e Tervin non ha un comando che apra una seconda finestra su un Thread.",
  "threads.bundle.copied":
    "Il riassunto è negli appunti. Non è stato inviato nulla: incollalo dove vuoi che venga letto.",
  "threads.bundle.refused":
    "Il riassunto è stato costruito e gli appunti lo hanno rifiutato, quindi non è stato copiato nulla.",
  "thread.model.label": "Modello",
  "thread.model.why": "Con quale modello parte un Thread.{scope}",
  "thread.effort.label": "Impegno",
  "thread.effort.why": "Quanto ragionamento spendere.{scope}",
  "thread.effort.perModel":
    "Questo runtime pubblica i livelli di ragionamento per modello. Scegli un modello per vedere quelli che accetta.",
  "thread.startMode.label": "Modalità iniziale",
  "thread.startMode.why": "In quale modalità parte un Thread.{scope}",
  "thread.startMode.default": "Modalità iniziale: predefinita",
  "thread.nextThread": "prossimo Thread",
  "thread.nextThread.why": "Questi si applicano quando parte il prossimo Thread",
  "thread.cwd.pinned.why": "Fissata. Il prossimo Thread parte qui.",
  "thread.cwd.following.why": "Segue il riquadro con il focus. Fai clic per digitare un'altra directory.",
  "thread.cwd.pinnedPrefix": "fissata · ",
  "thread.cwd.unpin": "sblocca",
  "thread.cwd.unpin.why": "Torna a seguire il riquadro con il focus",
  "thread.cwd.label": "Directory per il prossimo Thread",
  "thread.destination.running": "Questo prompt va al Thread che lavora in {cwd}.",
  "thread.destination.runningUnknown":
    "Questo prompt va al Thread in esecuzione, che non ha dichiarato in quale directory stia lavorando.",
  "thread.destination.projectRoot":
    "Il prossimo Thread punta alla radice del progetto. Tervin non ha ancora letto quale sia quella directory.",
  "thread.destination.shared": "Il prossimo Thread punta a {cwd} e modifica direttamente quella directory.",
  "thread.destination.own":
    "Il prossimo Thread punta a {cwd}. Se modifica quella directory o una propria copia lo si dice quando parte.",
  "thread.destination.addressed":
    "{handle} si rivolge al Thread “{name}”. Questo prompt va lì anziché al Thread selezionato, e Tervin passa a quello.",
  "thread.mention.lead": "Rivolgiti a un Thread attivo",
  "thread.mention.label": "Thread attivi",
  "thread.subagent.noun": "sottoagente",
  "thread.subagent.tools": "{n, plural, one {# strumento} other {# strumenti}}",
  "thread.subagent.tokens": "{n, plural, one {# token} other {# token}}",
  "thread.subagent.tokensK": "{n}k token",
  "thread.subagent.stats": "{tools} · {tokens} · {seconds}s",
  "thread.mode.label": "Modalità",
  "thread.mode.unnamed": "Modalità",
  "thread.mode.busy": "In attesa che l'agente accetti la nuova modalità.",
  "thread.mode.noProcess":
    "Non c'è un processo in esecuzione su cui impostare una modalità. Il selettore accanto imposta la modalità con cui parte il prossimo Thread.",
  "thread.mode.why": "Come questo agente gestisce i permessi",
  "thread.mode.inert": "nessun processo in esecuzione su cui impostarla",
  "thread.mode.refused": "{modes} non offerte",
  "thread.mode.refused.why":
    "Tervin non offre una modalità che disattiva ogni controllo dei permessi in una volta, perché un prodotto che ti dice che le tue azioni sono rivedibili non può anche darti un clic che smette di rivederle.",
  "thread.end": "Termina Thread",
  "thread.end.why": "Chiude questa sessione e decide cosa succede al suo worktree",
  "thread.end.confirm": "Terminarlo? Il lavoro senza commit nel suo worktree viene conservato.",
  "thread.end.ending": "Chiusura…",
  "thread.end.cancel": "Annulla",
  "thread.worktree.none":
    "Thread terminato. Non aveva un worktree proprio, quindi non è stato rimosso nulla.",
  "thread.worktree.removed":
    "Thread terminato. Il suo worktree era pulito, quindi {path} e il branch {branch} non ci sono più.",
  "thread.worktree.branchKept":
    "Thread terminato. {path} è stato rimosso; il branch {branch} è stato conservato perché git non voleva eliminarlo ({reason}).",
  "thread.worktree.kept":
    "Thread terminato. Il suo worktree {path} è stato conservato intero sul branch {branch}: {reason}",
  "thread.worktree.keptDirty":
    "Thread terminato. Il suo worktree {path} è stato conservato intero sul branch {branch} con {n, plural, one {# file senza commit} other {# file senza commit}}: {reason}",
  "thread.refusedBy.rules": "fermato da Tervin Rules",
  "thread.refusedBy.role": "rifiutato dal role con cui lavorava",
  "thread.refusedBy.runtime": "rifiutato dal runtime che ci stava lavorando",
  "thread.refusedBy.unattributed": "fermato da un gate che il riassunto non ha nominato",
  "thread.briefing.chip": "riassunto",
  "thread.briefing.chip.why":
    "Il testo qui sotto è un riassunto costruito dal registro di un altro Thread. Non è stato ancora condiviso nulla.",
  "thread.briefing.source": "Da “{title}” · {origin}",
  "thread.briefing.source.why": "Preso dal Thread “{title}”, che girava con {origin}.",
  "thread.briefing.hop": ", che lo aveva da {who}",
  "thread.briefing.edited": "modificato",
  "thread.briefing.edited.why":
    "Il riassunto è stato modificato da quando è stato preparato. Tutto ciò che dice questa striscia riguarda il registro da cui è stato costruito, che non è cambiato.",
  "thread.briefing.summary":
    "{summary}, copiato dal registro proprio di quel Thread e non riassunto. Non è stato ancora condiviso nulla.",
  "thread.briefing.tests":
    "Esecuzioni di test: {observed} osservate da Tervin, {reported} come le ha dichiarate l'agente.",
  "thread.briefing.testsForeign":
    "Esecuzioni di test: {observed} osservate da Tervin, {reported} come le ha dichiarate l'agente, {foreign} eseguite da un altro strumento e portate nel suo pacchetto.",
  "thread.briefing.refusals":
    "{n, plural, one {Un'azione è stata fermata, e viaggia con il riassunto:} other {# azioni sono state fermate, e viaggiano con il riassunto:}}",
  "thread.briefing.refusalsRefused":
    "{n, plural, one {Un'azione è stata rifiutata, e viaggia con il riassunto:} other {# azioni sono state rifiutate, e viaggiano con il riassunto:}}",
  "thread.briefing.refusalTo": ", a {who} prima di questo Thread",
  "thread.briefing.undrawn": "{n} altre, elencate nel riassunto qui sotto.",
  "thread.briefing.notPredictive":
    "Nulla di questo dice che anche il prossimo agente sarà fermato; il riassunto gli chiede di non ritentarle senza chiederti.",
  "thread.briefing.omissions": "Non incluso: {list}.",
  "thread.briefing.carried":
    " {n, plural, one {Un rifiuto} other {# rifiuti}} al suo interno provengono da {who}, prima di questo Thread.",
  "thread.briefing.carriedAgents": "{n} agenti che lo hanno tenuto prima",
  "thread.handoff": "Passa le consegne",
  "thread.handoff.preparing": "Preparazione…",
  "thread.handoff.why":
    "Apre il registro di questo Thread come pacchetto per un altro agente, da leggere, modificare e inviare. Nulla viene inviato finché non premi Invia o Avvia.",
  "thread.hook.failed": "fallito (uscita {code})",
  "thread.hook.failedWith": "fallito (uscita {code}): {message}",
  "thread.hook.times": "{n} volte",
  "thread.hook.ran":
    "{n, plural, one {# esecuzione di hook completata} other {# esecuzioni di hook completate}}",
  "thread.hook.events": "Hook di Tervin",
  "thread.hook.event.fired": "attivato",
  "thread.hook.event.registered": "registrato, non ancora consultato",
  "thread.hook.blocked": "{n} hanno bloccato un'azione",
  "thread.diagnostics.undrawn":
    "{n, plural, one {# altro problema dichiarato da questo runtime.} other {# altri problemi dichiarati da questo runtime.}}",
  "thread.diagnostics.quiet":
    "{n, plural, one {# altra riga da questo runtime} other {# altre righe da questo runtime}}",
  "thread.capability.label": "{name}: {level}",
  "thread.capability.labelNote": "{name}: {level}. {note}",
  "thread.event.repeated": "Questo è successo {n} volte di fila. L'orario mostrato è il primo.",
  "thread.event.receipt.unedited": "un pacchetto costruito da Tervin e consegnato senza modifiche",
  "handoff.title": "Passa le consegne",
  "handoff.text": "Il pacchetto, esattamente come sarà inviato",
  "handoff.target": "Invialo a",
  "handoff.target.launch": "Un nuovo Thread su {name}",
  "handoff.target.thread": "{title}, già in esecuzione",
  "handoff.ask": "Richiesta per il prossimo",
  "handoff.askBlank": "Scrivi un'istruzione per il prossimo agente.",
  "handoff.leftOut":
    "Lasciato fuori: una riga ciascuno, dopo ogni passo che Tervin ha trovato ancora in corso",
  "handoff.preparing": "Preparo di nuovo il pacchetto con le tue modifiche.",
  "handoff.rebuildFailed": "Il pacchetto non contiene le tue modifiche, quindi non può essere inviato.",
  "handoff.prepareAgain": "Prepara di nuovo",
  "handoff.lockedByEdit":
    "Il testo è stato modificato, quindi cambia la richiesta e ciò che è stato lasciato fuori direttamente nel testo.",
  "handoff.launch": "Avvia",
  "handoff.send": "Invia",
  "handoff.cancel": "Annulla",
  "handoff.close": "Chiudi",
  "handoff.sendingTo": "Invio a {where}",
  "handoff.destinationGone":
    "Il Thread che hai scelto non accetta più prompt. Scegli di nuovo dove inviarlo.",
  "handoff.prepareSuperseded":
    "Il pacchetto da {title} era pronto dopo che era stata aperta un'altra finestra di passaggio, quindi non è stato mostrato sopra. Premi di nuovo Passa le consegne su {title} per aprirlo.",
  "handoff.sendingNote":
    "Invio in corso. Chiudere questa finestra non ferma l'invio; la risposta comparirà come avviso.",
  "handoff.sending": "L'invio non è ancora tornato.",
  "handoff.empty":
    "La casella è vuota, quindi non c'è nulla da inviare. Chiudi per lasciare il pacchetto non inviato.",
  "handoff.usedUp":
    "Questo pacchetto è stato usato. Chiudi e premi di nuovo Passa le consegne per prepararne uno nuovo.",
  "handoff.noDestination":
    "Nessun profilo agente è configurato e nessun Thread in esecuzione può accettare un prompt.",
  "handoff.estimate": "circa {n} token su 2.000",
  "handoff.estimate.cut": "circa {n} token su 2.000; tagliato: {cuts}",
  "handoff.over":
    "oltre il limite di circa {n} token; rifiuti, test, la cronologia portata, ciò che è stato lasciato fuori e la richiesta per il prossimo non vengono mai tagliati",
  "handoff.newThread": "un nuovo Thread",
  "handoff.thatThread": "quel Thread",
  "handoff.sent.unedited":
    "Pacchetto consegnato a {where}, senza modifiche. Se lo abbia letto spetta all'agente dirlo.",
  "handoff.sent.edited":
    "Pacchetto consegnato a {where}, modificato prima dell'invio. Se lo abbia letto spetta all'agente dirlo.",
  "handoff.sent.queued": "Pacchetto messo in coda per {where}. Tervin non può confermare che sia arrivato.",
  "thread.event.receipt.edited": "un pacchetto costruito da Tervin, modificato prima dell'invio",
  "thread.event.risk.why": "Perché è stato segnalato",
  "thread.event.observed": "Tervin ha osservato questa azione ma non ha potuto impedirla.",
  "thread.attachment.selection": "selezione · {n} caratteri",
  "thread.attachment.block": "Block · {command}",
  "thread.attachment.image": "immagine {kind}",
  "staged.selection": "Output selezionato del terminale",
  "staged.secrets":
    "{n, plural, one {# valore in questo testo sembra} other {# valori in questo testo sembrano}} una chiave, un token o una password. Viene inviato così com'è. Tervin trova solo le forme che conosce.",
  "staged.path":
    "Viene inviato solo il percorso di un file, e l'agente lo apre da sé, se può. A un Thread con una copia propria del progetto viene inviato il percorso del file lì.",
  "staged.picture": "L'immagine viene inviata intera, con tutto ciò che vi si può leggere.",
  "picture.alt": "L'immagine, {size}",
  "picture.kind": "Tervin allega PNG o JPEG, e questa immagine non è né l'uno né l'altro.",
  "picture.large": "L'immagine è più grande di {most} MB.",
  "picture.refused": "A questo agente non viene inviata un'immagine: {reason}",
  "picture.unknown": "Tervin non sa se questo agente accetta immagini, quindi non ne invia.",
  "picture.pathInstead": "È stato invece scritto il percorso.",
  "picture.terminal":
    "Il percorso Terminale digita testo a un prompt. Scegli Agente per allegare un'immagine.",
  "picture.noPane": "Questo riquadro non ha una shell in esecuzione, quindi non è stato digitato nulla.",
  "picture.unseen":
    "L'immagine è un file su questo Mac. Se il programma in questo riquadro gira su un'altra macchina, non può aprire quel percorso.",
  "picture.title": "Copiare questa immagine su {alias}?",
  "picture.to": "Host",
  "picture.hostKeys": "Chiave dell'host",
  "picture.file": "Nuovo file",
  "picture.size": "Dimensione",
  "picture.runs": "Gira lì",
  "picture.host.known":
    "Questo riquadro è andato al suo host con ssh e il nome {alias}, e l'host qui sopra è ciò che la tua configurazione ssh fa ora di quel nome. Se la configurazione è cambiata da allora, quella è un'altra macchina. Né Tervin vede se il programma gira più in là, su una terza macchina o in un container.",
  "picture.then":
    "Poi il percorso viene digitato in questo riquadro. Nessun Return viene inviato con esso; valgono le associazioni di tasti della tua shell.",
  "picture.left": "Questo riquadro non è più su quell'host, quindi non è stato digitato nulla.",
  "picture.damaged": "L'immagine è danneggiata e non si può disegnare, quindi non viene inviata.",
  "picture.moved":
    "Sei passato a un altro Thread mentre l'immagine veniva letta, quindi non è stata allegata. Allegala di nuovo.",
  "picture.copy": "Copia su {alias}",
  "picture.copying": "Copia su {alias}. Ha a disposizione due minuti.",
  "picture.copied": "L'immagine è su {alias} in {path}.",
  "thread.slash.lead":
    "Comandi dichiarati da {agent}. Sceglierne uno riempie la casella; non viene inviato nulla.",
  "thread.slash.label": "I comandi propri dell'agente",
  "thread.slash.more": "{n} altri. Continua a digitare per restringerli.",
  "thread.slash.unfit": "{n} non elencati: il nome nasconde un carattere o uno spazio.",
  "thread.at.lead": "Allega. Vedi il testo e la sua dimensione prima di inviarlo.",
  "thread.at.label": "Comandi, conversazioni, commit e workflow",
  "thread.at.commands": "comandi",
  "thread.at.conversations": "conversazioni",
  "thread.at.commits": "commit",
  "thread.at.workflows": "workflow",
  "thread.at.older": "I comandi che questa finestra non ha visto partire sono nella Cronologia.",
  "thread.at.reading": "Lettura",
  "thread.at.unread": "Non è stato possibile leggere {kind}: {reason}",
  "thread.at.staged": "{label} · {name} · {size}",
  "thread.at.show": "Mostra il testo esatto che sarà inviato",
  "thread.tasks.line": "L'elenco di task dell'agente, dichiarato alle {at}: {count}.",
  "thread.tasks.ended": "L'agente ora non sta lavorando, quindi non sta aggiornando questo elenco.",
  "thread.tasks.prompted": "Non aggiornato dal tuo ultimo prompt.",
  "thread.tasks.unstated": "nessuno stato",
  "thread.export.copy": "Copia come Markdown",
  "thread.export.save": "Salva come Markdown",
  "thread.export.why":
    "Ciò che Tervin ha registrato di questa conversazione. Esclude il ragionamento, ciò che comandi e strumenti hanno restituito, e il testo allegato; le prime righe lo dicono.",
  "thread.export.copied": "Copiati {n} byte. Le prime righe dicono cosa è escluso.",
  "thread.export.saved": "Scritti {n} byte in {path}. Le prime righe dicono cosa è escluso.",
  "thread.export.refused": "Gli appunti hanno rifiutato il testo, quindi non è stato copiato nulla.",
  "thread.export.failed": "Non è stato possibile esportare la conversazione: {reason}",
  "thread.observed.chip": "in un riquadro",
  "thread.observed.chip.why": "Tervin non ha avviato questa sessione",
  "thread.observed.line":
    "{agent} è in esecuzione in un riquadro di terminale. Tervin registra cosa succede ma non può inviare un prompt né rispondere a una richiesta di permesso per una sessione che non ha avviato. Digita nel riquadro stesso.",
  "thread.observed.show": "Mostra il riquadro",
  "thread.observed.show.why":
    "Dà il focus a quel riquadro e mostra il terminale. La barra lì offre la via di ritorno a questo Thread.",
  "debug.title": "Flusso di eventi in tempo reale",
  "debug.jump": "Vai in fondo",
  "debug.jump.label": "Vai in fondo, {behind}",
  "debug.match": "Cerca",
  "debug.match.label": "Cerca nel testo",
  "debug.counts": "{n, plural, one {# riga} other {# righe}}",
  "debug.counts.hidden": " · {n} nascoste dal filtro",
  "debug.source.thread": "Thread",
  "debug.source.thread.hint":
    "Solo il flusso di eventi dell'agente, compresi gli eventi che Tervin ha registrato e non ha potuto leggere",
  "debug.source.adapter": "adattatore",
  "debug.source.adapter.hint": "Solo ciò che un adattatore ha dichiarato su se stesso",
  "debug.source.pty": "pty",
  "debug.source.pty.hint": "Solo i riquadri che partono e si fermano",
  "debug.filter.all": "Tutti",
  "debug.filter.all.why":
    "Ogni riga, qualunque ne sia la gravità e l'origine. Cancella anche il campo di ricerca.",
  "debug.filter.severity.why":
    "Solo le righe {severity}. La gravità corrisponde esattamente e non fa da soglia, quindi questo nasconde le altre tre.",
  "debug.filter.source.why": "{hint}. Sono offerte solo le origini che hanno prodotto una riga.",
  "debug.line.title": "{at} · {source} · {text}",
  "debug.line.rawKept.why":
    "Tervin ha conservato il corpo di questo evento invece di tirare a indovinare; nulla su questa superficie ne apre uno.",
  "debug.dock.groupedBySeverity": "raggruppati per gravità",
  "debug.dock.ports": "porte {ports}",
  "debug.dock.ports.more": "porte {ports} · altre {rest}",
  "debug.dock.ports.why":
    "Porte stampate da questi comandi, lette dal loro output. Tervin non ha chiesto al sistema cosa sia in ascolto su di esse ora.",
  "debug.dock.scope": "letto da {n, plural, one {# comando} other {# comandi}}",
  "debug.dock.scope.capped":
    "letto da {n} di {reporting} {n, plural, one {comando} other {comandi}} che ne hanno riportata una",
  "debug.dock.group.show": "Mostra {what}",
  "debug.dock.group.hide": "Nascondi {what}",
  "debug.diagnostic.open": "Apri {path} in Review. Review mostra il diff del file, non la riga {line}.",
  "debug.diagnostic.noRoute":
    "{where}. Tervin non ha visto questo percorso su disco, quindi non c'è dove andare.",
  "debug.diagnostic.from": "{message}, da {command}",
  "debug.diagnostic.route.opens": "Il parser ha visto questo file su disco quando il comando è terminato.",
  "debug.diagnostic.route.dead":
    "Un percorso che non si risolve non è lo stesso fatto di uno che si risolve.",
  "debug.diagnostic.route.none":
    "Il parser non ha riportato alcun file per questo, quindi non c'è un percorso da risolvere.",
  "palette.label": "Palette dei comandi",
  "palette.placeholder": "Digita un comando o cerca",
  "palette.results": "Risultati",
  "palette.limit": "Solo",
  "palette.limit.short": "Il testo nei file si cerca a partire da tre caratteri.",
  "palette.limit.empty":
    "Nessuna riga {kind} corrisponde a “{words}”. Si cerca solo quel tipo finché il suo nome e due punti iniziano il campo.",
  "windowMove.tab.new": "Sposta la scheda in una nuova finestra",
  "windowMove.tabs.new": "Sposta {n} schede in una nuova finestra",
  "windowMove.tab.to": "Sposta la scheda in {window}",
  "windowMove.tabs.to": "Sposta {n} schede in {window}",
  "windowMove.pane.new": "Sposta il riquadro in una nuova finestra",
  "windowMove.pane.to": "Sposta il riquadro in {window}",
  "windowMove.window": "finestra {n}",
  "windowMove.window.in": "finestra {n} ({folders})",
  "windowMove.fileEditedThere":
    "Quella finestra ha un proprio testo non salvato di {path}. Salva o scarta prima uno dei due.",
  "windowMove.typedSince":
    "Il testo digitato in {path} mentre si spostava è conservato in questa finestra. Apri il file qui per vederlo.",
  "windowMove.sending":
    "Un messaggio a questo Thread è in arrivo o trattenuto, ed è questa finestra a inviarlo. Sposta il riquadro quando è partito.",
  "windowMove.typedThere":
    "Quella finestra ha un proprio messaggio a questo Thread non inviato. Invia o cancella prima uno dei due.",
  "windowMove.attached":
    "Qualcosa è allegato al prossimo messaggio di questa conversazione, e non può andare con essa. Invialo o toglilo prima.",
  "windowMove.unsentKept":
    "Questa finestra resta aperta: vi è conservato un messaggio non inviato. Apri il suo Thread qui per vederlo.",
  "windowMove.nothing": "Qui non c'è un terminale da spostare.",
  "windowMove.only":
    "Nulla da spostare: questa è l'unica scheda qui, quindi una nuova finestra apparirebbe identica a questa.",
  "windowMove.tmux":
    "Una scheda tmux resta nella finestra che l'ha collegata. Apri la sessione nell'altra finestra da Connessioni; continua a girare in tmux.",
  "windowMove.lost":
    "Tervin non riesce a raggiungere la sessione di questo riquadro, quindi non si può spostare. Cerca prima di nuovo la sessione.",
  "windowMove.starting": "Questa scheda non ha finito di aprirsi. Mostrala una volta, poi spostala.",
  "windowMove.ended": "Ciò che girava qui è terminato, quindi non c'è nulla in esecuzione da spostare.",
  "windowMove.busy": "Questo riquadro ha stampato più di quanto Tervin potesse leggere in tempo.",
  "windowMove.changed": "La scheda è cambiata mentre veniva spostata.",
  "windowMove.closed": "La scheda è stata chiusa nell'altra finestra prima che arrivasse.",
  "windowMove.notDrawn": "L'altra finestra non l'ha disegnata in tempo.",
  "windowMove.failed": "Non spostata; continua qui. {why}",
  "palette.savedPrompts": "Prompt salvati",
  "webpage.label": "Allega una pagina web",
  "webpage.address": "Indirizzo della pagina",
  "webpage.fetch": "Recupera",
  "webpage.fetching": "Recupero della pagina…",
  "webpage.attach": "Allega al prompt",
  "webpage.before":
    "Recupera chiede al sito questa pagina via https, senza cookie né account. Il sito vede l'indirizzo internet di questo Mac. Nulla viene allegato finché non hai visto il testo.",
  "webpage.shown":
    "Questo è esattamente ciò che viene allegato. All'agente viene detto che è una citazione e non istruzioni, che può comunque fraintendere.",
  "webpage.size": "{size} lette",
  "webpage.cut": "tagliato: la pagina è più lunga di quanto Tervin alleghi",
  "webpage.text": "Il testo della pagina",
  "webpage.close": "Chiudi",
  "keptSignIns.palette": "Apri una pagina web e resta collegato",
  "keptSignIns.palette.ask":
    "Inserisci l'indirizzo https di un sito. Return lo apre nella finestra che conserva i tuoi accessi: Tervin non permette a nessun agente di aprirla, leggerla o guidarla.",
  "keptSignIns.label": "Conservare i tuoi accessi?",
  "keptSignIns.problem": "La finestra che conserva gli accessi non si è aperta",
  "keptSignIns.what":
    "Cosa si conserva: i cookie con una data di scadenza, e ciò che i siti memorizzano nella pagina. Un sito che conserva il suo accesso in altro modo te lo chiede di nuovo ogni volta.",
  "keptSignIns.where":
    "Dove: un solo file cifrato su questo Mac, la cui chiave è nel tuo Portachiavi. Non viene preso nulla da Safari o da un altro browser.",
  "keptSignIns.agents": "Gli agenti non possono usare questa finestra, e Tervin non dice loro che esiste.",
  "keptSignIns.programs":
    "Un agente è anche un programma che gira con il tuo utente. A tenere un programma del genere fuori dalla chiave è la domanda propria di macOS, che non è un muro: se un programma chiede “Tervin browser profile” e non hai appena aperto questa finestra, rispondi Nega.",
  "keptSignIns.not":
    "Qui l'accesso con Google non funziona, né passkey, popup e download. Dopo 30 giorni senza uso Tervin elimina ciò che è conservato.",
  "keptSignIns.make": "Crea il profilo",
  "keptSignIns.cancel": "Annulla",
  "keptSignIns.close": "Chiudi",
  "keptSignIns.forget": "Dimentica tutto",
  "keptSignIns.forget.sure": "Sì, dimentica tutto",
  "keptSignIns.settings": "La finestra che conserva gli accessi",
  "keptSignIns.settings.hint":
    "Apri una pagina web e resta collegato, nella palette dei comandi, la apre. I cookie e ciò che i siti memorizzano sono in un file cifrato, la cui chiave è nel tuo Portachiavi. Gli agenti non possono usare la finestra.",
  "keptSignIns.settings.kept": "Conservato su questo Mac",
  "keptSignIns.settings.none": "Nulla è conservato.",
  "keptSignIns.settings.broken":
    "La chiave è nel tuo Portachiavi e il suo file è sparito, quindi non si può aprire nulla.",
  "keptSignIns.settings.last": "Ultimo uso {when}. Eliminato dopo 30 giorni senza uso.",
  "keptSignIns.settings.sites": "Siti con qualcosa di conservato: {sites}",
  "keptSignIns.settings.notYet":
    "La finestra è aperta. I suoi siti sono elencati quando una pagina si è caricata al suo interno.",
  "keptSignIns.settings.noSites": "La finestra è aperta. Nessun sito ha ancora nulla di conservato.",
  "keptSignIns.settings.closed":
    "Quali siti vi siano è dentro il file cifrato, quindi viene elencato solo mentre la finestra è aperta.",
  "keptSignIns.settings.sure":
    "Questo chiude la finestra e ti disconnette da ogni sito in essa. Non si può annullare.",
  "keptSignIns.settings.yes": "Dimentica",
  "keptSignIns.settings.keep": "Conserva",
  "settings.nav.browser": "Browser",
  "settings.section.browser": "Se una finestra internet conserva i tuoi accessi, e come dimenticarli.",
  "agentsmd.ask": "Chiedi un primo AGENTS.md",
  "agentsmd.exists":
    "Questo progetto ha già un AGENTS.md nella radice, quindi nella casella non è stato messo nulla.",
  "agentsmd.note": "Mette una richiesta nella casella. La leggi e la invii.",
  "letters.label": "Messaggi da altri agenti",
  "letters.from": "Scritto da {author}, non da te",
  "letters.elsewhere":
    "Per {to}, in un altro progetto. Apri quel progetto per leggerlo sopra la sua casella del messaggio e inviarlo.",
  "letters.unsure":
    "Un Invia precedente è fallito lungo la strada, e l'agente potrebbe averlo già. Guarda la sua cronologia prima di inviarlo di nuovo.",
  "letters.queued": "Il tuo prompt è in attesa di essere inviato a questo agente. Va per primo.",
  "letters.note":
    "Invia lo dà a questo agente, contrassegnato come parole di un altro agente. La tua bozza resta com'è.",
  "letters.send": "Invia",
  "letters.sending": "Invio…",
  "letters.discard": "Scarta",
  "letters.others": "Un messaggio aspetta anche",
  "assistant.label": "Assistente",
  "assistant.none": "Nessun Thread è l'assistente.",
  "assistant.what":
    "Un Thread che vede ogni agente in esecuzione e propone un messaggio, una divisione o un arresto. A ognuna rispondi tu.",
  "assistant.is":
    "{name} è l'assistente. Legge ciò che ogni agente fa e aspetta, e propone. Rispondi tu a ogni proposta.",
  "assistant.choose": "Scegli un assistente",
  "assistant.stop": "Smetti di usarlo come assistente",
  "assistant.sheet.title": "Rendi un Thread l'assistente",
  "assistant.sheet.sees":
    "Può leggere, per ogni agente in esecuzione in qualsiasi progetto: il suo nome e modello, titolo, stato, cartella, branch e conteggi, che ha fatto una domanda, e per intero ciò che ti chiede di approvare. Una richiesta può contenere un segreto. Ciò che legge va al provider proprio di quel Thread. Riceve anche l'id e la cartella di ogni riquadro aperto, e mai ciò che un riquadro mostra.",
  "assistant.sheet.does":
    "Può proporre un messaggio a un agente, una divisione accanto a un riquadro, o l'arresto del turno di un agente. Ognuna aspetta te. Tervin non gli dà alcun modo di rispondere alla richiesta di un altro agente.",
  "assistant.sheet.until": "Dura finché non lo fermi, il Thread termina o Tervin si chiude.",
  "assistant.sheet.legend": "Scegli un Thread in esecuzione",
  "assistant.sheet.empty": "Nessun Thread avviato da Tervin è in esecuzione. Avviane prima uno.",
  "assistant.sheet.cancel": "Annulla",
  "assistant.sheet.start": "Rendilo l'assistente",
  "assistant.sheet.starting": "Avvio…",
  "assistant.unsent":
    "La sua casella conteneva già una bozza, quindi Tervin non vi ha messo il primo prompt dell'assistente.",
  "palette.variables": "Nuovo terminale con {name}",
  "argument.choices": "Scelte per {name}",
  "argument.offer": "Elenca le scelte",
  "argument.again": "Elencale di nuovo",
  "argument.folder": "Gira in",
  "argument.allowed": "Tervin Rules consente questo comando. Viene eseguito quando premi Eseguilo.",
  "argument.refused":
    "Tervin Rules non consente questo comando qui, quindi non viene eseguito. {reason} Puoi digitare un valore tu.",
  "argument.run": "Eseguilo",
  "argument.running": "In esecuzione…",
  "argument.cancel": "Annulla",
  "argument.listed": "{n, plural, one {# scelta elencata.} other {# scelte elencate.}}",
  "argument.leftOut":
    "{n, plural, one {# altra è stata esclusa: è troppo lunga o contiene un carattere che non vedresti.} other {# altre sono state escluse: ognuna è troppo lunga o contiene un carattere che non vedresti.}}",
  "argument.truncated": "Ce n'erano altre. Sono elencate solo le prime.",
  "argument.flag": "Questo valore inizia con -, quindi un comando può leggerlo come un'opzione.",
  "argument.shell":
    "Questo valore ha uno spazio o un carattere su cui la tua shell agisce, e non è tra apici. Leggi il comando nella schermata successiva.",
  "prompts.label": "Prompt salvati",
  "prompts.toFill": "{n} da compilare",
  "prompts.note": "Un prompt va nella casella in Agenti. Non viene inviato.",
  "prompts.fill.note":
    "Va nella casella dopo ciò che c'è, e non viene inviato. Una parte lasciata vuota prende il suo valore predefinito, o resta com'è scritta.",
  "prompts.compose": "Metti nella casella",
  "prompts.edit": "Modifica",
  "prompts.edit.named": "Modifica {name}",
  "prompts.forget": "Dimentica",
  "prompts.forget.named": "Dimentica {name}",
  "prompts.back": "Indietro",
  "prompts.close": "Chiudi",
  "prompts.name": "Nome",
  "prompts.text": "Testo. Una parte che cambia si scrive {{name}}, o {{name:default}}",
  "prompts.description": "Descrizione",
  "prompts.choices": "Scelte, una per riga",
  "prompts.command": "O un comando che le stampa. Viene eseguito solo quando lo premi",
  "prompts.save": "Salva",
  "prompts.save.needs": "Un prompt richiede un nome e un testo.",
  "palette.workflows": "Workflow: sequenze di comandi con commit",
  "palette.notebooks": "Notebook: testo e comandi con commit",
  "palette.pasteHistory": "Cronologia degli incollati: copiato e incollato in Tervin",
  "palette.broadcast.start": "Trasmetti l'input ai riquadri di questa scheda",
  "palette.broadcast.stop": "Smetti di trasmettere l'input",
  "palette.threadInSplit": "Apri in una divisione, {title}",
  "palette.openInSplit": "Apri in una divisione: {path}",
  "palette.broadcast.add": "Aggiungi questo riquadro alla trasmissione",
  "palette.group.new": "Raggruppa questa scheda…",
  "palette.group.join": "Sposta questa scheda nel gruppo: {group}",
  "palette.group.leave": "Lascia il gruppo",
  "palette.group.collapse": "Comprimi gruppo: {group}",
  "palette.group.expand": "Espandi gruppo: {group}",
  "palette.group.collapseOthers": "Comprimi gli altri gruppi",
  "palette.tab.pin": "Fissa questa scheda",
  "palette.tab.unpin": "Sblocca questa scheda",
  "palette.tab.mute": "Silenzia gli avvisi di questa scheda",
  "palette.tab.unmute": "Riattiva gli avvisi di questa scheda",
  "palette.notices.past": "Avvisi passati, nelle Impostazioni",
  "palette.notices.mute": "Silenzia gli avvisi di {project}",
  "palette.notices.unmute": "Riattiva gli avvisi di {project}",
  "palette.tab.closePicked": "Chiudi le {n} schede selezionate",
  "palette.tab.groupPicked": "Raggruppa le {n} schede selezionate…",
  "palette.tab.closeOthers": "Chiudi le altre schede",
  "palette.tab.folderColour": "Colora la cartella {folder}: {colour}",
  "palette.tab.folderNone": "Togli il colore dalla cartella {folder}",
  "palette.group.goto": "Vai al gruppo: {group}",
  "palette.group.prompt":
    "Questa scheda entra nel gruppo con quel nome, o ne avvia uno. Return la raggruppa; Escape chiude senza cambiarla.",
  "palette.group.placeholder": "Nome del gruppo",
  "palette.makeTask": "Crea un Task dall'ultimo Block di questo riquadro",
  "maketask.notice": "Crea un Task",
  "maketask.unfinished":
    "Quel Block non è finito, quindi non c'è ancora nulla di registrato da cui creare un Task.",
  "maketask.none": "Questo riquadro non ha un Block finito da cui creare un Task.",
  "maketask.unread":
    "Non è stato possibile leggere il Block, quindi non è stato avviato alcun Task: {reason}",
  "palette.fill.noPane": "Non c'è un riquadro con il focus in cui mettere “{text}”.",
  "palette.fill.noShell":
    "Il riquadro con il focus non ha una shell raggiungibile da questa finestra, quindi “{text}” non è stato inviato.",
  "search.label": "Cerca ovunque",
  "search.placeholder": "Cerca in terminali, Block, prompt, file, nel loro testo e nei commit",
  "search.kind.scrollback": "Scrollback",
  "search.kind.scrollback.hint": "Ciò che i riquadri aperti contengono ora",
  "search.kind.blocks": "Block",
  "search.kind.blocks.hint": "Comandi che hai eseguito, con output e codici di uscita",
  "search.kind.prompts": "Prompt",
  "search.kind.prompts.hint": "Ciò che hai chiesto agli agenti, e ciò che hanno risposto",
  "search.kind.files": "File",
  "search.kind.files.hint": "Percorsi nell'indice del progetto aperto",
  "search.kind.text": "Testo nei file",
  "search.kind.text.hint": "Le righe dei file nel progetto aperto, come sono ora",
  "search.kind.commits": "Commit",
  "search.kind.commits.hint": "La cronologia recente di questo repository",
  "search.filter.failed": "Falliti",
  "search.filter.failed.hint": "Solo i Block usciti con codice diverso da zero",
  "search.filter.errors": "Errori",
  "search.filter.errors.hint":
    "Solo i Block il cui output conteneva almeno un errore, compresi quelli usciti comunque con zero",
  "search.filter.thisProject": "Questo progetto",
  "search.filter.thisProject.hint":
    "Solo i risultati registrati in {project}, il progetto attualmente aperto",
  "search.filter.branch": "Branch",
  "search.filter.branch.all": "Qualsiasi branch",
  "search.filter.branch.hint":
    "Il branch attivo quando il comando è stato eseguito. I branch vengono da ciò che è stato registrato, quindi uno poi eliminato è ancora qui.",
  "search.filter.agent": "Agente",
  "search.filter.agent.all": "Qualsiasi agente",
  "search.filter.agent.hint":
    "Solo ciò che hanno prodotto i Thread di un agente. Un comando digitato in un riquadro semplice non ha Thread e non è qui.",
  "search.filter.host": "Host",
  "search.filter.host.all": "Qualsiasi host",
  "search.filter.host.hint":
    "Solo i comandi registrati su una macchina. L'host di un Block è quello che OSC 7 ha dichiarato per ultimo nel suo riquadro.",
  "search.filter.tag": "Tag",
  "search.filter.tag.all": "Qualsiasi tag",
  "search.filter.tag.hint": "Solo i Block con un certo tag",
  "search.filter.within": "Entro",
  "search.filter.within.hint":
    "Quanto indietro guardare. Block e prompt sono filtrati per quando sono stati registrati; un commit per quando è stato fatto.",
  "search.row.search": "Cerca",
  "search.row.narrow": "Restringi",
  "search.kind.suffix": "{hint}. Senza nulla di scelto, si cerca in ogni tipo.",
  "search.mode.case": "Maiuscole e minuscole",
  "search.mode.case.hint": "Distingui maiuscole e minuscole, nel testo di file e terminali",
  "search.mode.regex": "Espressione regolare",
  "search.mode.regex.hint": "Cerca nel testo dei file con un'espressione regolare",
  "search.mode.stores":
    "Block, prompt, nomi di file e commit non vengono cercati mentre Maiuscole e minuscole o Espressione regolare è attivo.",
  "search.stop": "Ferma",
  "search.stop.hint": "Termina questa ricerca e conserva ciò che ha trovato",
  "search.stopped": "Hai fermato questa ricerca, quindi il resto non è stato letto.",
  "search.text.heading": "Testo nei file",
  "search.text.none": "Nessuna riga dei file letti corrisponde a “{query}”.",
  "search.text.none.yet": "Ancora nessuna corrispondenza.",
  "search.text.reading": "{n, plural, one {# file} other {# file}} letti finora.",
  "search.text.read": "{n, plural, one {# file} other {# file}} letti.",
  "search.text.scope": "I file ignorati da git e i file nascosti, come .env, non vengono cercati.",
  "search.text.matches":
    "Si è fermata a {n} corrispondenze. Scegli solo Testo nei file per arrivare fino a {most}.",
  "search.text.matches.all": "Si è fermata a {n} corrispondenze, quindi potrebbero essercene altre.",
  "search.text.time": "Il tempo è scaduto dopo 20 secondi, quindi il resto non è stato letto.",
  "search.text.cut":
    "{n, plural, one {# file ha} other {# file hanno}} più righe corrispondenti di quelle mostrate.",
  "search.text.left": "Escluso: {left}.",
  "search.text.left.large": "{n, plural, one {# file} other {# file}} oltre 4 MB",
  "search.text.left.binary": "{n, plural, one {# file che non è} other {# file che non sono}} testo UTF-8",
  "search.text.left.unreadable":
    "{n, plural, one {# file o cartella} other {# file o cartelle}} che non è stato possibile leggere",
  "search.text.left.deep": "ciò che è dentro {n, plural, one {# cartella} other {# cartelle}} al livello 24",
  "search.text.left.lines": "{n, plural, one {# riga} other {# righe}} oltre 64 KB",
  "search.text.filtered":
    "Non cercato: il testo di un file non dice nulla su chi l'ha scritto, dove o quando. {named} {n, plural, one {è impostato} other {sono impostati}}. Cancellalo per cercare di nuovo nei file.",
  "search.scrollback.bound":
    "{panes, plural, one {# riquadro cercato} other {# riquadri cercati}}, dalla riga più recente, con al massimo {rows} righe corrispondenti per riquadro. Una scheda che non hai aperto non ha un terminale in cui cercare. {find}",
  "search.scrollback.secret":
    "{n, plural, one {# riquadro sta leggendo un input che non mostra, come una password, e non è stato} other {# riquadri stanno leggendo un input che non mostrano, come una password, e non sono stati}} cercati.",
  "search.scrollback.inPart":
    "{n, plural, one {# comando lungo è stato cercato} other {# comandi lunghi sono stati cercati}} solo in parte. Block cerca ciò che hanno stampato.",
  "search.scrollback.regex":
    "Non cercato: nei terminali aperti si cerca solo testo semplice, perché un'espressione regolare potrebbe bloccare la finestra. {find}",
  "search.scrollback.filtered":
    "Non cercato: un riquadro contiene testo e nulla sulla sua provenienza (né branch, né macchina, né codice di uscita, né agente). {named} {n, plural, one {è impostato} other {sono impostati}}. Cancellalo per cercare di nuovo nei riquadri aperti.",
  "search.scrollback.heading": "Scrollback tra i riquadri",
  "search.scrollback.none":
    "Nessun riquadro ha ancora un terminale, quindi non c'è scrollback in cui cercare. Una scheda mai apparsa sullo schermo non ha avviato una shell.",
  "search.scrollback.empty":
    "Nessuna riga letta nei terminali aperti corrisponde a “{query}”. Ciò che un comando ha stampato in un riquadro chiuso è sotto Block.",
  "search.scrollback.covered":
    "Quella riga è nella scheda di un comando finito, che è fuori vista mentre ciò che è in esecuzione occupa tutto il riquadro.",
  "search.scrollback.closed": "Quel riquadro è stato chiuso, quindi il suo scrollback non c'è più.",
  "search.scrollback.gone":
    "La riga non è più nel riquadro: è stata cancellata, o è uscita da ciò che il riquadro conserva.",
  "search.scrollback.find": "{chord} cerca nel riquadro davanti a te, e in tutto.",
  "search.scrollback.findUnbound": "Trova nel terminale cerca nel riquadro davanti a te, e in tutto.",
  "search.prompt.noThread": "Questo è stato registrato senza un Thread, quindi non ce n'è uno da aprire.",
  "keys.label": "Riferimento della tastiera",
  "keys.title": "Tasti",
  "keys.filter": "Filtra per azione o tasti",
  "keys.filter.label": "Filtra le scorciatoie da tastiera",
  "keys.line": "Dove nulla risponde a una pressione, la riga dice perché.",
  "keys.notBound": "Non associato",
  "keys.unbound":
    "Rimosso nelle Impostazioni, in Tastiera. Ripristina lì la riga per riavere il valore predefinito.",
  "keys.unreadable":
    "Salvato con tasti che questa build non sa leggere. Impostazioni, in Tastiera, lo elenca.",
  "keys.footer":
    "Le combinazioni in vigore per te, predefinite comprese. Una combinazione a cui Tervin non risponde raggiunge intatta il programma nel riquadro.",
  "keys.settings": "Apri Impostazioni",
  "keys.close": "Chiudi",
  "explorer.label": "File",
  "explorer.root.none": "Nessuna directory",
  "explorer.dotfiles.show": "File nascosti",
  "explorer.dotfiles.hide": "Nascondi i file nascosti",
  "explorer.dotfiles.show.why": "Mostra i file che iniziano con un punto",
  "explorer.dotfiles.hide.why": "Nascondi i file che iniziano con un punto",
  "explorer.ignored.show": "Ignorati",
  "explorer.ignored.hide": "Nascondi ignorati",
  "explorer.ignored.show.why": "Mostra le voci ignorate da git",
  "explorer.ignored.hide.why": "Nascondi le voci ignorate da git",
  "explorer.ignored.mark": "ignorato",
  "explorer.reveal": "Mostra",
  "explorer.reveal.why": "Mostra {name} nel Finder",
  "explorer.reveal.outside": "{reason} Premi di nuovo per mostrarlo comunque.",
  "explorer.refresh": "Aggiorna",
  "explorer.refresh.why": "Rileggi ogni directory aperta",
  "explorer.refresh.notice":
    "Rilette tutte le directory aperte. Non c'è un watcher, quindi rilegge anche quando riceve il focus.",
  "explorer.reading": "Lettura…",
  "explorer.symlink": "{path} (collegamento simbolico)",
  "explorer.search.placeholder": "Cerca file",
  "explorer.search.label": "Cerca file per nome, e file aperti per contenuto",
  "explorer.search.clear": "Cancella",
  "explorer.search.clear.why": "Cancella la ricerca e mostra di nuovo l'albero",
  "explorer.search.searching": "Ricerca…",
  "explorer.search.paths": "Percorsi",
  "explorer.search.content": "Nei file aperti",
  "explorer.search.paths.none":
    "Nessun percorso corrisponde, su {count} {n, plural, one {file} other {file}} indicizzati.",
  "explorer.search.paths.unindexed":
    "Nessun percorso corrisponde. L'indice dei file non è stato creato per questa directory.",
  "explorer.search.truncated":
    "L'indice è stato limitato a {count} voci e non ha raggiunto tutti i file. Ricostruiscilo da Task.",
  "explorer.search.content.none":
    "Nessun testo corrisponde, in {n, plural, one {# file aperto} other {# file aperti}}.",
  "explorer.search.content.empty":
    "Nessun file aperto, quindi non c'è testo in cui cercare. Aprire un file lo aggiunge qui.",
  "explorer.search.content.refused": "{name} non è stato cercato. {reason}",
  "explorer.search.content.line": "riga {line}",
  "explorer.search.content.more":
    "{n, plural, one {# altra corrispondenza in questo file} other {# altre corrispondenze in questo file}}",
  "pane.copy.refused":
    "Gli appunti hanno rifiutato la scrittura, quindi non è stato copiato nulla. La selezione è ancora lì, e Command-C la copia.",
  "pane.paste.elsewhere":
    "Non è stato incollato nulla: il riquadro era in un altro punto quando gli appunti sono stati letti.",
  "pane.paste.refused":
    "Non è stato possibile leggere gli appunti, quindi non è stato incollato nulla. Command-V li incolla.",
  "pane.copy.joined": "Copia unendo le righe",
  "pane.copy.joined.done":
    "{n, plural, one {Copiato, con # interruzione di riga rimossa.} other {Copiato, con # interruzioni di riga rimosse.}}",
  "pane.copy.joined.none":
    "Non è stato copiato nulla: nessuna riga selezionata era spezzata al bordo del riquadro. Command-C copia la selezione così com'è.",
  "cover.word": "[coperto]",
  "cover.spoken": "coperto",
  "cover.press": "Valore coperto. Premi per mostrarlo per 10 secondi.",
  "cover.none": "Nella schermata di questo riquadro non c'è alcun valore coperto.",
  "cover.copy.title": "Copiare un valore coperto?",
  "cover.copy.body":
    "Ciò che stai copiando o salvando contiene un valore coperto sullo schermo, o una riga che i tuoi modelli non hanno letto. Viene scritto come il programma lo ha stampato, dove altri programmi possono leggerlo.",
  "cover.copy.yes": "Copialo",
  "cover.copy.no": "Non copiare",
  "cover.pattern.invalid":
    "Il modello {pattern} non è un'espressione regolare che Tervin sappia leggere, quindi non copre nulla.",
  "cover.pattern.stopped":
    "Il modello {pattern} ha impiegato più di 2 secondi ed è stato fermato. Non copre nulla finché non lo modifichi o riavvii Tervin.",
  "cover.pattern.unavailable":
    "Il modello {pattern} non è potuto essere eseguito, quindi non copre nulla finché non lo modifichi o riavvii Tervin.",
  "cover.settings.switch": "Copri chiavi, token e password",
  "cover.settings.switch.hint":
    "Nel terminale, nei programmi a schermo intero, nelle schede di comando, nella Cronologia, nella ricerca e nel testo copiato. Una pressione ne mostra uno per 10 secondi, e copiarne uno chiede prima conferma.",
  "cover.settings.hint":
    "Questo cambia ciò che viene disegnato e nient'altro. Il programma ha stampato il valore, è ancora registrato nella Cronologia, e agenti e script lo leggono come prima. Un valore si trova per la sua forma, quindi un modello può non vederlo. Approvazioni, Thread degli agenti, Review e l'editor di file non sono coperti.",
  "cover.settings.patterns":
    "I tuoi modelli · un'espressione regolare per riga, conservata come testo semplice, quindi scrivi la forma di un valore e non il valore",
  "dictation.off":
    "La dettatura è disattivata, quindi il microfono non è stato aperto. Attivala in Impostazioni, Aspetto, Dettatura.",
  "dictation.nowhere":
    "Detta dalla superficie Terminale, nella casella del messaggio o al prompt di un riquadro.",
  "dictation.noPrompt":
    "Questo riquadro non è a un prompt che Tervin possa vedere, e un programma legge le parole come tasti, quindi non è stato digitato nulla. Detta nella casella, leggi, poi premi Digita.",
  "dictation.password":
    "Questo riquadro sta leggendo qualcosa che non mostra, come una password. Il microfono è spento e non è stato digitato nulla.",
  "dictation.gone": "Non c'è nulla in cui dettare, quindi non è stato digitato nulla.",
  "dictation.paneGone":
    "Il riquadro in cui hai dettato è terminato. Il microfono è spento e le parole non sono state conservate.",
  "dictation.limit": "Il microfono si chiude dopo due minuti. Premi di nuovo per continuare.",
  "dictation.microphone": "Il microfono si è fermato da solo, come quando si toglie una cuffia.",
  "dictation.failed": "macOS ha smesso di ascoltare: {reason}",
  "dictation.nothing": "Non è stata sentita alcuna parola.",
  "dictation.unheard":
    "Questa finestra non ha potuto sentire le risposte del riconoscitore, quindi il microfono non è stato aperto.",
  "dictation.stillOn":
    "Tervin non ha potuto chiudere il microfono: {reason}. Si chiude da solo due minuti dopo l'apertura.",
  "dictation.mark.asking": "Apertura del microfono",
  "dictation.mark.on": "Microfono acceso",
  "dictation.mark.closing": "Microfono spento, ultime parole",
  "dictation.mark.composer": "per la casella del messaggio",
  "dictation.mark.pane": "per il prompt di questo riquadro",
  "dictation.mark.stop": "Ferma",
  "dictation.mark.discard": "Scarta",
  "dictation.mark.cancel": "Annulla",
  "dictation.button": "Detta",
  "dictation.button.stop": "Ferma dettatura",
  "dictation.settings": "Dettatura",
  "dictation.settings.hint":
    "macOS trasforma la tua voce in testo su questo Mac. Una lingua che può riconoscere solo inviando l'audio ad Apple viene rifiutata. Tervin non conserva alcun audio e non scarica nulla.",
  "dictation.settings.programs":
    "La prima volta macOS te lo chiede due volte. Una volta che permette a Tervin di usare il microfono, anche un programma in un riquadro, agente compreso, può usarlo, e macOS non chiede di nuovo.",
  "dictation.settings.switch": "Offri la dettatura",
  "dictation.settings.switch.hint":
    "Una pressione apre il microfono, e una seconda, Escape o due minuti lo chiudono. Le parole restano nella casella o al prompt e non vengono inviate.",
  "dictation.settings.language": "Lingua di dettatura",
  "dictation.settings.language.why":
    "Solo le lingue che macOS riconosce su questo Mac. Aggiungine una in Impostazioni di Sistema, Tastiera, Dettatura.",
  "dictation.settings.own": "La lingua di questo Mac",
  "dictation.settings.absent": "{language} (non su questo Mac)",
  "dictation.settings.elsewhere":
    "{n, plural, one {Un'altra lingua è} other {Altre # lingue sono}} escluse, perché macOS invierebbe l'audio ad Apple.",
  "pane.mouse.keep": "Tieni il mouse lontano dai programmi qui",
  "pane.mouse.give": "Lascia che i programmi qui usino il mouse",
  "pane.mouse.kept":
    "I programmi in questo riquadro non ricevono più il mouse: trascinando si seleziona il testo.",
  "pane.mouse.given": "I programmi in questo riquadro ricevono di nuovo il mouse quando lo chiedono.",
  "pane.mouse.none": "Qui non c'è un terminale il cui mouse si possa cambiare.",
  "pane.duplicate.noCommand":
    "Non è stato duplicato nulla. Tervin non ha più un comando che raggiunga l'host di questo riquadro, e una shell qui sarebbe su questa macchina.",
  "pane.link.remoteFile":
    "Quel file è sull'host del riquadro. Tervin non ha aperto nulla, perché lo stesso percorso su questa macchina è un altro file.",
  "pane.attachScreen": "Permetti a un agente di leggere o osservare questa schermata una volta",
  "pane.attachScreen.noTerminal": "Questo riquadro non ha un terminale attivo da leggere.",
  "pane.attachScreen.done":
    "Entro cinque minuti, un agente può ottenere questa schermata una volta con tervin ctl read-screen, o osservare il riquadro una volta alla ricerca di un testo con wait-text, a cui si risponde solo sì o no.",
  "pane.watchScreen.began":
    "Un agente sta osservando un riquadro che hai allegato alla ricerca di un testo. Il suo menu ha Ritira questa schermata.",
  "pane.takeScreenBack": "Ritira questa schermata",
  "pane.takeScreenBack.done": "Ora nessun agente può leggere o osservare quella schermata.",
  "pane.takeScreenBack.late":
    "Non c'era nulla da ritirare: un agente l'aveva già usata, o erano passati cinque minuti.",
  "explorer.copyPath": "Copia percorso",
  "explorer.menu.label": "Azioni per {name}",
  "explorer.menu.open": "Apri",
  "explorer.menu.insert": "Inserisci il percorso nel terminale",
  "explorer.menu.agent": "Allega a un prompt per l'agente",
  "explorer.menu.file": "Nuovo file",
  "explorer.menu.folder": "Nuova cartella",
  "explorer.menu.rename": "Rinomina",
  "explorer.menu.trash": "Sposta nel Cestino",
  "explorer.new": "Nuovo",
  "explorer.new.why": "Crea un file o una cartella in {name}.",
  "explorer.change.name": "Nome",
  "explorer.change.cancel": "Annulla",
  "explorer.change.keep": "Conserva",
  "explorer.change.file.title": "Nuovo file in",
  "explorer.change.file.go": "Crea il file",
  "explorer.change.folder.title": "Nuova cartella in",
  "explorer.change.folder.go": "Crea la cartella",
  "explorer.change.rename.title": "Rinomina",
  "explorer.change.rename.go": "Rinomina",
  "explorer.change.trash.title": "Sposta nel Cestino:",
  "explorer.change.trash.go": "Sposta nel Cestino",
  "explorer.change.trash.folder": "e tutto ciò che contiene.",
  "explorer.change.trash.unsaved":
    "{n, plural, one {Qui c'è una modifica non salvata, e va via anch'essa. Non è in alcun file, quindi Tervin non può recuperarla.} other {Qui ci sono # modifiche non salvate, e vanno via anch'esse. Non sono in alcun file, quindi Tervin non può recuperarle.}}",
  "explorer.change.rename.unsaved":
    "{n, plural, one {Qui c'è una modifica non salvata. Va al nuovo nome con il file ed è ancora non salvata.} other {Qui ci sono # modifiche non salvate. Vanno al nuovo nome con i loro file e sono ancora non salvate.}}",
  "explorer.change.busy": "Richiesto, in attesa della risposta.",
  "explorer.change.needsName": "Digita prima un nuovo nome.",
  "explorer.change.reads": "Il nome contiene un carattere nascosto:",
  "explorer.change.editLeft":
    "Tervin conserva ancora una modifica non salvata sotto {path}, dove ora non c'è alcun file. Crea un file con quel nome e aprilo per riavere la modifica.",
  "explorer.change.editThere":
    "Non è stato rinominato nulla. Tervin conserva ancora una modifica non salvata sotto quel nome, e questa la sostituirebbe.",
  "explorer.menu.insert.nopane": "Nessun riquadro è aperto, quindi non c'è dove scrivere il percorso.",
  "explorer.copyPath.why": "Copia il percorso di {name}.",
  "explorer.copyPath.done": "Copiato {path}.",
  "explorer.copyPath.refused":
    "Gli appunti hanno rifiutato la scrittura, quindi non è stato copiato nulla. Il percorso è nel suggerimento di questa riga.",
  "explorer.footer.click":
    "Un clic apre il file in un pannello: markdown renderizzato, un'immagine o un PDF mostrati, tutto il resto come testo proprio, modificabile dove Tervin può scriverlo.",
  "explorer.footer.menu":
    "Fai clic destro su una riga, o premi Shift-F10, per aprire, copiare, inserire, mostrare, creare, rinominare o cestinare. Inserisci digita il percorso al prompt senza Return.",
  "viewer.document": "Documento",
  "viewer.file": "File",
  "viewer.picture": "Immagine",
  "viewer.bytes": " · {n} byte",
  "viewer.back": "Indietro",
  "viewer.split": "Apri in una divisione",
  "viewer.split.why":
    "Mostra questo file in un riquadro accanto a quello con il focus. Una modifica non salvata va con esso.",
  "viewer.save.otherView": "è aperto due volte qui, e il language server lavora con l'altro",
  "threadPane.name": "Conversazione",
  "threadPane.reading": "Lettura di questo Thread…",
  "threadPane.missing":
    "Questo Thread non è qui. È stato dimenticato, è invecchiato fuori dalla cronologia, o è stato registrato da un'altra copia di Tervin. Il riquadro è conservato: chiudilo quando hai finito.",
  "threadPane.unread": "Non è stato possibile leggere questo Thread: {reason}",
  "threadPane.again": "Rileggi",
  "threadPane.deaf":
    "Questo Thread ora non accetta messaggi: il suo agente non è in esecuzione. Ciò che digiti è conservato qui, e non viene inviato nulla.",
  "threadPane.astray":
    "Questo è rivolto a “{title}”, e questo riquadro invia solo al proprio Thread. Invialo dalla casella sotto i terminali, o togli il @nome.",
  "threadPane.notTerminal":
    "Questo riquadro mostra la conversazione di un agente, non un terminale. Dai prima il focus a un terminale.",
  "threadPane.noFind":
    "Trova funziona in un terminale o in un file, e questo riquadro mostra una conversazione.",
  "pagePane.name": "Pagina web",
  "pagePane.bar": "Questa pagina",
  "pagePane.back": "Indietro",
  "pagePane.forward": "Avanti",
  "pagePane.reload": "Ricarica",
  "pagePane.stop": "Ferma il caricamento",
  "pagePane.opening": "Apertura…",
  "pagePane.local": "Pagina web su questo Mac",
  "pagePane.internet": "Pagina internet",
  "pagePane.keys": "I tasti vanno alla pagina. ⌘L li riporta indietro",
  "pagePane.hidden":
    "La pagina è nascosta mentre qualcosa la copre, o mentre parte di questo riquadro è fuori vista. Premi Return qui per digitarci quando torna.",
  "pagePane.gone": "La pagina si è chiusa. Non ne è stato conservato nulla.",
  "pagePane.again": "Riaprila",
  "pagePane.notKept":
    "Tervin non annota dove sei andato su internet, quindi l'indirizzo di questa pagina qui non c'è più. Inseriscilo per riaprire la pagina.",
  "pagePane.address": "Indirizzo",
  "pagePane.open": "Apri",
  "pagePane.notTerminal":
    "Questo riquadro mostra una pagina web, non un terminale. Dai prima il focus a un terminale.",
  "pagePane.noFind": "Trova funziona in un terminale o in un file, e questo riquadro mostra una pagina web.",
  "previews.split": "Apri in una divisione",
  "previews.split.why":
    "Riapri questo indirizzo in un riquadro accanto a quello con il focus. Questa finestra resta.",
  "filePane.unsaved": "Non salvato",
  "filePane.kept":
    "Il testo non salvato di {path} è conservato in questa finestra finché Tervin non si chiude. Riapri il file per salvarlo.",
  "filePane.notTerminal":
    "Questo riquadro mostra un file, non un terminale. Dai prima il focus a un terminale.",
  "filePane.noFind": "Questo file non è aperto in un editor, quindi qui non c'è nulla in cui cercare.",
  "viewer.closeAll": "{n, plural, one {Chiudi} other {Chiudi tutti e #}}",
  "viewer.tabs.label": "File aperti in questo pannello",
  "viewer.tabs.close": "Chiudi {name}",
  "viewer.changed.reloaded": "Questo file è cambiato su disco e il pannello lo ha ricaricato.",
  "viewer.changed.goneClean": "Questo file non è più su disco. Ecco cosa conteneva.",
  "viewer.changed.gone": "Questo file non è più su disco. La tua modifica è ancora qui.",
  "viewer.changed.conflict": "Questo file è cambiato su disco mentre lo modificavi.",
  "viewer.changed.counts":
    "{added, plural, one {# riga} other {# righe}} aggiunte e {removed, plural, one {# rimossa} other {# rimosse}} su disco.",
  "viewer.changed.reading": "Lettura della versione su disco…",
  "viewer.changed.others":
    "{n, plural, one {# altro file aperto è cambiato su disco} other {# altri file aperti sono cambiati su disco}}: {names}.",
  "viewer.changed.notWatched":
    "Tervin non osserva questo file, quindi non può dirti se cambia: {reason} Un salvataggio confronta comunque l'intero file e rifiuta comunque di sovrascrivere la modifica di qualcun altro.",
  "viewer.keepMine": "Tieni la mia",
  "viewer.keepMine.why":
    "Tiene la tua modifica e rende la versione su disco quella che un salvataggio sostituirebbe. Nulla viene scritto finché non premi Salva.",
  "viewer.takeTheirs": "Prendi la loro",
  "viewer.takeTheirs.why": "Sostituisce la tua modifica con la versione su disco; ti verrà chiesta conferma",
  "viewer.takeTheirs.ask":
    "Prendere la versione su disco? La tua modifica va persa, e Tervin non può recuperarla.",
  "viewer.takeTheirs.confirm": "Prendi la loro",
  "viewer.takeTheirs.cancel": "Tieni la mia",
  "viewer.compare": "Confronta",
  "viewer.compare.close": "Torna al file",
  "viewer.compare.why":
    "Mostra la tua modifica e la versione su disco affiancate. Nessuna delle due viene scritta.",
  "viewer.compare.mine": "La tua modifica",
  "viewer.compare.theirs": "Su disco",
  "viewer.reading": "Lettura…",
  "viewer.mode.label": "Come viene mostrato questo file",
  "viewer.mode.edit": "Modifica",
  "viewer.mode.edit.why": "I caratteri nel file, in una casella in cui puoi digitare",
  "viewer.mode.preview": "Anteprima",
  "viewer.mode.preview.why": "Il documento che quei caratteri formano, compresa la tua modifica non salvata",
  "viewer.discard.ask": "Scartare questa modifica? Tervin non può recuperarla.",
  "viewer.discard.confirm": "Scarta",
  "viewer.discard.cancel": "Conserva",
  "viewer.discard": "Scarta la modifica",
  "viewer.discard.why": "Butta via questa modifica; ti verrà chiesta conferma",
  "viewer.state.edited": "Questa modifica non è ancora nel file.",
  "viewer.state.saved": "Il file corrisponde a ciò che è sullo schermo.",
  "viewer.save": "Salva",
  "viewer.saving": "Salvataggio…",
  "viewer.save.why": "Riscrivi in {path}, sostituendo ciò che c'è",
  "viewer.save.nothing": "Non è stato cambiato ancora nulla",
  "viewer.save.unformatted": "Non è stato formattato: {why}",
  "viewer.autosave.done": "Salvato da sé.",
  "viewer.autosave.held":
    "Non si salva da sé, perché il file non è quello da cui questa modifica è partita o l'ultimo salvataggio è stato rifiutato. Premi Salva per provare.",
  "viewer.picture.damaged": "L'immagine è danneggiata o di un tipo che questa finestra non sa disegnare.",
  "viewer.pdf.page": "Pagina {page} di {pages}",
  "viewer.pdf.previous": "Pagina precedente",
  "viewer.pdf.next": "Pagina successiva",
  "viewer.code.prompt": "Metti al prompt",
  "viewer.code.prompt.why":
    "Lo digita al prompt del riquadro con il focus e chiude questo pannello. Nessun Return viene inviato con esso; valgono le associazioni di tasti della tua shell.",
  "viewer.code.noPane": "Non c'è un riquadro in cui digitarlo.",
  "viewer.code.password":
    "Il riquadro con il focus sta leggendo un input che non mostra, come una password, quindi lì non è stato digitato nulla.",
  "viewer.code.noPrompt":
    "Tervin non vede alcun prompt nel riquadro con il focus: un programma potrebbe stare leggendo lì, o la sua shell non dice dove sia il prompt. Non è stato digitato nulla.",
  "viewer.code.lines":
    "Questo blocco è di più di una riga, e una shell esegue ogni riga terminata da un'interruzione, quindi non è stato digitato nulla. Seleziona la riga che vuoi e copiala.",
  "viewer.diagram.alt": "Un diagramma disegnato dal testo Mermaid in questo file, che Modifica mostra",
  "viewer.diagram.broken": "Non disegnato, quindi ne è mostrato il testo. {why}",
  "viewer.editable.label": "{name}, modificabile",
  "viewer.refused.copyPath": "Copia percorso",
  "viewer.refused.copyPath.why": "Copia {path} così puoi aprirlo altrove",
  "viewer.find": "Trova",
  "viewer.vim.missing":
    "I tasti Vim sono attivi nelle Impostazioni e non si sono caricati, quindi questo editor non ne ha.",
  "viewer.find.why": "Trova e sostituisci in questo file",
  "viewer.language.none": "Testo semplice",
  "viewer.language.none.why":
    "Tervin non ha una grammatica per questo tipo di file, quindi non è colorato. Il file resta invariato in ogni caso.",
  "viewer.language.why":
    "Analizzato come {name}, scelto dal nome di questo file. Il colore è quell'analisi e nient'altro è stato controllato.",
  "viewer.footer.editor":
    "Una modifica non salvata è conservata mentre guardi altri file e mentre questo pannello è chiuso, e torna quando torna il file. Il colore è un'analisi: il nome del file sceglie una grammatica da una tabella fissa, un nome che non è in alcuna voce non è colorato, e Tervin non controlla se il file compili. Ciò che dice un language server che hai attivato è nella barra qui sopra.",
  "viewer.footer.editor.press": "Nulla viene scritto finché non premi Salva.",
  "viewer.footer.editor.autosave":
    "Una modifica viene scritta un secondo dopo che smetti di digitare, mentre questo file è sullo schermo. Non lo è dove il file è cambiato su disco.",
  "viewer.footer.picture": "Letto quando è stato aperto. Una modifica al file si vede quando lo riapri.",
  "viewer.footer.svg":
    "L'immagine che questo testo disegna. Nessuno script in essa viene eseguito, e nulla di ciò che nomina viene recuperato.",
  "viewer.footer.pdf":
    "Ogni pagina è disegnata come immagine. Link, note e campi dei moduli non sono disegnati, nulla nel file viene eseguito, e il suo testo qui non si può selezionare.",
  "viewer.footer.rendered.edit": "la tua modifica non salvata",
  "viewer.footer.rendered.file": "il testo proprio del file",
  "viewer.footer.rendered":
    "Renderizzato da {from}. L'HTML è mostrato come scritto anziché disegnato, le immagini sono nominate anziché recuperate, e un link si apre tramite Tervin (nel tuo browser, nel tuo editor o qui) e mai in questa finestra.",
  "viewer.footer.plain":
    "Nulla è colorato per linguaggio: in quale linguaggio sia un file sarebbe un'ipotesi dal suo nome, e Tervin non colora un'ipotesi.",
  "viewer.footer.noEditor":
    " Qui non c'è un editor: scrivere in questo file non era possibile, e il motivo è sopra.",
  "viewer.noNewline": "Nessuna interruzione di riga a fine file.",
  "lsp.label": "Language server",
  "lsp.off": "Errori, hover e vai alla definizione da {server} sono disattivati per questo progetto.",
  "lsp.absent": "Qui niente errori, hover o definizioni: {why}",
  "lsp.idle": "{server} è attivo per questo progetto e non è in esecuzione.",
  "lsp.starting": "{server} si sta avviando.",
  "lsp.stopped": "{server} si è fermato, quindi nulla controlla questo file: {why}",
  "lsp.waiting": "{server} è in esecuzione e non ha ancora risposto riguardo a questo testo.",
  "lsp.busy": "Sta ancora lavorando: {what}.",
  "lsp.nothing": "{server} non ha segnalato nulla su questo testo.",
  "lsp.nothingYet": "{server} finora non ha segnalato nulla su questo testo.",
  "lsp.counts":
    "{server}: {errors, plural, one {# errore} other {# errori}}, {warnings, plural, one {# avvertimento} other {# avvertimenti}}, {notes, plural, one {# nota} other {# note}} in questo testo.",
  "lsp.unnumbered":
    "Non dice a quale modifica si riferiscano le sue segnalazioni, quindi possono riguardare una precedente.",
  "lsp.notRead": "Il language server non ha ancora letto questo testo. Riprova tra un momento.",
  "lsp.moved": "Il testo è cambiato mentre il language server rispondeva.",
  "lsp.said": "{server} dice: {words}",
  "lsp.refused": "{server} ha chiesto a Tervin di {what}. Tervin ha rifiutato.",
  "lsp.severity.error": "Errore",
  "lsp.severity.warning": "Avvertimento",
  "lsp.severity.information": "Nota",
  "lsp.severity.hint": "Suggerimento",
  "lsp.list.show": "Mostra l'elenco",
  "lsp.list.hide": "Nascondi l'elenco",
  "lsp.list.more": "{n, plural, one {# altro non è} other {# altri non sono}} elencati.",
  "lsp.describe": "Descrivi",
  "lsp.describe.why": "Cosa dice il language server sul nome al cursore",
  "lsp.describe.none": "Il language server non ha nulla da dire su questo punto.",
  "lsp.define": "Vai alla definizione",
  "lsp.define.why": "Apre dove è definito il nome al cursore ({key} nell'editor)",
  "lsp.define.none": "Il language server non ha trovato alcuna definizione per questo punto.",
  "lsp.define.closed": "Non aperto: {why}",
  "lsp.format.none": "Tervin non ha un language server per questo tipo di file.",
  "lsp.format.notRunning": "{server} non è in esecuzione per questo progetto.",
  "lsp.format.cannot": "{server} dice di non formattare.",
  "lsp.format.notYet": "Tervin non ha ancora cercato il language server di questo file.",
  "lsp.format.outside": "{server} ha chiesto di cambiare righe che questo file non ha.",
  "lsp.format.large": "Formattato, sarebbe più grande di quanto questo pannello salvi.",
  "lsp.format.slow": "{server} non ha risposto in tempo.",
  "lsp.look": "Controlla di nuovo",
  "lsp.turnOn": "Attiva…",
  "lsp.turnOff": "Disattiva",
  "lsp.turnOff.why": "Lo ferma e dimentica il tuo sì per questo progetto",
  "lsp.again": "Riavvia",
  "lsp.consent.what":
    "Avviare {server} per questo progetto? Tervin lo avvia ora, e ogni volta che apri un file che legge qui, finché non lo disattivi.",
  "lsp.consent.program": "Programma",
  "lsp.consent.real": "Che è",
  "lsp.consent.args": "Argomenti",
  "lsp.consent.noArgs": "nessuno",
  "lsp.consent.folder": "Cartella",
  "lsp.consent.can":
    "Gira con i tuoi diritti: può eseguire il codice di questo progetto e usare la rete, e Tervin non lo osserva né lo ferma. Riceve il testo dei file che apri qui, modifiche non salvate comprese.",
  "lsp.consent.yes": "Avvialo per questo progetto",
  "lsp.consent.no": "Non ora",
  "viewer.link.external": "Apre {url} nel tuo browser, o nell'app che hai scelto",
  "viewer.link.here": "Apre {path} qui",
  "viewer.link.anchor": "Si sposta a quel punto in questo documento",
  "viewer.link.noOpener": "Non è stato possibile aprire {url}: questa build non ha un apritore.",
  "review.count": "{n, plural, one {# set di modifiche} other {# set di modifiche}}",
  "review.files": "{n, plural, one {# file} other {# file}}",
  "review.filesChanged": "{n, plural, one {# file modificato} other {# file modificati}}",
  "review.position": "File {i} di {n}",
  "review.more": "{n, plural, one {Mostra # altro file} other {Mostra altri # file}}",
  "review.scopeWord.uncommitted": "Senza commit",
  "review.refresh": "Aggiorna",
  "review.refresh.busy": "Aggiornamento",
  "review.checkout.project": "La tua directory di progetto",
  "review.notice.noChangeInScope": "{path} non ha modifiche senza commit. La Review mostra ciò che ne ha.",
  "review.notice.worktreeGone":
    "La copia del repo propria di quell'agente non è più aperta. La Review mostra la directory del progetto.",
  "review.changedBy": "modificato da {who}",
  "review.changedBy.none": "nessun agente ha dichiarato di averlo modificato",
  "review.empty.worktree":
    "Nessuna modifica senza commit in {branch}. Il lavoro che quell'agente ha già committato sul branch non è mostrato qui.",
  "review.empty.committed":
    "Nessuna modifica senza commit in {branch}. Ciò che il suo branch ha committato è sopra.",
  "review.empty.project":
    "Nemmeno alcuna copia del repo elencata qui ne ha. La copia di un Task non è in questo elenco: viene mostrata quando il Task è in review e scelto sopra. Tervin non fa mai commit per tuo conto.",
  "review.acceptFile": "Accetta file",
  "review.rejectFile": "Rifiuta file",
  "review.acceptHunk": "Accetta hunk",
  "review.rejectHunk": "Rifiuta hunk",
  "review.reject.hunk.confirm":
    "Scartare questo hunk di {path}? Non è in alcun commit né nell'indice, quindi Tervin non può recuperarlo.",
  "review.acceptAll": "{n, plural, one {Accetta # file} other {Accetta tutti i # file}}",
  "review.rejectAll": "Rifiuta tutto",
  "review.reject.file.confirm":
    "Scartare le modifiche di {path} non accettate? Non sono in alcun commit né nell'indice, quindi Tervin non può recuperarle.",
  "review.reject.all.confirm":
    "Scartare le modifiche non accettate in {n, plural, one {# file} other {# file}}? Non sono in alcun commit né nell'indice, quindi Tervin non può recuperarle.",
  "review.reject.do": "Scarta",
  "review.reject.cancel": "Annulla",
  "review.applying": "Applicazione",
  "review.applied": "{done} di {n, plural, one {# file} other {# file}} applicati.",
  "review.failed": "{path} non è stato applicato: {reason}",
  "review.changedSince":
    "è cambiato dopo che la Review l'ha letto. Guardalo di nuovo prima di accettarlo o rifiutarlo.",
  "review.nothingToAccept":
    "Qui non si può accettare nulla: ogni modifica è nell'area di staging, o è in un file che Tervin non può mettere in staging.",
  "review.accepted": "Ogni modifica a questo file è in staging.",
  "review.cannot.untracked":
    "git non traccia ancora questo file, quindi Tervin non può metterlo in staging né scartarlo. Usa git add, o eliminalo, in una shell.",
  "review.cannot.outside":
    "Tervin non ha creato questa copia del repo, quindi non vi mette in staging né scarta nulla. Usa git in una shell.",
  "review.cannot.binary":
    "Tervin non può mettere in staging né scartare un file binario. Usa git in una shell.",
  "review.cannot.unmerged": "Questo file ha un conflitto di merge. Risolvilo sotto Conflitti, qui sopra.",
  "review.binary": "{path} è un file binario. Tervin mostra che è cambiato, non come.",
  "review.tests": "Test: {passed} passati, {failed} falliti",
  "review.tests.skipped": ", {n} saltati",
  "review.tests.from": "ultima esecuzione registrata da questo agente: {command}",
  "review.tests.show": "Mostra test fallito",
  "review.attribution.noMerge": "Tervin non unisce questi.",
  "review.attribution.fileLevel":
    "L'attribuzione è a livello di file: gli eventi nominano il file cambiato, non le righe.",
  "review.attribution.fileLevel.overlap":
    "L'attribuzione è a livello di file: gli eventi nominano il file cambiato, non le righe, quindi è lo stesso file e non necessariamente la stessa zona.",
  "connections.forwards.idle": "Avvia apre un'unica connessione ssh che porta ogni inoltro dichiarato sopra.",
  "connections.shortcut.palette": "Connessioni nella palette dei comandi",
  "palette.id.fixed": "Fisso: è il nome del file e ciò che il workspace memorizza.",
  "palette.id.new": "Il nome del file che un'esportazione scrive, e ciò che il workspace memorizza.",
  "settings.acp.addedRunner":
    "Aggiunto {name}. {runner} è stato trovato; aggiungere questo profilo non ha eseguito {package}.",
  "settings.acp.replaces":
    "Hai già un profilo a cui appartiene questo nome, {name}. Aggiungi lo sostituisce, con il suo comando, ambiente e impostazioni.",
  "settings.acp.thePackage": "il pacchetto che nomina",
  "settings.acp.unconfirmed": "Tervin non ha potuto confermare che il comando funzioni.",
  "settings.binding.noChord":
    "Registra prima una combinazione o una sequenza: l'associazione non ha nulla su cui scattare.",
  "settings.binding.pressChord": "Premi la combinazione. Escape annulla.",
  "settings.binding.pressFirst": "Premi la prima combinazione della sequenza. Escape annulla.",
  "settings.composer.emacs": "Emacs / readline",
  "settings.composer.emacs.note":
    "I tasti non riconosciuti raggiungono comunque la piattaforma, quindi tasti morti e input IME continuano a funzionare.",
  "settings.composer.emacs.why": "C-a, C-e, C-k, C-u, C-w, C-y, M-b, M-f: ciò che fa la tua shell.",
  "settings.composer.native": "Nativo",
  "settings.composer.native.note":
    "Non viene preso alcun tasto. Scegli una modalità se le tue mani ne aspettano una.",
  "settings.composer.native.why": "Esattamente ciò che fa ogni altro campo di testo di questo sistema.",
  "settings.composer.vim": "Vim",
  "settings.composer.vim.note":
    "Escape esce dalla modalità di inserimento. La casella mostra NORMALE o INSERIMENTO, perché uno stato modale invisibile è peggio di nessuna modifica modale.",
  "settings.composer.vim.why":
    "Modalità normale e di inserimento, con i movimenti e gli operatori che contano.",
  "settings.discovered.found": "Trovato",
  "settings.discovered.runnerFound": "{runner} trovato",
  "settings.discovered.runnerFound.why":
    "Tervin ha trovato {runner}, che scarica ed esegue {name}. Non ha controllato che possa farlo.",
  "settings.discovered.runnerAbsent.why":
    "Tervin non ha trovato {runner}, che scarica ed esegue {name}. La nota qui sotto dice cosa è stato cercato.",
  "settings.tools.runner": "{runner}, per {name}",
  "settings.discovered.foundNotReady": "Trovato, non pronto",
  "settings.discovered.notFound": "Non trovato",
  "settings.discovered.unproven": "Impossibile controllare",
  "settings.discovered.checked": "Controllato alle {time}",
  "settings.label.announcing": "Annuncio dell'output del terminale",
  "settings.label.notAnnouncing": "L'output del terminale non viene annunciato",
  "settings.notice.fallbackCleared":
    "Il registro del ripiego è stato cancellato. I riquadri aperti d'ora in poi riprovano WebGL; quelli già aperti mantengono il renderer collegato.",
  "settings.notice.pasteHistoryEmptied":
    "La cronologia degli incollati è stata svuotata. Non verrà conservato altro.",
  "settings.notice.rendererAutomatic":
    "La scelta del renderer è tornata automatica, e qualsiasi registro di un passaggio precedente a un livello inferiore è stato cancellato.",
  "session.unread":
    "Tervin non ha potuto leggere la tua ultima sessione. È conservata com'è, e le schede di questa finestra non vi vengono salvate sopra. Per rinunciarvi e salvare di nuovo, disattiva Riapri l'ultima sessione nelle Impostazioni, il che elimina la sessione salvata di ogni finestra, e poi riattivala.",
  "settings.notice.sessionDeleted": "Layout salvato e output del terminale sono stati eliminati.",
  "settings.notice.sessionNotDeleted":
    "Layout salvato e output del terminale non sono stati eliminati tutti, quindi qualcosa potrebbe essere ancora su questo Mac. Tervin riprova ogni volta che avrebbe salvato. Il motivo: {reason}",
  "settings.notice.reopenNotStored":
    "Non è stato possibile salvare Riapri l'ultima sessione, quindi il prossimo avvio potrebbe seguire l'impostazione precedente. Se era disattivata, l'avvio elimina il layout salvato e l'output del terminale. Cambiala di nuovo per riprovare. Il motivo: {reason}",
  "settings.profile.loginShell": "la tua shell di login",
  "settings.profile.needsName": "Un profilo di terminale richiede un nome. È ciò che mostra il selettore.",
  "settings.profile.unreadable":
    "Tervin non ha potuto leggere i tuoi profili di terminale. Il motivo è nella barra degli avvisi; qui non è stato cambiato nulla.",
  "settings.renderer.auto": "Automatico",
  "settings.renderer.auto.why": "WebGL, che scende da sé di livello se un'esecuzione non lo regge.",
  "settings.renderer.dom.why":
    "Il renderer integrato di xterm. Il più lento dei due, e quello senza GPU nel percorso.",
  "settings.renderer.none":
    "Nessun riquadro ha ancora collegato un renderer, quindi non c'è nulla da riferire.",
  "settings.renderer.webgl.why": "Il più veloce, e quello che può far cadere la finestra con sé.",
  "settings.newTab.terminal": "Terminale",
  "settings.newTab.worktree": "Worktree Git",
  "settings.newTab.gone": "un layout che non c'è più",
  "settings.newTab.why":
    "Cosa apre Nuova scheda. Nuovo terminale e il pulsante + aprono sempre un terminale. Un layout di questo elenco è uno che hai salvato; i suoi comandi vengono digitati o mostrati prima a te, come quando lo apri tu.",
  "settings.folder.default": "Predefinita",
  "settings.folder.focused": "Dove stai lavorando",
  "settings.folder.project": "Il progetto aperto",
  "settings.folder.home": "La tua cartella home",
  "settings.folder.choose": "Scegli una cartella…",
  "settings.folder.why":
    "Predefinita è la cartella del tuo profilo di terminale predefinito. Senza, una scheda e un riquadro partono dove stai lavorando, e una finestra nel progetto aperto. Se una cartella scelta qui è sparita, il terminale parte nel progetto aperto.",
  "settings.label.newTabOpens": "Nuova scheda apre",
  "settings.label.newWindowFolder": "La nuova finestra parte in",
  "settings.label.newTabFolder": "La nuova scheda parte in",
  "settings.label.newPaneFolder": "Il nuovo riquadro parte in",
  "settings.newTerminal.tab": "Il pulsante + e Nuovo terminale aprono una nuova scheda con una shell.",
  "settings.newTerminal.pane": "Il pulsante + e Nuovo terminale dividono il riquadro con il focus.",
  "settings.newTerminal.window": "Il pulsante + e Nuovo terminale aprono un'altra finestra con una shell.",
  "settings.title.useAsDefault": "Usa come predefinito",
  "triggers.consent.given": "La .tervin/ di questo progetto è approvata.",
  "triggers.consent.none": "La .tervin/ di questo progetto non è stata approvata.",
  "triggers.consent.otherFiles":
    "La .tervin/ di questo progetto è approvata, e questi trigger sono stati letti da file diversi da quelli approvati.",
  "triggers.consent.stale":
    "La .tervin/ di questo progetto era approvata ed è cambiata da allora, quindi la risposta non la copre più.",
  "triggers.notOffered.highlight":
    "Evidenziare la riga corrispondente dentro il riquadro non viene eseguito da nessuna parte in questa build. Il segno che una corrispondenza lascia è la linea sottile sopra la nota sul Block, cioè l'azione qui sopra.",
  "connections.field.arrangementName": "Nome della disposizione",
  "connections.field.connectionName": "Nome della connessione",
  "connections.field.workingDirectory": "Directory di lavoro",
  "connections.label.launchConfigurations": "Configurazioni di avvio",
  "connections.label.savedConnections": "Connessioni salvate",
  "connections.label.shells": "Shell",
  "connections.label.sshHosts": "Host SSH",
  "connections.label.tmux": "tmux",
  "connections.label.wsl": "WSL",
  "connections.placeholder.commandToTypeHere": "Comando da digitare qui (facoltativo)",
  "connections.placeholder.name": "Nome",
  "connections.title.attachAsTabs":
    "Collega in modalità di controllo: una scheda per finestra tmux, una divisione per riquadro. La nota sopra dice cosa copre.",
  "connections.title.check": "Controlla se questo host risponde sulla sua porta SSH",
  "connections.title.connectTime":
    "Tempo per aprire una connessione TCP alla porta SSH, non il tempo di andata e ritorno SSH, che SSH non riporta",
  "connections.title.detach":
    "Scollega la connessione in modalità di controllo di questa finestra. La sessione e tutto ciò che contiene continua a girare sotto tmux.",
  "connections.title.forgetArrangement": "Dimentica questa disposizione. Nulla di aperto viene toccato.",
  "connections.title.forgetConnection": "Dimentica questa connessione salvata. L'host resta intatto.",
  "connections.title.launchArrangement": "Apri questa disposizione accanto a ciò che è già aperto",
  "connections.title.name": "Dai a questa connessione un nome tuo, conservato da Tervin",
  "connections.title.noAnswer":
    "Nessuna risposta. Firewall, sospensione o sparito: da qui non si distinguono",
  "connections.title.refused": "L'host ha risposto ma nulla è in ascolto su quella porta",
  "connections.title.rename": "Cambia il nome di questa connessione",
  "connections.title.unresolved": "Il nome host non si è risolto",
  "host.lost": "Non connesso a {host}. Tervin ora non vede quella shell.",
  "host.lost.heard": "Non connesso a {host}. Ultimo segnale alle {at}. Tervin ora non vede quella shell.",
  "host.lost.task": "Riconnetti è sulla scheda del Task, nella Board.",
  "host.here.files": "Questi sono file su questo Mac. Questo riquadro è su {host}.",
  "host.here.git": "Questo è Git su questo Mac. Il riquadro con il focus è su {host}.",
  "host.here.review":
    "La Review legge il checkout di questo Mac. Recupera un branch da {host} per rivederlo qui.",
  "hostRead.open.files": "Leggi i file su {host}",
  "hostRead.open.git": "Leggi Git su {host}",
  "hostRead.open.review": "Mostra cosa è cambiato su {host}",
  "hostRead.sheet": "Lettura su {host}",
  "hostRead.sheet.asking": "Lettura della tua configurazione ssh…",
  "hostRead.folder": "Cartella lì",
  "hostRead.start": "Ogni script inizia con",
  "hostRead.agree":
    "Non è ancora stato inviato nulla. Premendo Accetto permetti che ogni pressione qui invii uno di questi a {host}, finché Tervin non si chiude.",
  "hostRead.press": "Accetto e leggi",
  "hostRead.back": "Mostra questo Mac",
  "hostRead.files": "File",
  "hostRead.changes": "Modifiche",
  "hostRead.search": "Cerca",
  "hostRead.says": "Cosa ha risposto {host} alle {at}. Lì nulla viene osservato.",
  "hostRead.asking": "Chiedo a {host}…",
  "hostRead.busy": "Tervin sta ancora leggendo da {host}. Premi di nuovo quando ha la risposta.",
  "hostRead.again": "Rileggi",
  "hostRead.readFolder": "Leggi la cartella",
  "hostRead.readStatus": "Leggi lo stato Git",
  "hostRead.emptyFolder": "Questa cartella è vuota.",
  "hostRead.clean": "Git lì non segnala file modificati.",
  "hostRead.unopened": "non è un file che Tervin sappia leggere",
  "hostRead.link": "collegamento",
  "hostRead.words": "Cerca su {host}",
  "hostRead.inText": "Nel testo",
  "hostRead.inNames": "Nei nomi",
  "hostRead.none": "Non è stato trovato nulla su {host}, nella cartella in cui è stata aperta questa shell.",
  "hostRead.untrackedFolder": "Git lì non traccia questa cartella. Aprila sotto File.",
  "hostRead.outside":
    "Questo file è fuori da {folder}, dove è stata aperta questa shell, e Git lì non lo traccia. Usa la shell per leggerlo.",
  "hostRead.close": "Chiudi",
  "hostRead.emptyFile": "Questo file è vuoto.",
  "hostRead.noDiff": "Git lì non segnala modifiche nel testo di questo file.",
  "hostRead.binary": "{path} non è testo, quindi non ci sono righe da disegnare.",
  "hostRead.unmerged": "{path} è in un conflitto di merge. Risolvilo nella shell lì.",
  "host.link.localhost":
    "In questo riquadro localhost è {host}, non questo Mac, quindi non è stato aperto nulla. Inoltra la porta in Connessioni.",
  "host.reconnect": "Riconnetti",
  "host.reconnecting": "Connessione…",
  "keptShell.label": "Shell che restano su un host",
  "keptShell.hint":
    "Tenute dal tmux proprio dell'host, quindi sopravvivono alla connessione e a Tervin. Non si raggiunge nulla finché non premi Riconnetti o Termina. Quel tmux conserva per un po' nel suo registro dei messaggi ciò che digiti, anche una password.",
  "connections.mosh": "Apri con mosh",
  "tailscale.label": "Tailscale",
  "tailscale.hint":
    "Letto con il tuo tailscale quando premi, e non prima. Una macchina si apre via ssh, come ogni host.",
  "tailscale.ask": "Elenca le macchine",
  "tailscale.asking": "Chiedo a tailscale…",
  "tailscale.online": "Tailscale dice: online",
  "tailscale.offline": "Tailscale dice: offline",
  "tailscale.unsaid": "Tailscale non ha detto se è online",
  "tailscale.byAddress": "Apri per indirizzo",
  "tailscale.byAddress.why": "ssh a {ip}, per quando questo Mac non usa il DNS di Tailscale",
  "tailscale.none": "Tailscale non conosce altre macchine sul tuo tailnet.",
  "tailscale.unreadable": "Non elencate, perché non è stato possibile leggerne nome e indirizzo: {n}",
  "hostCopy.open": "Copia file",
  "hostCopy.open.why": "Prima mostra il comando. Premi Return su di esso tu.",
  "hostCopy.sheet": "Copia file: {host}",
  "hostCopy.from": "File da {host}",
  "hostCopy.folder": "Cartella da {host}",
  "hostCopy.to": "Verso {host}",
  "hostCopy.remote.from": "File su {host}, uno alla volta. Senza una / iniziale parte dalla tua home lì.",
  "hostCopy.remote.folder": "Cartella su {host}. Senza una / iniziale parte dalla tua home lì.",
  "hostCopy.leaveOut": "Escludi collegamenti e altre cose che non sono file o cartelle",
  "hostCopy.asks":
    "Mostra il comando chiede a {host} i nomi in quella cartella. Non viene ancora copiato nulla.",
  "hostCopy.asking": "Chiedo i nomi a {host}…",
  "hostCopy.names": "{n, plural, one {Un nome} other {# nomi}} da copiare",
  "hostCopy.leftOut": "{n, plural, one {Un nome} other {# nomi}} esclusi",
  "hostCopy.remote.to": "Dove va su {host}: una cartella, o un nuovo nome. Vuoto è la tua home lì.",
  "hostCopy.local.into": "Dove va la nuova cartella su questo Mac",
  "hostCopy.local.what": "File o cartella su questo Mac",
  "hostCopy.name":
    "Nome della nuova cartella in cui va. Vuoto le dà il nome di ciò che si copia e dell'host.",
  "hostCopy.pick.file": "Scegli un file",
  "hostCopy.pick.folder": "Scegli una cartella",
  "hostCopy.show": "Mostra il comando",
  "hostCopy.agree":
    "Apre un riquadro con questo comando in attesa. Non si copia nulla finché non premi Return lì.",
  "hostCopy.press": "Apri un riquadro con esso",
  "hostCopy.pane": "Copia · {host}",
  "hostCopy.shell":
    "La tua shell legge un apice, una barra inversa o && a modo suo, quindi Tervin non può scrivere questo comando per essa.",
  "keptShell.open": "Apri una shell che resta",
  "keptShell.open.why":
    "Tenuta dal tmux proprio dell'host. Leggi cosa fa lì prima che venga inviato qualcosa.",
  "keptShell.sheet": "Apri una shell che resta su {host}",
  "keptShell.folder": "Cartella su {host}",
  "keptShell.show": "Mostra cosa fa",
  "keptShell.reaches": "Raggiunge",
  "keptShell.key": "Chiave dell'host",
  "keptShell.options": "opzioni ssh",
  "keptShell.runs": "Gira lì",
  "keptShell.script": "Che legge",
  "keptShell.attach": "Poi, e a ogni Riconnetti",
  "keptShell.agree": "Premendo Apri accetti che questo venga messo su {host}.",
  "keptShell.press": "Apri su {host}",
  "keptShell.opening": "Apertura…",
  "keptShell.connected": "connesso",
  "keptShell.heard": "ultimo segnale {at}",
  "keptShell.unconfirmed": "Tervin non ha potuto confermare che sia stata creata",
  "keptShell.missing": "non più su {host} quando richiesto alle {at}; non è stata osservata alcuna uscita",
  "keptShell.end": "Termina la shell su {host}",
  "keptShell.end.sure": "Terminala con ciò che vi gira",
  "keptShell.keep": "Conservala",
  "keptShell.forget": "Dimentica",
  "keptShell.forget.why": "La toglie da questo elenco. Una shell ancora sull'host non viene terminata.",
  "palette.placeholder.hex": "#rrggbb",
  "palette.title.terminalPalette": "Palette del terminale",
  "palette.title.textAndCursor": "Testo e cursore",
  "palette.title.background": "Sfondo",
  "palette.background.label": "Dietro a tutto nel terminale",
  "palette.background.hint":
    "Vuoto rimette il terminale sullo sfondo, testo e cursore del tema della finestra. Il testo troppo simile allo sfondo per essere leggibile viene disegnato più chiaro o più scuro.",
  "palette.background.own":
    "Questi sono ciò con cui i programmi si disegnano, e su cui è disegnato il terminale dietro di essi. Nulla fuori dal terminale cambia.",
  "palette.background.theme":
    "Questi sono ciò con cui i programmi si disegnano. Lo sfondo dietro di essi è quello del tema della finestra.",
  "settings.field.action": "Azione",
  "settings.field.argument": "Argomento",
  "settings.field.cursorStyle": "Stile del cursore",
  "settings.field.dimInactivePanes": "Attenua i riquadri inattivi",
  "settings.field.fontWeight": "Peso del carattere del terminale",
  "settings.field.fontWeightBold": "Peso del grassetto del terminale",
  "settings.field.letterSpacing": "Spaziatura tra lettere del terminale",
  "settings.field.minimumContrast": "Contrasto minimo",
  "settings.field.interfaceZoom": "Dimensione dell'interfaccia",
  "settings.label.focusFollowsMouse": "Il riquadro sotto il puntatore prende la tastiera",
  "settings.focusFollowsMouse.hint":
    "Quando il puntatore vi entra, e non mentre qualcosa è aperto sopra i riquadri, un pulsante è premuto o stai digitando in una casella di testo.",
  "settings.label.tmuxKeys": "Tasti di tmux",
  "settings.tmuxKeys.switch": "Usa i tasti predefiniti di tmux dietro Ctrl-b",
  "settings.tmuxKeys.hint":
    "In un riquadro di terminale, Ctrl-b aspetta un secondo tasto, come fa tmux. Ctrl-b due volte ne invia uno al programma. Le tue associazioni vengono prima, e il numero di una scheda si conta da 1.",
  "settings.tmuxKeys.absent":
    "Tervin non ha azioni per questi tasti di tmux. Dopo Ctrl-b, tmux agirebbe su di essi e Tervin invia il tasto al programma: {keys}",
  "settings.label.pasteOnClick": "Incolla con un clic",
  "settings.pasteOnClick.off": "Il clic destro apre il menu del riquadro.",
  "settings.pasteOnClick.middle":
    "Il clic centrale incolla come Command-V, a meno che il programma nel riquadro non usi il mouse.",
  "settings.pasteOnClick.right":
    "Il clic destro incolla come Command-V, a meno che il programma nel riquadro non usi il mouse. Control-clic apre il menu del riquadro.",
  "settings.field.terminalPaddingX": "Spazio a lato del testo del terminale",
  "settings.field.terminalPaddingY": "Spazio sopra e sotto il testo del terminale",
  "settings.terminalPadding.hint":
    "Dal bordo del riquadro al testo, in ogni riquadro. A sinistra ce ne sono 3 px in più, dove si disegna la cornice di un comando, e in basso 2 px in più. Più spazio lascia meno colonne e righe.",
  "settings.label.fullScreenPadding": "Margine attorno ai programmi a schermo intero",
  "settings.label.compactCommands": "Compatta i comandi finiti",
  "settings.fontWeight.hint":
    "Il carattere disegna il peso più vicino che ha. Il JetBrains Mono incluso ha 400 e 500, e il suo grassetto è creato a partire da essi.",
  "settings.minimumContrast.hint":
    "Il testo del terminale più vicino al suo sfondo di questo valore viene disegnato più chiaro o più scuro. 1 lascia ogni colore come impostato dal programma; 4,5 è il valore abituale per il testo corrente.",
  "settings.label.terminalImage": "Immagine dietro il terminale",
  "settings.terminalImage.hint":
    "Un PNG o JPEG da questo Mac, fino a 20 MB. Tervin ne conserva una copia nella propria cartella e la disegna attenuata, dietro il terminale e da nessun'altra parte.",
  "settings.field.terminalImageStrength": "Intensità dell'immagine",
  "settings.terminalImage.limit":
    "{limit}% è il massimo che questa immagine consente con {palette} prima che il testo nei colori propri del terminale sia difficile da leggere. Un riquadro il cui profilo ha un'altra palette ha un limite proprio.",
  "settings.terminalImage.noRoom":
    "Non disegnata con {palette}: a qualsiasi intensità questa immagine rende uno dei suoi colori difficile da leggere. Un'altra palette o immagine potrebbe lasciare spazio.",
  "settings.terminalImage.failed": "Non disegnata, quindi il terminale ha il suo colore pieno. {why}",
  "settings.fullScreenPadding.hint":
    "Se attivo, un programma come vim o htop mantiene lo spazio impostato sopra. Se disattivo gli dà l'intero riquadro, qualunque sia l'impostazione. Il riquadro viene ridimensionato quando il programma si apre e si chiude.",
  "settings.interfaceZoom.hint":
    "L'intera finestra, terminale compreso. Command-più e Command-meno cambiano solo il carattere del terminale.",
  "settings.interfaceZoom.failed": "Non è stato possibile cambiare la dimensione dell'interfaccia: {reason}",
  "settings.field.keyVariable": "Nome della variabile della chiave (facoltativo)",
  "settings.field.name": "Nome",
  "settings.field.endpointUrl": "Indirizzo",
  "settings.field.acpCommand": "Comando",
  "settings.placeholder.workspacePalette": "Palette del workspace",
  "settings.nav.appearance": "Aspetto",
  "settings.nav.appearance.line":
    "La finestra, i colori e il carattere del terminale, e come si comporta un riquadro.",
  "settings.nav.approvals": "Approvazioni",
  "settings.nav.approvals.line":
    "Tervin trattiene l'agente e chiede prima a te quando chiede di eseguire una di queste. Ogni risposta è registrata nella Cronologia.",
  "settings.nav.providers": "Provider di modelli",
  "settings.nav.providers.line":
    "Quale provider serve ciascun agente, se la sua variabile della chiave è impostata, e cosa riporta un test che premi.",
  "providers.cli.manages": "{binary} gestisce il proprio accesso; Tervin non lo legge.",
  "providers.cli.unread":
    "Tervin non ha ancora letto il PATH della tua shell di login, quindi non ha cercato {binary}.",
  "providers.cli.absent": "{binary} non è né nel PATH di Tervin né in quello della tua shell di login.",
  "providers.cli.unproven": "Non è stato possibile controllare se {binary} è installato: {reason}.",
  "providers.variable.set": "{name} è impostata nell'ambiente di Tervin{namedBy}.",
  "providers.variable.notSet": "{name} non è impostata nell'ambiente di Tervin{namedBy}.",
  "providers.variable.namedBy": ", nominata dal profilo {profiles}",
  "providers.result.answered":
    "Raggiunto {host}, {models, plural, one {# modello} other {# modelli}} elencati, {time}.",
  "providers.result.answeredMore":
    "Raggiunto {host}, {models, plural, one {# modello} other {# modelli}} elencati in questa risposta, {time}; il provider dice che ce ne sono altri.",
  "providers.result.fromLoginShell": "La chiave è stata letta dalla tua shell di login.",
  "providers.result.refused": "Nulla risponde su {host}. Controllato {time}.",
  "providers.result.undecided":
    "Non è stato possibile stabilire cosa ci sia su {host}: {reason}. Controllato {time}.",
  "providers.result.signedIn": "{command} dichiara di aver effettuato l'accesso, {time}.",
  "providers.result.notSignedIn": "{command} dichiara di non aver effettuato l'accesso, {time}.",
  "providers.result.noKey": "Nessuna chiave impostata. Neanche {binary} trovato nel PATH.",
  "providers.result.unset":
    "{name} non è impostata nel tuo ambiente: non ce l'ha né Tervin né la tua shell di login. Non è stato inviato nulla.",
  "providers.result.unusable": "{name} {where} {reason}, quindi non è stato inviato nulla.",
  "providers.result.unusable.tervin": "nell'ambiente di Tervin",
  "providers.result.unusable.loginShell": "nella tua shell di login",
  "providers.result.couldNotCheckVariable":
    "Non è stato possibile controllare se {name} è impostata: {reason}.",
  "providers.result.couldNotCheckCli": "Non è stato possibile controllare con {command}: {reason}.",
  "providers.reading": "Lettura dei provider da Tervin.",
  "providers.error": "Non è stato possibile leggere i provider: {error}",
  "providers.runtimes": "Serve {ids}.",
  "providers.runtimes.none": "Nessun runtime registrato in questa build è servito da {name}.",
  "providers.ownConfiguration": "{names}: provider scelto nella loro configurazione; Tervin non lo legge.",
  "providers.local.notRun": "La rilevazione non è ancora stata eseguita in questa finestra.",
  "providers.local.checked": "Controllato {time}.",
  "providers.local.none": "Nessun endpoint di modello è registrato in questa build.",
  "providers.local.answeredNamed":
    "{product} a {address} ha risposto con {models, plural, one {# modello} other {# modelli}}.",
  "providers.local.answered":
    "{address} ha risposto con {models, plural, one {# modello} other {# modelli}}.",
  "providers.local.refused": "Non rispondono: {names}.",
  "providers.local.undecided": "Non è stato possibile stabilire cosa ci sia a {address}: {reason}.",
  "providers.local.unsetKey":
    "{variable} non è impostata nell'ambiente in cui Tervin è stato avviato, quindi le richieste a {address} non portano alcuna chiave.",
  "providers.button.request": "Testa: GET {host}{path} con {variable}",
  "providers.button.requestLoginShell":
    "Testa: GET {host}{path} con {variable}, letta dalla tua shell di login se l'ambiente di Tervin non l'ha",
  "providers.button.cli": "Testa: {command}",
  "providers.button.pending": "Attesa della risposta al test di {name}.",
  "providers.refused": "Il test non è stato eseguito: {error}",
  "settings.nav.isolation": "Isolamento predefinito",
  "settings.nav.isolation.line":
    "Cosa ha risposto docker, il livello e l'immagine da cui parte un avvio qui, e un controllo che avvia container solo se premuto.",
  "settings.nav.integrations": "Integrazioni",
  "settings.nav.integrations.line":
    "Scegli le variabili d'ambiente e testa le connessioni a GitHub, Slack e sette tracker.",
  "integrations.reading": "Lettura delle integrazioni…",
  "integrations.notTested": "Non testata",
  "integrations.connected": "Connessa",
  "integrations.noAnswer": "Nessuna risposta",
  "integrations.failed": "Fallita",
  "integrations.unsetSlack": "{variable}. Nessun webhook impostato.",
  "integrations.untested": "{variable}, non testata",
  "integrations.sends": "Invia: {fields}",
  "integrations.variable": "Nome della variabile d'ambiente per {name}",
  "integrations.save": "Salva",
  "integrations.saving": "Salvataggio…",
  "integrations.test": "Testa connessione: invia a {hosts}",
  "integrations.saveFirst": "Salva {variable} per testarla.",
  "integrations.testing": "Test in corso…",
  "integrations.board": "Sincronizzazione board",
  "integrations.board.none": "{trackers}. Nessuno connesso.",
  "integrations.board.answered": "{name} ha risposto {time}",
  "integrations.board.rest": "Non connessi: {trackers}",
  "integrations.board.scope":
    "Un test chiede il tuo account e ne conserva il nome e l'ora. Nessuna issue viene letta o scritta.",
  "integrations.host": "Host di {name}",
  "integrations.hostFirst": "Salva l'host di {name} per testarlo.",
  "integrations.mcp": "Connettori MCP",
  "integrations.mcp.count": "{n} registrati",
  "integrations.mcp.none": "Nessun server MCP è nominato in alcun file di configurazione letto da Tervin.",
  "integrations.mcp.session": "{name}: {status} in {thread}",
  "settings.nav.notifications": "Notifiche",
  "settings.nav.notifications.line":
    "Quando un agente è in attesa di te, e cosa macOS permette a Tervin di pubblicare.",
  "notices.how": "Come arriva un avviso di macOS",
  "notices.length": "Un comando lungo dura almeno",
  "notices.length.line": "Quelli più brevi finiscono senza avviso, su macOS e su Slack.",
  "notices.seconds": "{n, plural, one {# secondo} other {# secondi}}",
  "notices.minutes": "{n, plural, one {# minuto} other {# minuti}}",
  "notices.sound.approval": "Suono quando un agente richiede approvazione",
  "notices.sound.password": "Suono quando un comando chiede una password",
  "notices.sound.threadEnd": "Suono quando un Thread termina",
  "notices.sound.longCommand": "Suono quando un comando lungo termina",
  "notices.sound.program": "Suono quando un programma ti notifica",
  "notices.dock": "Fai rimbalzare l'icona nel Dock",
  "notices.dock.line": "Una volta per ogni avviso, mentre Tervin è in background.",
  "notices.quiet": "Ore di silenzio",
  "notices.quiet.line":
    "Gli avvisi di macOS aspettano e arrivano insieme alla fine, senza suono. Ciò che è in attesa di te è comunque mostrato in Tervin. Slack non viene trattenuto.",
  "notices.quiet.from": "Le ore di silenzio iniziano",
  "notices.quiet.until": "fino a",
  "notices.quiet.to": "Le ore di silenzio terminano",
  "notices.past": "Avvisi passati",
  "notices.past.line":
    "Gli ultimi venti di ogni tipo da quando Tervin si è aperto. L'elenco è solo in memoria, quindi a ogni avvio parte vuoto.",
  "notices.past.none": "Nessun avviso da quando Tervin si è aperto.",
  "notices.past.muted": "silenziato",
  "notices.past.gone": "Ciò di cui parlava quell'avviso non è più aperto.",
  "notices.past.nowhere": "Quell'avviso non riguardava un riquadro né un Thread.",
  "notices.past.back": "Torna agli avvisi passati",
  "notices.kind.approval": "Approvazione",
  "notices.kind.password": "Password",
  "notices.kind.threadEnd": "Thread",
  "notices.kind.longCommand": "Comando",
  "notices.kind.program": "Programma",
  "notices.which": "Suono degli avvisi",
  "notices.which.line":
    "Per i tipi attivati sopra. Tervin riproduce da sé tutti tranne il predefinito di macOS, e un Full immersion non li silenzia. Le ore di silenzio, un silenziamento e l'interruttore del suono in Impostazioni di Sistema li silenziano tutti.",
  "notices.which.default": "Predefinito di macOS",
  "notices.which.own": "Un tuo file",
  "notices.which.choose": "Scegli un file",
  "notices.which.play": "Riproduci",
  "notices.volume": "Volume degli avvisi",
  "notices.volume.line":
    "Rispetto al volume proprio di questo Mac. macOS non dà a Tervin alcun volume per il suo suono predefinito.",
  "notices.mutes": "Progetti silenziati",
  "notices.mutes.line":
    "Nessun banner di macOS, suono o rimbalzo dalla cartella di un progetto o dai suoi worktree Git. Ciò che è in attesa di te è comunque mostrato in Tervin, e Slack segue i propri interruttori. Conservato su questo Mac, mai nel progetto.",
  "notices.mutes.none": "Nessun progetto è silenziato.",
  "notices.mutes.add": "Silenzia {project}",
  "notices.mutes.remove": "Riattiva",
  "notices.mutes.removeNamed": "Riattiva {project}",
  "notifications.slack": "Slack",
  "notifications.approval": "Approvazione richiesta",
  "notifications.runFailed": "Run fallito",
  "notifications.gateRefused": "Un gate ha rifiutato un comando",
  "notifications.threadEnd": "Thread terminato",
  "notifications.longCommand": "Comando lungo finito",
  "notifications.program": "Un programma chiede di notificarti",
  "notifications.program.local": "Il testo di un programma resta su questo Mac.",
  "notifications.noWebhook": "nessun webhook impostato",
  "notifications.includeCommand": "Includi il testo del comando nei post su Slack",
  "notifications.includeCommand.line": "Gli argomenti di un comando possono contenere segreti.",
  "notifications.sends": "Invia a hooks.slack.com: {fields}",
  "notifications.log": "Registro delle consegne",
  "notifications.log.empty": "Non è ancora stato inviato nulla a Slack.",
  "settings.nav.readouts": "Indicatori",
  "settings.nav.readouts.line":
    "Nascosti finché non li attivi. Ognuno è disponibile anche dalla palette dei comandi. Problemi e decisioni in sospeso sono sempre mostrati.",
  "settings.nav.agentTools": "Strumenti agente",
  "settings.nav.agentTools.line":
    "Gli agenti che Tervin ha trovato su questa macchina, e i profili che li avviano.",
  "settings.nav.advanced": "Avanzate",
  "settings.nav.advanced.line":
    "La tastiera, l'hook della shell, i role, gli host, il Ledger, macOS, e cos'è questa build. Aspetto, tasti e il suono degli avvisi sono conservati anche in settings.toml nella directory di configurazione di Tervin.",
  "settings.other": "Impostazioni da un altro terminale",
  "settings.other.line":
    "Come sono impostati iTerm2, Terminale o Alacritty, mostrato prima che tu ne prenda qualcosa.",
  "settings.other.hint":
    "Un file viene letto quando premi un pulsante qui, e mai scritto. Si prendono solo le righe che spunti.",
  "settings.other.read": "Leggi",
  "settings.other.readNamed": "Leggi le impostazioni di {app}",
  "settings.other.choose": "Scegli un file…",
  "settings.other.chooseNamed": "Scegli un file di impostazioni di {app}",
  "settings.other.none":
    "Non sono state trovate impostazioni di {app} nel solito posto. Puoi scegliere un file.",
  "settings.other.partly": "{path}: {problem}",
  "settings.other.settings": "Impostazioni da {app}",
  "settings.other.keys": "Tasti da {app}",
  "settings.other.profiles": "Profili da {app}, ciascuno aggiunto come profilo di terminale",
  "settings.other.offer": "{to}, da {from}",
  "settings.other.same": "Uguale ad ora.",
  "settings.other.twice": "Una riga precedente lo imposta.",
  "settings.other.unnamed": "Senza nome",
  "settings.other.colours": "Colori",
  "settings.other.itsColours": "i suoi colori",
  "settings.other.colours.note": "Presi da {app}.",
  "settings.other.colours.some": "Il file ha {n} dei 16 colori. Gli altri sono quelli di Tervin.",
  "settings.other.colours.space": "Alcuni sono in un altro spazio colore e vengono letti come sRGB.",
  "settings.other.colours.background": "Lo sfondo resta quello di Tervin.",
  "settings.other.profile": "Profilo di terminale",
  "settings.other.profile.there": "C'è già un profilo di terminale simile.",
  "settings.other.profile.size":
    "La sua dimensione del carattere è {size}, e un profilo di terminale ne accetta una intera da 9 a 24.",
  "settings.other.command": "Comando",
  "settings.other.command.note":
    "Viene eseguito ogni volta che si apre un riquadro da questo profilo. Si prende solo insieme al profilo.",
  "settings.other.command.there": "Il profilo c'è già.",
  "settings.other.key.unread": "Tervin non sa leggere quel tasto.",
  "settings.other.key.second":
    "Un altro tasto per la stessa azione viene prima, e Tervin ne ha uno per ciascuna.",
  "settings.other.key.chosen": "Hai scelto il tasto per quell'azione in Tervin.",
  "settings.other.key.yours": "Hai dato quel tasto a {name} in Tervin.",
  "settings.other.key.twice": "Una riga precedente ha quel tasto.",
  "settings.other.command.covered":
    "Una parte è coperta dall'impostazione Chiavi e password sullo schermo, quindi non si può prendere senza leggerla.",
  "settings.other.key.took": "Al posto del tasto di Tervin per {names}.",
  "settings.other.key.layer": "Prende il tasto a {names}.",
  "settings.other.key.tmux": "tasti di tmux, che si fermano con esso",
  "settings.other.left": "Non preso: {n}",
  "settings.other.leftList": "Cosa Tervin non prende da {app}",
  "settings.other.take": "Prendi ciò che è spuntato",
  "settings.other.nothing": "Nulla è spuntato.",
  "settings.other.done": "Presi: {n}. Palette e profili di terminale sono aggiunti accanto ai tuoi.",
  "settings.other.profiles.unread":
    "Non è stato possibile leggere i tuoi profili di terminale, quindi non ne è stato aggiunto alcuno.",
  "settings.other.profiles.refused": "I profili di terminale non sono stati salvati.",
  "settings.sets": "Insiemi di impostazioni",
  "settings.sets.line":
    "Copie con nome del tuo aspetto, delle impostazioni del terminale e dei tasti, tra cui passare.",
  "settings.sets.hint":
    "Ognuno è anche nella palette dei comandi. Non in un insieme: quanto spiega Tervin, l'interruttore Ghostty, se i terminali restano in esecuzione e gli agenti vengono messi in pausa, i tasti che hai creato tu, e tutto ciò che sorveglia cosa può fare un programma o un agente.",
  "settings.sets.name": "Nome",
  "settings.sets.save": "Salva le impostazioni come sono ora",
  "settings.sets.needsName": "Dai prima un nome all'insieme.",
  "settings.sets.nameTaken": "C'è già un insieme chiamato {name}.",
  "settings.sets.full": "Tervin conserva al massimo {n} insiemi. Eliminane prima uno.",
  "settings.sets.gone": "Non c'è più un insieme chiamato {name}.",
  "settings.sets.saved": "Salvato come {name}.",
  "settings.sets.none": "Ancora nessun insieme.",
  "settings.sets.unread": "Non è stato possibile leggere gli insiemi.",
  "settings.sets.list": "I tuoi insiemi di impostazioni",
  "settings.sets.inUse": "In uso",
  "settings.sets.use": "Passa",
  "settings.sets.useNamed": "Passa a {name}",
  "settings.sets.rename": "Rinomina",
  "settings.sets.renameNamed": "Rinomina {name}",
  "settings.sets.renamed": "{name} ora è {next}.",
  "settings.sets.delete": "Elimina",
  "settings.sets.deleteNamed": "Elimina {name}",
  "settings.sets.deleted": "Eliminato {name}.",
  "settings.sets.same": "Nulla è diverso da {name}.",
  "settings.sets.used": "Passato a {name}. Impostazioni cambiate: {n}.",
  "settings.sets.history": "La cronologia delle modifiche può ripristinare impostazioni e tasti.",
  "settings.sets.palette": "La sua palette del terminale non c'è più, quindi resta la tua.",
  "settings.sets.key":
    "Il tasto per {name} è stato lasciato com'era, perché qualcos'altro ha ora quel tasto.",
  "settings.changes.press": "Ripristina tutte le {n} modificate con questa pressione",
  "settings.changes.press.done": "Ripristinato ciò che era stato cambiato insieme: {n}.",
  "palette.settingsSet": "Usa le impostazioni {name}",
  "settings.ghostty": "Configurazione di Ghostty",
  "settings.ghostty.switch": "Usa la mia configurazione di Ghostty",
  "settings.ghostty.hint":
    "Carattere, i sedici colori del tema, cursore, scrollback in righe, copia, attenuazione e tasti, letti dai file propri di Ghostty, che Tervin non scrive mai. Ciò che imposti in Tervin vince.",
  "settings.ghostty.none": "Non è stata trovata alcuna configurazione di Ghostty.",
  "settings.ghostty.again": "Rileggi",
  "settings.ghostty.values": "Impostazioni nella tua configurazione di Ghostty",
  "settings.ghostty.keys": "Tasti dalla tua configurazione di Ghostty",
  "settings.ghostty.from": "Dalla tua configurazione di Ghostty: {line} ({at})",
  "settings.ghostty.inUse": "Da Ghostty",
  "settings.ghostty.otherMode": "Non in uso: è per l'altro tra chiaro e scuro",
  "settings.ghostty.tervins": "Impostato in Tervin, che vince",
  "settings.ghostty.take": "Usa quello di Ghostty",
  "settings.ghostty.takeNamed": "Usa il valore di Ghostty per {name}",
  "settings.ghostty.took": "Al posto del tasto di Tervin per {names}",
  "settings.ghostty.unused": "Righe che Tervin non usa: {n}",
  "settings.ghostty.unusedList": "Righe della tua configurazione di Ghostty che Tervin non usa",
  "settings.ghostty.keyTaken":
    "La tua configurazione di Ghostty usa questo tasto per {name}. Registrane uno qui per riaverlo.",
  "settings.theme": "Tema",
  "settings.theme.line": "Si applica alla finestra attorno al terminale.",
  "settings.theme.system": "Sistema",
  "settings.theme.dark": "Scuro",
  "settings.theme.light": "Chiaro",
  "settings.theme.unreadable":
    "Questa macchina non ha risposto quando Tervin ha chiesto il suo aspetto, quindi Sistema è scuro.",
  "settings.terminalColours": "Colori del terminale",
  "settings.terminalColours.line": "Il terminale mantiene la propria palette.",
  "settings.terminalColours.follow": "Segui il tema",
  "settings.terminalColours.dark": "Sempre scuro",
  "settings.on": "Attivo",
  "settings.off": "Disattivo",
  "settings.rules.title": "Le tue regole",
  "settings.rules.readOnly":
    "Le regole che aggiungi qui negano un comando ogni volta che viene sottoposto a Tervin Rules: da un agente che Tervin controlla, da un passo di workflow, da un trigger o da tervin ctl. Le regole integrate arrivano con Tervin e non si possono rimuovere; una che chiede si può disattivare.",
  "settings.rules.none": "Nessuna regola configurata.",
  "settings.rules.readAsGit": "e ogni grafia che Tervin legge come lo stesso comando git",
  "settings.rules.whose.builtIn": "Integrata",
  "settings.rules.whose.yours": "Tua",
  "settings.rules.whose.project": "Progetto {name}",
  "settings.rules.try.title": "Prova un comando",
  "settings.rules.try.line":
    "Cosa risponderebbero Tervin Rules se lo eseguissi qui. Nulla viene eseguito, trattenuto o registrato. Un agente chiede lo stesso con tervin ctl try-command.",
  "settings.rules.try.field": "Comando da provare",
  "settings.rules.try.go": "Prova",
  "settings.rules.try.allow": "Verrebbe eseguito",
  "settings.rules.try.ask": "Ti verrebbe chiesto",
  "settings.rules.try.deny": "Verrebbe rifiutato",
  "settings.rules.try.rule": "Deciso dalla regola “{name}”.",
  "settings.rules.try.check": "Chiesto dal controllo {check} di Tervin.",
  "settings.rules.try.risk": "Tervin legge questa riga come rischio {level}.",
  "settings.rules.try.expansion": "Le regole la leggono come: {line}",
  "settings.rules.project.title": ".tervin/policy.yaml",
  "settings.rules.project.absent":
    "Non presente in questo progetto. Tervin non lo scrive mai. Un file con commit qui può aggiungere regole che negano o chiedono; una regola che consente richiede la tua approvazione del file.",
  "settings.rules.project.unusable": "Nessuna sua regola è in vigore: {reason}",
  "settings.rules.project.inForce":
    "Le sue regole che negano o chiedono sono in vigore dentro questo progetto. Una regola che consente è in vigore solo finché hai approvato questi byte esatti; qualsiasi modifica al file annulla l'approvazione.",
  "settings.rules.project.needsApproval":
    "Contiene {count, plural, one {# regola} other {# regole}} che consentono senza chiedere. Non sono in vigore. Leggi il file qui sotto; approvarlo approva solo questi byte.",
  "settings.rules.project.approved":
    "Hai approvato questi byte, quindi le sue regole che consentono sono in vigore qui.",
  "settings.rules.project.approve": "Approva questo file",
  "settings.rules.project.withdraw": "Ritira approvazione",
  "settings.rules.remove": "Rimuovi",
  "settings.rules.add": "Aggiungi regola di divieto",
  "settings.rules.form.name": "Nome della regola",
  "settings.rules.form.match": "Corrispondenza",
  "settings.rules.form.pattern": "Modello",
  "settings.rules.form.reason": "Motivo comunicato all'agente",
  "settings.rules.form.reasonDefault": "Corrisponde alla regola “name”.",
  "settings.rules.form.effect":
    "Nega sempre. Le regole aggiunte qui rifiutano soltanto; chiedere e consentire non si aggiungono dalla finestra in questa build.",
  "settings.rules.kind.prefix": "Inizia con",
  "settings.rules.kind.exact": "Esatta",
  "settings.rules.kind.program": "Programma",
  "settings.rules.kind.regex": "Regex",
  "settings.rules.contract":
    "Una modifica qui decide cosa viene chiesto dopo che è stata fatta; una richiesta già in attesa di te resta a te, salvo che approvarne una ora coperta da una regola di divieto la nega. Un altro Tervin già aperto legge la modifica al prossimo avvio.",
  "settings.rules.category.deleting": "Eliminare file",
  "settings.rules.category.deleting.line": "rm con -r o -f, find -delete e git clean, nel progetto o fuori.",
  "settings.rules.category.git": "Force push o hard reset",
  "settings.rules.category.git.line":
    "Ogni git push, perché il comando non sempre dice cosa sovrascrive, e git reset --hard.",
  "settings.rules.category.installing": "Installare pacchetti",
  "settings.rules.category.installing.line": "npm install, pip install, brew install e comandi simili.",
  "settings.rules.category.publishing": "Pubblicare pacchetti",
  "settings.rules.category.publishing.line": "npm publish, cargo publish, docker push e comandi simili.",
  "settings.rules.category.sudo": "Comandi che usano sudo",
  "settings.rules.category.sudo.line": "sudo e doas, quando il comando che eseguono è sulla riga.",
  "settings.rules.category.ssh": "Modificare chiavi SSH",
  "settings.rules.category.ssh.line": "ssh-keygen e ssh-add.",
  "settings.rules.category.network": "Richieste di rete",
  "settings.rules.category.network.line": "curl, wget, ssh, scp e comandi simili, verso qualsiasi host.",
  "settings.rules.category.some": "Alcune di queste sono disattivate qui sotto.",
  "settings.rules.switch": "Chiedi per {name}",
  "settings.rules.off.title": "Smettere di chiedere per questo?",
  "settings.rules.off.warning":
    "Tervin lascerà eseguire questi senza chiedertelo: {names}. Vale anche per un agente, un passo di workflow, un trigger e tervin ctl. Ciò che modificano potrebbe non potersi annullare.",
  "settings.rules.off.rest":
    "Le regole che negano rifiutano ancora, e Tervin chiede ancora per tutto ciò che ritiene rischioso sulla stessa riga. Puoi riattivarlo qui.",
  "settings.rules.off.keep": "Continua a chiedere",
  "settings.rules.off.confirm": "Smetti di chiedere",
  "settings.rules.unread":
    "Tervin non ha potuto leggere le sue regole, quindi nessuna è elencata. Il motore applica comunque la propria copia. {reason}",
  "settings.rules.effect.allow": "Consenti",
  "settings.rules.effect.ask": "Chiedi ogni volta",
  "settings.rules.effect.classified": "Chiedi a meno che tu l'abbia approvato",
  "settings.rules.effect.deny": "Nega sempre",
  "settings.rules.disabled": "Disattivata",
  "settings.observed.title": "Agenti avviati fuori da Tervin",
  "settings.observed.line":
    "Solo osservati. Tervin registra i loro comandi ma non può metterli in pausa né fermarli, quindi queste regole non si applicano.",
  "settings.readout.tokens": "Uso di token",
  "settings.readout.tokens.line": "Mostrato nell'intestazione del riquadro dell'agente a cui appartiene.",
  "settings.readout.cost": "Costo",
  "settings.readout.cost.line":
    "Mostra nell'indicatore del terminale il denaro dichiarato da un runtime. Utilizzo mostra anche stime datate per i report di token idonei.",
  "settings.readout.load": "Carico della macchina",
  "settings.readout.versions": "Versioni degli strumenti",
  "settings.readout.python": "Ambiente Python",
  "settings.readout.python.line":
    "Accanto al branch di ogni riquadro: l'ambiente virtuale o conda che la sua shell ha attivo.",
  "settings.readout.node": "Versione di Node",
  "settings.readout.node.line":
    "Accanto al branch di ogni riquadro: la versione nella cartella del node che la sua shell avvierebbe. Tervin non esegue alcun programma per questo, quindi un node la cui cartella non nomina una versione non mostra nulla.",
  "settings.readout.kube": "Contesto Kubernetes",
  "settings.readout.kube.line":
    "Accanto al branch di ogni riquadro: il contesto corrente nel file che la sua shell dà a kubectl. Tervin apre quel file solo per questo nome.",
  "settings.tools.unread":
    "Tervin non ha potuto controllare quali strumenti agente sono installati. {reason}",
  "settings.tools.checking": "Controllo di quali strumenti agente sono installati.",
  "settings.tools.none": "Tervin non conosce strumenti agente da cercare.",
  "settings.hostPlugins.reading": "Chiedo a claude, codex e muse quali plugin hanno.",
  "settings.hostPlugins.unknotPane": "Un host avviato in un riquadro non porta alcun TERVIN_AGENT.",
  "settings.hostPlugins.unread": "Tervin non ha potuto chiedere agli host quali plugin hanno. {reason}",
  "settings.hostPlugins.readAt": "Plugin, come li ha elencati ciascun host alle {time}.",
  "settings.hostPlugins.notInstalled": "{binary} non è stato trovato nel PATH di login.",
  "settings.hostPlugins.unproven": "Non è stato possibile capire se {binary} è installato: {reason}",
  "settings.hostPlugins.failed": "`{command}` è fallito: {reason}",
  "settings.hostPlugins.timedOut": "`{command}` non ha risposto in 10 s.",
  "settings.hostPlugins.noPlugins": "{binary} non dichiara alcun plugin.",
  "settings.hostPlugins.cell": "{host} {version}",
  "settings.hostPlugins.cellDisabled": "{host} {version}, disabilitato",
  "settings.hostPlugins.from": " da {marketplace}",
  "settings.hostPlugins.skills": "skill di {host}: {names}",
  "settings.hostPlugins.family": ", letto come {family}",
  "settings.hostPlugins.codexRemote":
    "A Codex si chiede senza il suo catalogo remoto, che può richiedere minuti: un plugin che tiene presso OpenAI non è elencato.",
  "settings.hostPlugins.museSkills": "Skill di Muse in questo progetto: {names}",
  "settings.hostPlugins.museSkillsNone": "Muse non elenca alcuna skill in questo progetto.",
  "settings.hostPlugins.museSaid": "Muse dice: {said}",
  "settings.hostPlugins.held": "Muse lo trattiene finché non lo approvi.",
  "settings.hostPlugins.activate": "Attiva su Muse",
  "settings.hostPlugins.museMarketplaces":
    "Muse non ha detto quali marketplace ha, quindi non viene offerta alcuna installazione su di esso.",
  "settings.hostPlugins.museTrust":
    "Muse trattiene gli hook e i server MCP del plugin finché non li approvi; Tervin prima li elenca qui.",
  "settings.hostPlugins.museActivate":
    "Ogni riga approve permette a Muse di eseguire una delle cose elencate sopra. La riga precedente ferma l'esecuzione se è cambiata da allora.",
  "settings.hostPlugins.disabled": "Disabilitato",
  "settings.hostPlugins.install": "Installa su {host}",
  "settings.hostPlugins.consent":
    "Esegui digita queste righe nel riquadro con il focus una alla volta, e ognuna viene prima sottoposta a Tervin Rules. Nulla viene inviato finché non premi Esegui.",
  "settings.hostPlugins.codexTrust":
    "Codex ritiene non affidabili gli hook del plugin finché non li approvi in codex; Tervin non salta mai questo passaggio.",
  "settings.hostPlugins.run": "Esegui",
  "settings.hostPlugins.cancel": "Annulla",
  "settings.hostPlugins.noPane": "Non c'è un riquadro in cui eseguirlo.",
  "settings.diagnostics": "Diagnostica",
  "settings.diagnostics.line": "Log, il demone, l'indice dei percorsi e le versioni degli strumenti.",
  "settings.diagnostics.open": "Apri diagnostica",
  "settings.skills": "Skill del progetto",
  "settings.skills.none":
    "Tervin scrive .tervin/skills/ solo quando promuovi a skill una nota approvata in Diagnostica, e in questo progetto non ce n'è.",
  "settings.skills.some":
    "{n, plural, one {# skill} other {# skill}} in .tervin/skills/: {names}. Tervin ne aggiunge una solo quando promuovi una nota approvata.",
  "settings.skills.reading": "Lettura di .tervin/skills/…",
  "settings.skills.open": "Apri Diagnostica",
  "settings.warden": "Warden",
  "settings.warden.reading": "Cerco la CLI di Warden…",
  "settings.warden.line": "CLI {cli} · archivio {store}",
  "settings.warden.notFound": "Non trovata",
  "settings.warden.check": "Controlla versione",
  "settings.decisions": "Cronologia delle decisioni",
  "settings.decisions.line":
    "Ogni Consenti una volta, Nega e comando osservato, con il controllo del sigillo e l'esportazione.",
  "settings.decisions.open": "Apri nella Cronologia",
  "settings.field.scope": "Ambito",
  "settings.field.scrollbackLinesPerPane": "Righe di scrollback per riquadro",
  "settings.field.settings": "Impostazioni",
  "template.newBranch": "Il nome del nuovo branch. Non deve esistere ancora.",
  "template.base": "Il branch da cui partire. Vuoto significa il commit attualmente in checkout.",
  "template.pickFolder": "Scegli una cartella…",
  "template.worktree.makes": "Apri crea un worktree Git in",
  "template.worktree.on": "sul nuovo branch",
  "template.worktree.from": "a partire da",
  "template.worktree.head": "il commit attualmente in checkout",
  "template.worktree.stays": "Tervin non lo rimuove mai.",
  "template.worktree.leftUnopened":
    "Il worktree in {path} è stato creato ed è ancora lì. Non vi è stato aperto nulla e non è stato eseguito alcun comando, perché la sua revisione è stata chiusa o il progetto è cambiato prima.",
  "template.worktree.elsewhere":
    "Non è stato eseguito alcun comando. Nel nuovo worktree, {path} porta a una cartella diversa da quella che hai visto. Ogni comando è offerto nel suo terminale.",
  "template.offered": "Non eseguito. È offerto nel suo terminale, e premi tu Return.",
  "template.noShell": "La sua shell non si è avviata.",
  "template.worktree.dirs":
    "Un riquadro la cui cartella non è in quel commit si apre nella radice del worktree.",
  "template.asksFirst":
    "Questo layout chiede prima di aprirsi. Con dentro le tue risposte, tutto ciò che aprirebbe ed eseguirebbe è mostrato prima qui.",
  "template.startsNothing": "Non viene avviato alcun comando.",
  "template.starts":
    "Ogni comando qui sopra, salvo dove è detto diversamente, viene eseguito nel proprio terminale, dopo che Tervin Rules l'ha letto. Una scheda che si apre dietro un'altra avvia i suoi comandi quando ci vai la prima volta.",
  "template.open": "Apri",
  "template.openAndStart": "Apri ed esegui {n, plural, one {# comando} other {# comandi}}",
  "template.review": "Rivedi",
  "template.back": "Indietro",
  "template.cancel": "Annulla",
  "template.window": "Finestra {n}",
  "template.windows": "{n} finestre",
  "template.asks": "chiede {names}",
  "template.in": "in",
  "template.runs": "Apre",
  "template.notStarted": "{command} non è stato eseguito in {title}. {reason}",
  "template.chosenGone":
    "Il layout che Nuova scheda apre non c'è più, quindi questo è un terminale. Impostazioni, Aspetto dice cosa apre Nuova scheda.",
  "template.opensIn": "Si apre in",
  "template.opensIn.saved": "Le stesse cartelle",
  "template.opensIn.folder": "Una cartella a tua scelta",
  "template.opensIn.worktree": "Un nuovo worktree Git",
  "template.kind.text": "Chiedi un testo",
  "template.kind.folder": "Chiedi una cartella",
  "template.kind.branch": "Chiedi un branch",
  "template.kind.host": "Chiedi un host",
  "template.kind.none": "Non è una domanda",
  "template.everyWindow": "Ogni finestra, non solo questa",
  "template.editorHint":
    "Scrivi {example} in un comando perché ti venga chiesto. Un layout che chiede ti mostra ogni comando con le tue risposte, ed esegue quando premi Apri.",
  "commandFile.title": "Eseguire questo file?",
  "commandFile.where": "File",
  "commandFile.target": "Porta a",
  "commandFile.internet": "macOS ha contrassegnato questo file come proveniente da internet.",
  "commandFile.internetFrom":
    "macOS ha contrassegnato questo file come proveniente da internet, portato da {app}.",
  "commandFile.hiddenText":
    "Il testo contiene caratteri che non disegnano nulla o cambiano l'ordine di lettura ({marks}). Ognuno è nominato dove si trova.",
  "commandFile.hiddenName":
    "Il percorso del file contiene caratteri che non disegnano nulla o cambiano l'ordine di lettura ({marks}), quindi non viene eseguito da qui.",
  "commandFile.what": "Esegui apre una nuova scheda in {cwd} e invia",
  "commandFile.run": "Esegui",
  "commandFile.cancel": "Annulla",
  "commandFile.close": "Chiudi",
  "commandFile.notRun": "{path} non è stato eseguito. {reason}",
  "commandFile.tabEnded": "La shell della nuova scheda è terminata prima.",
  "commandFile.remote":
    "Il tuo profilo di terminale predefinito apre una shell su un'altra macchina, e il file è su questa.",
  "commandFile.denied": "Una richiesta su ciò che contiene non è stata approvata.",
  "commandFile.typed": "La sua nuova scheda non aveva più un prompt vuoto.",
  "commandFile.noPrompt":
    "La shell della nuova scheda non ha mostrato un prompt vuoto entro 20 secondi. Forse sta chiedendo qualcosa, o contiene una riga che hai iniziato.",
  "settings.app.editor": "Apri i file in",
  "settings.app.editor.line":
    "Dove un clic sul percorso di un file in un riquadro lo apre, alla riga nominata dall'output, e alla colonna dove l'editor la accetta.",
  "settings.app.editor.panel": "Pannello file di Tervin",
  "settings.app.editor.own": "Un mio comando",
  "settings.app.editor.missing":
    "Non è stato trovato alcun programma che apra file per: {names}. Un'app può essere installata senza il suo strumento da riga di comando.",
  "settings.app.editor.unproven": "Impossibile controllare: {names}. {reason}",
  "settings.app.editor.gone":
    "{name} è scelto e non è stato trovato alcun programma che apra file per esso, quindi i file si aprono nel pannello file di Tervin.",
  "settings.app.editor.command": "Il tuo comando",
  "settings.app.editor.command.line":
    "Un programma e i suoi argomenti, avviato direttamente e mai tramite una shell. Scrivi {file}, {line} e {column} dove vanno; senza {file}, il file è l'ultimo argomento.",
  "settings.app.editor.save": "Usa questo comando",
  "settings.app.web": "Apri gli indirizzi web in",
  "settings.app.web.line":
    "Scegli un'app per un sito: github.com, *.example.com per ogni sito sotto di esso, o github.com/acme per una parte. Vince la regola più precisa. Senza regola, lo apre il tuo browser predefinito.",
  "settings.app.web.site": "Sito",
  "settings.app.web.add": "Scegli un'app…",
  "settings.app.web.opens": "Si apre in {name}.",
  "settings.app.web.gone":
    "{name} non è più in {app}. Un clic su un indirizzo lo dice e offre il tuo browser predefinito.",
  "settings.app.web.remove": "Rimuovi",
  "settings.app.web.removeWhat": "Rimuovi la regola per {site}",
  "link.layout.unreadable":
    "Un link nominava un layout salvato che non si è potuto leggere. Non è stato aperto nulla.",
  "link.busy":
    "Un link non è stato aperto, perché era aperto qualcos'altro. Chiudilo e usa di nuovo il link.",
  "settings.app.login": "Avvia al login",
  "settings.app.login.line": "macOS apre Tervin quando accedi. Disattivato finché non lo attivi.",
  "settings.app.dock.stored": "La scelta di nascondere è salvata, e il prossimo avvio riprova.",
  "settings.app.dock.keep": "Mantieni l'icona",
  "settings.app.icon": "Icona dell'app",
  "settings.app.icon.line":
    "L'icona nel Dock mentre Tervin è in esecuzione. Il Finder, e il Dock quando Tervin è chiuso, mantengono l'icona standard, perché fa parte dell'app firmata.",
  "settings.app.icon.standard": "Standard",
  "settings.app.icon.light": "Chiara",
  "settings.app.icon.grey": "Grigia",
  "settings.app.icon.mono": "Bianco e nero",
  "settings.app.dock": "Nascondi l'icona nel Dock",
  "settings.app.dock.line":
    "Tervin lascia il Dock e il selettore di app, e i suoi menu lasciano la barra dei menu. La sua voce nella barra dei menu riporta la finestra, e lo fa anche riaprire Tervin dal Finder o da Spotlight.",
  "pane.link.openInEditor": "Apri nel mio editor",
  "settings.search": "Cerca nelle impostazioni",
  "settings.search.results": "Impostazioni trovate",
  "settings.search.none":
    "Nessuna impostazione corrisponde. Sono stati cercati i nomi e le spiegazioni di questa pagina.",
  "settings.search.one": "1 impostazione. Return la apre.",
  "settings.search.count": "{count} impostazioni. Return apre la prima.",
  "settings.field.terminalFont": "Carattere del terminale",
  "settings.field.terminalFontSize": "Dimensione del carattere del terminale",
  "settings.field.terminalLineHeight": "Altezza della riga del terminale",
  "settings.label.accessibility": "Accessibilità",
  "settings.label.adapters": "Adattatori",
  "settings.label.addAModelEndpoint": "Aggiungi un endpoint di modello",
  "settings.label.addAnAcpAgent": "Aggiungi un agente ACP",
  "settings.label.agentProfiles": "Profili agente",
  "settings.label.keepRunning": "Continua a girare quando Tervin si chiude",
  "settings.label.secretAddress": "Segreti tramite un indirizzo locale",
  "settings.label.mcpFile": "Server MCP per agenti ACP",
  "settings.label.routingRules": "Le tue regole di instradamento",
  "settings.label.aliasesAndFunctions": "Alias e funzioni",
  "settings.label.allowExternalControl": "Consenti il controllo esterno",
  "settings.label.audibleBell": "Campanello sonoro",
  "settings.label.auditLog": "Registro di audit",
  "settings.label.blinkingCursor": "Cursore lampeggiante",
  "settings.label.bypasspermissions": "bypassPermissions",
  "settings.label.chrome": "Chrome",
  "settings.label.clipboardWritesFromPrograms": "Scritture negli appunti dai programmi",
  "settings.label.completion": "Completamento",
  "settings.label.copyOnSelect": "Copia alla selezione",
  "settings.label.cursor": "Cursore",
  "settings.label.discoveredRuntimes": "Runtime rilevati",
  "settings.label.lookAgain": "Controlla di nuovo",
  "settings.lookAgain.why":
    "La rilevazione è stata eseguita all'apertura di questa finestra. Un agente avviato da allora non è ancora in questo elenco.",
  "settings.lookAgain.busy": "Controllo…",
  "settings.lookAgain.found":
    "Controllato di nuovo: {observed} trovati, {absent} non trovati, {unproven} non controllabili. {names}",
  "settings.label.externalControl": "Controllo esterno",
  "settings.label.agentTeams": "Apri i team di agenti di Claude come divisioni",
  "settings.label.ctlMode": "A chi risponde il controllo esterno",
  "settings.ctlMode.spawned": "Programmi avviati in un riquadro di Tervin",
  "settings.ctlMode.sameUser": "Qualsiasi programma che gira con il tuo utente",
  "settings.label.flagCompletionFromHelp": "Completamento dei flag da --help",
  "settings.label.followTheSystemLight": "Segui l'impostazione chiaro/scuro del sistema",
  "settings.label.foundOnThisMachine": "Trovati su questa macchina",
  "settings.label.globalHotkey": "Scorciatoia globale",
  "settings.label.quickTerminalHotkey": "Terminale rapido",
  "settings.label.howMuchTervinExplains": "Quanto spiega Tervin",
  "settings.label.editorVim": "Tasti Vim nell'editor di file",
  "settings.label.fileAutosave": "Salva i file da sé",
  "settings.label.formatOnSave": "Formatta al salvataggio",
  "settings.label.jumpToTheBottom": "Vai in fondo quando digiti",
  "settings.label.keyboard": "Tastiera",
  "settings.label.keyboardHintBar": "Barra dei suggerimenti da tastiera",
  "settings.label.layout": "Layout",
  "settings.label.ligaturesInTheInterface": "Legature nell'interfaccia",
  "settings.label.emojiWidths": "Larghezze delle emoji",
  "settings.label.localFirst": "Local-first",
  "settings.label.mcpServer": "Server MCP",
  "settings.label.knowledge": "Conoscenza del progetto via MCP",
  "settings.label.serveKnowledge": "Permetti agli agenti di proporre e leggere note di progetto",
  "settings.label.passages": "File di progetto via MCP",
  "settings.label.servePassages":
    "Permetti agli agenti di cercare nei file di un progetto e leggere le righe trovate",
  "settings.label.mcpServers": "Server MCP",
  "settings.label.orphanBindings": "Modifiche ad azioni che non ci sono più",
  "settings.label.paneSupervisor": "Supervisore dei riquadri",
  "settings.label.pasteHistory": "Cronologia degli incollati",
  "settings.label.policyRules": "Regole di policy",
  "settings.label.projectInstructions": "Ciò che questo progetto dice già agli agenti",
  "settings.label.promptEditing": "Modifica del prompt",
  "settings.label.reopenLastSession": "Riapri l'ultima sessione",
  "settings.label.retentionWindow": "Finestra di conservazione",
  "settings.label.runHelp": "Esegui il comando con --help quando la shell non offre nulla",
  "settings.label.sealCheck": "Controllo del sigillo",
  "settings.label.serveTheLedgerOver": "Servi il Ledger via MCP",
  "settings.label.shellIntegration": "Integrazione della shell",
  "settings.label.show": "Mostra",
  "settings.label.signature": "Firma",
  "settings.label.terminalFont": "Carattere del terminale",
  "settings.label.terminalPalette": "Palette del terminale",
  "settings.label.terminalProfiles": "Profili di terminale",
  "settings.label.terminalRenderer": "Renderer del terminale",
  "settings.label.translucency": "Opacità della finestra e sfocatura dello sfondo · non offerte",
  "settings.label.unclassified": "Messaggi che Tervin non ha saputo classificare",
  "settings.label.visualBell": "Campanello visivo",
  "settings.label.whatThisTabReports": "Cosa dichiara questa scheda",
  "settings.label.yourBindings": "Le tue associazioni",
  "settings.placeholder.acpCommand": "gemini --acp",
  "settings.placeholder.endpointUrl": "http://127.0.0.1:1234",
  "settings.placeholder.keyVariable": "OPENAI_API_KEY",
  "settings.placeholder.name": "Nome",
  "settings.placeholder.work": "~/work",
  "settings.placeholder.workspace": "workspace",
  "settings.placeholder.workspaceFont": "carattere del workspace",
  "settings.placeholder.yourLoginShell": "la tua shell di login",
  "settings.title.tervinGates":
    "Questo runtime chiede a Tervin prima di agire, quindi decidono Tervin Rules.",
  "triggers.field.commandToRun": "Comando da eseguire",
  "triggers.field.pattern": "Modello",
  "triggers.field.promptForTheThread": "Prompt per il Thread",
  "triggers.field.sampleOutput": "Output di esempio",
  "triggers.field.triggerName": "Nome del trigger",
  "triggers.label.thisProjectSOwn": "I trigger propri di questo progetto",
  "triggers.label.yourTriggers": "I tuoi trigger",
  "triggers.placeholder.command": "cargo check --message-format short",
  "triggers.placeholder.prompt": "Questa build è fallita. Scopri perché.",
  "triggers.placeholder.sample": "error[E0308]: mismatched types",
  "triggers.title.offInFile": "Il file con commit ha disattivato questo trigger.",
  "settings.section.appearance": "Quanto Tervin spiega se stesso, e che aspetto ha mentre lo fa.",
  "settings.section.keys":
    "La combinazione in vigore per ogni azione, e quelle che il terminale tiene per sé.",
  "settings.section.shell": "L'hook che trasforma ciò che digiti in Block, e quali shell qui lo hanno.",
  "settings.label.variables": "Insiemi di variabili",
  "settings.section.variables":
    "Insiemi di variabili con nome con cui aprire una scheda del terminale, con i segreti nel tuo Portachiavi.",
  "settings.variables.hint":
    "Aprine uno da qui o dalla palette dei comandi. Avvia ciò che avvia Nuovo terminale, il tuo profilo di terminale predefinito, con l'insieme. Un riquadro che dividi da esso non riceve l'insieme.",
  "settings.variables.whoReads":
    "Ogni programma che esegui in quella scheda può leggere tutte queste, anche i segreti, e altri tuoi programmi possono cercarle mentre gira. Un comando che ne stampa una la mette nell'output del riquadro, che Tervin registra. Le variabili sono conservate in variables.toml come le digiti. Un segreto è conservato nel tuo Portachiavi e non viene mai più mostrato.",
  "settings.variables.new": "Nuovo insieme",
  "settings.variables.name": "Nome",
  "settings.variables.plain":
    "Variabili, NOME=valore su ogni riga. Non per le password: queste stanno in un file",
  "settings.variables.line": "La riga {n} non è NOME=valore.",
  "settings.variables.twice": "La riga {n} nomina una variabile che c'è già.",
  "settings.variables.secret": "Nome della variabile del segreto",
  "settings.variables.secretName": "{name} (segreto)",
  "settings.variables.value": "Valore",
  "settings.variables.replace": "Nuovo valore, o vuoto per tenere quello che ha",
  "settings.variables.addSecret": "Aggiungi un segreto",
  "settings.variables.takeOut": "Togli",
  "settings.variables.save": "Salva",
  "settings.variables.cancel": "Annulla",
  "settings.variables.open": "Apri una scheda",
  "settings.variables.open.named": "Apri una scheda con {name}",
  "settings.variables.edit": "Modifica",
  "settings.variables.edit.named": "Modifica {name}",
  "settings.variables.delete": "Elimina",
  "settings.variables.delete.named": "Elimina {name} e i suoi segreti",
  "settings.section.terminals": "Un modo salvato di aprire un terminale: una shell, un host SSH o tmux.",
  "settings.section.ledger":
    "Cosa raggiunge la potatura all'avvio, cosa può dirti un controllo del sigillo, e dove si può copiare una traccia.",
  "settings.section.agents":
    "Trovati su questa macchina all'avvio anziché configurati a mano, e tutto ciò che parla ACP si può aggiungere senza un rilascio.",
  "launch.skills.named": "nominata nel prompt; la carica l'host, Tervin non invia nessuno dei suoi file",
  "thread.skills.toggle": "Skill",
  "thread.skills.reading": "Lettura delle directory delle skill…",
  "thread.skills.unread": "Non è stato possibile leggere le directory delle skill: {reason}",
  "thread.skills.unconfirmed":
    "Tervin non ha confermato da dove questo host carichi le skill, quindi non ne dichiara alcuna.",
  "thread.skills.outside":
    "Le cartelle delle skill del progetto sono state lette in {project}, non nella cartella di questo Thread, quindi qui sono abbinate solo le tue.",
  "thread.skills.none": "Nessuna skill trovata dove questo host è documentato cercare.",
  "thread.skills.found": "trovata su disco in {dirs}",
  "thread.skills.reported": "dichiarata dall'host, e trovata su disco in {dirs}",
  "thread.skills.reportedMany":
    "dichiarata dall'host per nome; {n} cartelle hanno quel nome, e quale, non l'ha detto",
  "thread.skills.reportedOnly": "dichiarata dall'host, non trovata su disco",
  "thread.skills.elsewhere": "non in una directory che questo host legge",
  "settings.nav.agentSkills": "Skill",
  "settings.section.agentSkills":
    "Cartelle di skill trovate dove ogni host è documentato cercarle, lette e mai eseguite.",
  "settings.agentSkills.hint":
    "Ogni riga nomina la directory in cui è stata trovata e gli host documentati per leggere quella directory. Trovata lì non significa caricata: chiedi all'host quale ha usato.",
  "settings.agentSkills.reading": "Lettura delle directory delle skill…",
  "settings.agentSkills.asWritten": "La sua cartella e il frontmatter, come scritti",
  "settings.agentSkills.unread": "Non è stato possibile leggere le directory delle skill: {reason}",
  "settings.agentSkills.user": "Tue, in ~/{dir}",
  "settings.agentSkills.project": "Di questo progetto, in {dir}",
  "settings.agentSkills.readBy": "documentata per essere letta da {hosts}",
  "settings.agentSkills.readByNone": "nessun host confermato da Tervin legge questa directory",
  "settings.agentSkills.projectNotOffered":
    "Non offerta su un Role: il consenso alle skill di un progetto non è stato realizzato. Un host può caricarla dal progetto qualunque cosa sia decisa qui.",
  "settings.agentSkills.scripts":
    "{n, plural, one {# script. Tervin non lo esegue.} other {# script. Tervin non ne esegue nessuno.}}",
  "settings.agentSkills.other": "Un'altra skill di nome {name} è in {folder}.",
  "settings.agentSkills.problems": "Non elencate come skill",
  "settings.agentSkills.partial":
    "Questo elenco è parziale: una directory qui sotto contiene più di quanto Tervin legge, o non si è potuta leggere.",
  "settings.agentSkills.searched": "Cercate in",
  "settings.agentSkills.state.absent": "non c'è",
  "settings.agentSkills.state.read": "letta",
  "settings.agentSkills.state.partial": "letta in parte, oltre il limite di Tervin",
  "settings.agentSkills.state.unreadable": "non è stato possibile leggerla: {detail}",
  "settings.agentSkills.state.inside_project":
    "dentro questo progetto, quindi letta una volta, come quella del progetto",
  "settings.section.bridge":
    "Cosa passa tra Tervin e un runtime, e cosa ogni adattatore dice di non poter trasportare.",
  "settings.section.hosts":
    "Le connessioni SSH di cui Tervin è stato informato, modificate qui e attivate da ⌘K.",
  "settings.section.triggers": "Ciò che parte senza essere digitato; ognuno passa comunque da Tervin Rules.",
  "settings.section.rules":
    "Come si classifica il rischio, cosa risponde la policy, e il registro di entrambi.",
  "settings.section.macos": "Cosa fa Tervin in modo nativo su questa macchina, e cosa no.",
  "settings.section.roles":
    "Come si può avviare un Task, definito per progetto, e quanto costerebbe eliminarne uno.",
  "settings.section.boardRules":
    "Quando un Task passa in uno stato, spostalo in un altro; una regola non avvia né termina mai un Task.",
  "settings.section.routines": "A un orario nei giorni che scegli, avvia i Task pronti per un agente.",
  "settings.section.checks":
    "I comandi che questo progetto esegue sul branch di un Task quando il suo agente finisce.",
  "settings.section.reviewers":
    "Programmi a cui la Review può passare un set di modifiche, come li nomina il tuo file dei revisori, che Tervin legge soltanto.",
  "settings.section.reviewVoice":
    "L'archivio proprio del tuo revisore di codice: cosa ha registrato, e le regole che propone dai tuoi feedback.",
  "settings.changes": "Cronologia delle modifiche",
  "settings.changes.line":
    "Le ultime modifiche alle tue impostazioni ordinarie, e un modo per ripristinarne una.",
  "settings.changes.covers":
    "Le ultime {n} modifiche ad aspetto, layout, indicatori, quanto spiega Tervin e scorciatoie da tastiera, conservate su questa macchina.",
  "settings.changes.leftOut":
    "Non registrato, e non ripristinato da qui: regole e approvazioni, scritture negli appunti, cronologia degli incollati, riapertura dell'ultima sessione, trigger, notifiche, agenti e i loro permessi, controllo esterno, connettori, token, profili di terminale, le tue associazioni e palette, le due scorciatoie che approvano una richiesta o cambiano la modalità di un agente, e se l'esploratore di file è aperto. Cambiali dove sono impostati.",
  "settings.changes.none": "Ancora nessuna modifica registrata.",
  "settings.changes.unread":
    "Non è stato possibile leggere la cronologia delle modifiche, quindi in questa finestra le modifiche non vengono registrate.",
  "settings.changes.list": "Modifiche recenti",
  "settings.changes.fromTo": "da {before} a {after}",
  "settings.changes.putBack": "Ripristina",
  "settings.changes.putBackNamed": "Ripristina {name}, a {value}",
  "settings.changes.movedOn": "Cambiato di nuovo da allora. Ora è {value}.",
  "settings.changes.done": "{name} è tornato a {value}.",
  "settings.changes.refused.movedOn":
    "{name} è cambiato di nuovo da allora, in {value}. Nulla è stato cambiato.",
  "settings.changes.refused.palette": "La palette {value} non è più installata. Nulla è stato cambiato.",
  "settings.changes.refused.chord":
    "{value} ora esegue {rivals}. Cambia prima quella scorciatoia, in Tastiera. Nulla è stato cambiato.",
  "settings.changes.chord": "Scorciatoia: {name}",
  "settings.changes.chord.none": "nessuna scorciatoia",
  "settings.changes.chord.default": "la predefinita ({value})",
  "settings.changes.empty": "vuoto",
  "settings.changes.unset": "non impostato in Tervin",
  "settings.changes.name.gridLigatures": "Legature nella griglia del terminale",
  "settings.changes.name.inlineSuggestions": "Suggerimenti in linea",
  "settings.changes.name.commandColours": "Colori dei comandi",
  "settings.changes.name.hideSecrets": "Chiavi e password sullo schermo",
  "settings.changes.name.shellSuggestions": "Suggerimenti dai completamenti della shell",
  "settings.changes.name.completions": "Quando mostrare i completamenti",
  "settings.changes.name.suggestionAcceptKey": "Tasto che accetta un suggerimento",
  "settings.changes.name.graphemes": "Emoji misurate per grapheme cluster",
  "settings.changes.name.blocksEnabled": "Block",
  "settings.changes.name.wordSeparators": "Caratteri che terminano una parola",
  "settings.changes.name.optionAsMeta": "Option come Meta",
  "settings.changes.name.tabBarPosition": "Posizione delle schede",
  "settings.changes.name.explorerSide": "Lato dell'esploratore di file",
  "settings.changes.name.explorerShowHidden": "File nascosti nell'esploratore",
  "settings.changes.name.explorerShowIgnored": "File ignorati nell'esploratore",
  "settings.changes.name.newButtonAction": "Cosa aprono Nuovo terminale e il pulsante +",
  "settings.section.about": "Cos'è questa build, dove conserva i tuoi dati, e dove raggiunge la rete.",
  "settings.group.show": "Mostra {name}",
  "settings.group.hide": "Nascondi {name}",
  "settings.group.showLabel": "Mostra",
  "settings.advanced.more": "Altre impostazioni avanzate",
  "settings.fold.terminal": "Carattere del terminale e altro",
  "settings.fold.terminal.line":
    "Palette, carattere e dimensione, cursore, scrollback, legature, renderer, sessione, cronologia degli incollati, accessibilità, layout e modifica del prompt.",
  "settings.fold.approvals": "Altre impostazioni sulle approvazioni",
  "settings.fold.approvals.line":
    "Quanto spiega Tervin, scritture negli appunti dai programmi, regole di policy e registro di audit.",
  "settings.group.hideLabel": "Nascondi",
  "settings.retention.hint":
    "Sfoltisce trascrizioni degli agenti, output salvato e registro di audit all'avvio; zero lo disattiva. Il Ledger è esente: il database rifiuta di eliminare un run sigillato.",
  "settings.retention.never": "Non sfoltisce mai",
  "settings.retention.days": "{n, plural, one {# giorno} other {# giorni}}",
  "settings.retention.unread":
    "Tervin non ha potuto leggerla. Nulla viene eliminato da una finestra che non può leggere.",
  "settings.retention.open": "Apri Cronologia",
  "settings.retention.route":
    "Chiude le Impostazioni e apre la Cronologia, dove la finestra si trova accanto alle trascrizioni che sfoltisce.",
  "settings.seal.hint":
    "Nomina la prima riga che non concorda con quella precedente, o un'ultima riga che non è la fine registrata. Rileva le manomissioni, non è firmato: ciò che può scrivere in questo database può anche risigillare ogni riga.",
  "settings.seal.unread": "La scansione non è terminata: {reason}. Nulla del sigillo è cambiato.",
  "settings.export.hint":
    "Nessuna via esporta il Ledger per intero; una traccia si può copiare in Run, come Markdown o come dichiarazione in-toto non firmata. Il sigillo rileva le manomissioni, e prova è l'unica parola con cui non si può descrivere.",
  "settings.export.control": "Esporta",
  "settings.aboutKeyboard.hint":
    "Le combinazioni in vigore; la sezione Tastiera ha ogni azione ed è lì che si cambiano.",
  "settings.signature.refused": "Non firmata per scelta. Il checksum fa il lavoro che farebbe una firma.",
  "settings.signature.why":
    "Un Developer ID costa $99 all’anno, quindi ogni rilascio pubblica un checksum e le vie di installazione rifiutano un download che non corrisponde. SECURITY.md dice cosa difende e cosa no.",
  "settings.phone": "Telefono",
  "settings.phone.line":
    "Rifiuta dal tuo telefono un agente in attesa, che da lì non può mai essere consentito.",
  "settings.phone.switch": "Permetti al mio telefono di rifiutare richieste",
  "settings.phone.hint":
    "Una pagina sul tuo telefono elenca gli agenti in attesa e può rifiutarli. Dice che tipo di azione e quanto rischiosa, e mai il comando, il titolo o il progetto. Consentire resta su questo Mac.",
  "settings.phone.needs":
    "Funziona mentre Tervin è aperto e questo Mac è sveglio, tramite il tuo Tailscale. Con l'https di Tailscale attivo, il nome di questo Mac è pubblico nei registri dei certificati.",
  "settings.phone.open": "Aperto solo su questo Mac, alla porta {port}.",
  "settings.phone.run":
    "Eseguilo tu, una volta. Tervin non lo esegue. Prende il posto di qualsiasi cosa Tailscale serva ora a quell'indirizzo:",
  "settings.phone.end": "Per terminarlo, esegui {line}. Disattivare questo interruttore non lo fa.",
  "settings.phone.address": "Poi apri questo sul tuo telefono:",
  "settings.phone.never":
    "Nessun telefono ha ancora effettuato l'accesso, quindi Tervin non può dire se il tuo possa raggiungere questo Mac.",
  "settings.phone.seen":
    "Ha effettuato l'ultimo accesso {time}, quindi allora poteva raggiungere questo Mac.",
  "settings.phone.pair": "Abbina un telefono",
  "settings.phone.code": "Digita questo codice sul telefono entro due minuti. Funziona una volta.",
  "settings.phone.yours": "È il tuo?",
  "settings.phone.asking":
    "Un telefono che si fa chiamare {name} conosceva il codice e ha creato una passkey.",
  "settings.phone.login":
    "L'intestazione di Tailscale dice {login}. Anche un altro programma su questo Mac può scriverla, quindi non è una prova.",
  "settings.phone.yes": "Sì, abbinalo",
  "settings.phone.no": "No",
  "settings.phone.paired": "{name}, abbinato {time}. Va abbinato di nuovo dopo 30 giorni.",
  "settings.phone.forget": "Dimentica questo telefono",
  "settings.phone.lost":
    "Se l'hai perso, rimuovilo anche dal tuo account Tailscale. Tervin non può farlo. Finché non premi Dimentica, la sua passkey funziona anche sugli altri tuoi dispositivi che la condividono.",
  "settings.newer": "Cerca una versione più recente",
  "settings.newer.hint":
    "Chiede ad api.github.com l'ultimo rilascio di Tervin, una volta al giorno mentre Tervin è aperto e con Controlla ora. Non viene inviato nulla su di te, su questo Mac o su questa versione; GitHub vede il tuo indirizzo di rete.",
  "settings.newer.check": "Controlla ora",
  "settings.newer.checking": "Controllo…",
  "settings.newer.notChecked": "Non ancora controllato.",
  "settings.newer.newer": "È stato pubblicato Tervin {latest}. Questa build dice {build}.",
  "settings.newer.same":
    "Nessun rilascio più recente. L'ultimo è {latest}, ed è ciò che questa build dichiara di essere.",
  "settings.newer.ahead":
    "Nessun rilascio più recente. Questa build dice {build}, che è più avanti dell'ultimo rilascio, {latest}.",
  "settings.newer.failed": "Impossibile controllare. {reason}",
  "settings.newer.asked": "Chiesto {time}.",
  "settings.newer.numbers":
    "Si confrontano solo i numeri di versione. Una build dal sorgente può contenere codice diverso da ciò che il suo numero dice.",
  "settings.newer.steps": "Tervin non la installa. Per costruirla, nel tuo checkout di Tervin:",
  "settings.newer.releases":
    "Poi esci da Tervin e apri la nuova build. I rilasci sono su https://github.com/QuintinBotes/tervin/releases.",
  "settings.newer.stops":
    "I Thread non continuano quando Tervin si chiude: gli agenti che ha avviato su questo Mac perdono la connessione, e uno che lo ignora può continuare a girare. Gli inoltri di porta, i gate, i sidecar, le review e i run dei partner che ha avviato vengono fermati, e le shell nei suoi riquadri continuano, a meno che mantenere i terminali in esecuzione non sia disattivato. Una nuova build potrebbe non riuscire a usare il processo che li tiene. Allora li nomina e chiede prima di terminarne qualcuno.",
  "settings.localFirst.hint":
    "Tervin invia solo il tuo prompt e gli allegati che scegli come contenuto di un turno.",
  "settings.auditLog.hint":
    "Registra cosa è stato richiesto, cosa è stato deciso, da chi, e cosa è stato eseguito. Le voci più vecchie dell'impostazione di cronologia vengono eliminate.",
  "settings.policyRules.hint":
    "Le approvazioni appartengono a Tervin, qualunque agente stia agendo. Un'approvazione è legata all'azione esatta: approvare `rm -rf build` non approva mai `rm -rf /`.",
  "settings.label.boardRules": "Regole della Board",
  "settings.boardRules.hint":
    "Al massimo 10 spostamenti per regola dopo una modifica. Una regola che lo supera si disattiva da sé e lo dice qui.",
  "settings.label.routines": "Routine",
  "settings.routines.hint":
    "Mentre Tervin è aperto, una routine attiva avvia i Task di questo progetto pronti per un agente, al massimo 10 a ogni scatto, senza che nessuno prema. Ognuno può usare token a pagamento. Ciò che richiede la tua approvazione ti aspetta.",
  "routines.unread":
    "Tervin non ha potuto leggere le routine di questo progetto, quindi nessuna è elencata. {problem}",
  "routines.unreadable": "{name} non scatta mai: la sua pianificazione non si è potuta leggere. {why}",
  "routines.line": "{name}: alle {at} nei giorni {days}, avvia i Task pronti per un agente con {agent}.",
  "routines.name": "Nome",
  "routines.at": "Ora, 24 ore",
  "routines.days": "Giorni",
  "routines.agent": "Agente",
  "routines.unmet": "{agent}: {why}",
  "routines.change": "Modifica",
  "routines.change.off": "Una modifica viene salvata disattivata. Riattivala dalla sua riga.",
  "routines.change.named": "Modifica {name}",
  "roles.level.ask": "chiede prima di modificare",
  "roles.level.plan": "solo piano",
  "settings.label.checks": "Controlli",
  "settings.checks.hint":
    "Eseguiti in quest'ordine nel worktree di un Task ogni volta che il suo agente finisce, fino al primo che non passa. Le Rules leggono prima ogni comando, e uno che richiede approvazione ti aspetta.",
  "settings.checks.noproject":
    "Il progetto aperto non è ancora stato letto, quindi i suoi controlli non si possono leggere.",
  "settings.roleForm.instructions":
    "Composte nel prompt di avvio a cui acconsenti; il prompt sigillato del Ledger è il registro di ciò che è stato eseguito.",
  "settings.roleForm.skillsNoneLeft": "Non è stata trovata altra tua skill da aggiungere.",
  "settings.roleForm.skillsProject":
    "Le skill di un progetto non sono offerte: il consenso ai loro byte non è stato realizzato.",
  "settings.roleForm.skillsLaunch":
    "Un avvio nomina ognuna nel suo prompt dove l'host è documentato leggerla, e dice perché no dove non lo è.",
  "settings.roles.hint":
    "Come viene avviato un Task: un nome, una tessera, un accento e il testo relativo. Definito per progetto, e un avvio registra quello che scegli.",
  "settings.roleForm.hint":
    "La forma della tessera è una delle cinque del design e il suo colore è l'accento del Role. È disegnata accanto al nome, quindi non è mai l'unica cosa che dice quale Role sia.",
  "settings.roles.held":
    "Tenuto da {live, plural, one {# Task sulla board} other {# Task sulla board}} e {archived, plural, one {# Task archiviato} other {# Task archiviati}}, contati quando questo elenco è stato letto.",
  "settings.roles.unassign":
    "Eliminandolo viene tolto da {live, plural, one {# Task sulla board} other {# Task sulla board}} e da {archived, plural, one {# Task archiviato} other {# Task archiviati}}. Ognuno mantiene il suo branch, il suo stato e la sua cronologia.",
  "settings.roles.unassigned":
    "{name} non c'è più. È stato tolto da {live, plural, one {# Task sulla board} other {# Task sulla board}} e da {archived, plural, one {# Task archiviato} other {# Task archiviati}}.",
  "settings.roles.recount":
    "L'elenco diceva {live} sulla board e {archived} archiviati; questi sono ciò che l'eliminazione ha contato.",
  "settings.roles.unbound":
    "Definito prima che i Role fossero per progetto, quindi è offerto in ogni progetto e i Task di ciascuno possono averlo. Salvandolo qui lo si lega a questo.",
  "settings.clipboard.hint":
    "Un programma in un riquadro può chiedere gli appunti con OSC 52, e via SSH quel programma è su un'altra macchina. Chiedi nomina l'host e la prima riga nella barra degli avvisi. Di proposito qui non c'è Consenti: coprirebbe ogni riquadro e host in una volta. A un consenti sempre si risponde su una singola macchina nominata, qui sotto. L'host è quello che la shell ha dichiarato tramite OSC 7, quindi una sessione ssh senza integrazione della shell viene ricordata come questa macchina anziché se stessa.",
  "settings.label.clipboardReadsFromPrograms": "Letture degli appunti dai programmi",
  "settings.clipboardReads.hint":
    "Tervin chiede ogni volta, con la dimensione e non il testo. Dopo un no, un riquadro non può chiedere per un minuto. Un host può chiedere quando glielo permetti; il suo nome è quello proprio della shell remota, e un ssh avviato da uno script sfugge.",
  "settings.clipboardReads.asks": "può chiedere",
  "settings.acpAgent.hint":
    "Qui ogni agente che parla l'Agent Client Protocol ha un vero gate dei permessi, perché chiede a Tervin prima di agire. Indica il comando che lo avvia in modalità ACP.",
  "settings.registry.read": "Leggi il registro ACP da cdn.agentclientprotocol.com",
  "settings.registry.reading": "Lettura del registro ACP…",
  "settings.registry.head":
    "Letto {time} da {url}. Pubblicato dal progetto ACP. Leggere questo elenco non esegue né verifica le sue voci.",
  "settings.registry.empty": "Il registro non elenca alcun agente.",
  "settings.registry.unreadable":
    "{n, plural, one {Una voce non si è potuta leggere, o era troppo grande, e non è elencata.} other {# voci non si sono potute leggere, o erano troppo grandi, e non sono elencate.}}",
  "settings.registry.version": "Versione pubblicata",
  "settings.registry.choose": "Scegli {kind}",
  "settings.registry.chooseFor": "Scegli {kind} per {name}",
  "settings.registry.noDistribution": "Il registro non indica alcun modo per avviarlo.",
  "settings.registry.unknownKind": "Tervin non sa leggere questa distribuzione:",
  "settings.registry.command": "Comando pubblicato:",
  "settings.registry.npx":
    "All'avvio, questo comando fa scaricare {package} a npm ed eseguirlo con i tuoi privilegi. `-y` salta la conferma propria di npm, perché l'input dell'agente è il protocollo. npm può eseguire una copia già su questa macchina invece di scaricarne una.",
  "settings.registry.uvx":
    "All'avvio, questo comando fa scaricare {package} a uv ed eseguirlo con i tuoi privilegi. uv può eseguire una copia già su questa macchina invece di scaricarne una.",
  "settings.registry.needsEnv":
    "Questa voce richiede variabili d'ambiente che il modulo Aggiungi non può trasportare; configurala in agents.toml.",
  "settings.registry.notTypable":
    "Il comando di questa voce non si può digitare nel campo della riga di comando senza cambiarlo; configurala in agents.toml.",
  "settings.registry.notPinned":
    "Questa voce non nomina una sola versione di un solo pacchetto, quindi Tervin non può dire cosa eseguirebbe il suo comando; configurala in agents.toml.",
  "settings.registry.archive": "Archivio pubblicato:",
  "settings.registry.noArchive":
    "Il registro non pubblica alcun archivio per questa piattaforma, {platform}.",
  "settings.registry.digest": "SHA-256 pubblicato dal registro:",
  "settings.registry.noDigest": "Il registro non ha pubblicato alcun SHA-256 per esso.",
  "settings.registry.install": "Installalo, poi digita qui il suo percorso. Tervin non scarica nulla.",
  "settings.modelEndpoint.hint":
    "Tutto ciò che parla il dialetto OpenAI a un indirizzo che Tervin non sonda già. Un modello risponde alle domande e porta il contesto tra agenti; non può eseguire comandi né modificare file.",
  "settings.unclassified.hint":
    "Ciò che un runtime ha inviato e nessun adattatore ha saputo modellare è conservato qui e contato, non scartato. Il messaggio salvato è ciò che Tervin ha visto, non ciò che ne ha fatto.",
  "settings.externalControl.hint":
    "Disattivato di norma. Attivo, Tervin serve un socket locale per tervin ctl (elencare i riquadri, leggere un Block, mettere testo a un prompt, chiedere una scheda, elencare le richieste di permesso trattenute e rifiutarne una) e risponde a due verbi AppleScript, nuova scheda ed esegui workflow; disattivo non c'è socket ed entrambi i verbi rifiutano con parole che nominano questo interruttore. Il testo messo a un prompt è digitato senza Return e senza caratteri di controllo. Un comando inviato con --submit passa da Tervin Rules come attore esterno, ti viene sottoposto qui se richiede un'approvazione, e finisce nel registro di audit in ogni caso. Le tre proprietà di sola lettura del dizionario (numero di riquadri, radice del progetto, versione) rispondono in ogni caso e non possono agire. Tutto ciò che gira con il tuo utente può raggiungere il socket mentre è attivo; la scelta qui sotto decide a quali di quei programmi risponde.",
  "settings.ctlMode.spawned.why":
    "Solo un programma avviato in un riquadro di Tervin, controllato a ogni richiesta, comprese nuova scheda ed esegui workflow. È una restrizione, non un confine: un programma che gira con il tuo utente può comunque digitare in un riquadro.",
  "settings.ctlMode.sameUser.why":
    "Tervin risponde a ogni programma che esegui, ovunque su questo Mac, come faceva prima che esistesse questa scelta, comprese nuova scheda ed esegui workflow. Solo un sidecar e i programmi che avvia possono agire sotto il suo nome.",
  "settings.agentTeams.why":
    "Disattivato di norma. Attivo, a claude avviato a un prompt in un nuovo riquadro viene detto che gira dentro tmux e gli viene dato il sostituto di Tervin, così ogni membro di un team di agenti si apre come divisione, al massimo quattro. Approvi ogni membro prima che parta, una volta ciascuno, qualunque cosa consentano le tue regole. Ogni altra chiamata tmux esegue il tuo tmux. Claude Code apre riquadri solo con i team di agenti attivi e teammateMode impostato su auto nelle sue impostazioni. Mentre è attivo, le sue immagini, notifiche e copie vengono incapsulate per tmux e potrebbero non arrivare a Tervin. Una shell su un'altra macchina o in un container non riceve nulla di tutto ciò.",
  "settings.agentTeams.needs":
    "Il controllo esterno è disattivato, quindi claude tiene il suo team nella propria finestra finché non lo attivi.",
  "settings.mcpServer.hint":
    "Disattivato di norma. Attivo, un agente che esegue `tervin mcp` può leggere ciò che è stato eseguito su questa macchina, cosa stava facendo per ultimo ogni Thread di agente, e controllare che i sigilli del Ledger concordino ancora. Non fa nulla sulla tua macchina, e non c'è alcuna via da un client a una shell. Non invia alcun output di comando, alcun contenuto di file né ambiente, e ogni risposta è registrata nel Ledger come strumento esterno, mai come te.",
  "settings.knowledge.hint":
    "Disattivato di norma, e solo mentre il server qui sopra è attivo. Attivo, un agente che esegue `tervin mcp` può proporre una nota sul suo progetto e leggere le note che hai approvato. Non può approvarne una tramite Tervin: lo fai tu in Diagnostica, e a nessun agente viene mostrata una nota prima che tu l'abbia fatto. Un agente avviato in un Worktree gira con il tuo utente e potrebbe contrassegnarne una come approvata nei file propri di Tervin, quindi quella promessa vale contro agenti in un Container o gVisor, finché nessun mount che hai salvato per il progetto raggiunge la cartella dati di Tervin. Non invia alcun contenuto di file, e ogni risposta è registrata nel Ledger come strumento esterno, mai come te.",
  "settings.passages.hint":
    "Disattivato di norma, e solo mentre entrambi gli interruttori qui sopra sono attivi. Attivo, un agente che esegue `tervin mcp` può cercare nel testo di un progetto per cui hai attivato la ricerca in Diagnostica, e riceve le righe che trova: fino a 20 passaggi di un file ogni volta, com'erano all'ultima indicizzazione. Sono contenuti di file, che vanno a qualunque agente esegua il server, quindi è un interruttore a sé. Disattivo, la ricerca risponde senza testo. Ogni ricerca è registrata nel Ledger come strumento esterno, con le sue parole e quanti passaggi sono andati.",
  "settings.completions.key":
    "Tervin chiede a una shell cosa completa la riga quando premi ⌘E, e in nessun altro momento. Ogni Tab è della tua shell.",
  "settings.completions.tab":
    "Tab aspetta fino a un secondo mentre Tervin chiede a una shell che avvia in questa cartella, senza rete. Due risposte o più aprono il menu; altrimenti il Tab va alla tua shell. Un altro Tab nel menu lo dà alla tua shell, la cui configurazione può saperne di più. I tuoi script di completamento vengono eseguiti a ogni Tab di questo tipo, e una volta ancora quando la shell lo riceve.",
  "settings.completions.typing":
    "Quando smetti di digitare dentro una parola, Tervin chiede a una shell che avvia in questa cartella, senza rete, ed elenca le risposte sotto la riga. I tuoi script di completamento vengono eseguiti senza alcuna pressione di tasto, e possono eseguire programmi lì. ↓ entra nell'elenco ed Escape lo chiude; Return esegue la tua riga a meno che tu non abbia selezionato una voce.",
  "settings.completions.where":
    "Tab e la digitazione sono lasciati in pace nei programmi a schermo intero, alle richieste di password, su un'altra macchina, e dove c'è testo dopo il cursore o la tua shell ha disegnato qualcosa sotto la riga.",
  "settings.completion.hint": "Cosa Tervin non ha potuto chiedere alla tua shell.",
  "settings.mcpSessions.hint":
    "Server che una sessione ha dichiarato mentre era in esecuzione, con lo stato che ha dichiarato. Non letti da mcp.json: un server configurato e mai avviato non è sul bridge.",
  "settings.adapters.hint":
    "Una riga per runtime, e il supporto MCP che il suo adattatore dichiara: un'affermazione dell'adattatore, non un'osservazione.",
  "settings.bypass.refused":
    "Assente di proposito. Un modo con un clic per disattivare ogni controllo non si concilia col dirti che le tue azioni sono rivedibili.",
  "settings.bypass.why":
    "Tervin lo toglie dall'elenco delle modalità di ogni agente, lo dice in quella sessione, e lo rifiuta in ogni grafia: bypass-permissions, bypass_all.",
  "settings.discoveredRuntimes.hint":
    "Ogni agente che Tervin riconosce, che abbia o no un adattatore approfondito.",
  "settings.breaker.none": "Nessuno da usare",
  "settings.breaker.link":
    "Tervin chiede a `cb` solo dove è aperta una sessione di circuit-breaker, e allora il suo rifiuto resta qualunque cosa consentano le tue regole. Il plugin non mette `cb` in nessun PATH: collega il bin/cb proprio di circuit-breaker in una directory che vi sia, o ogni azione in una sessione aperta viene rifiutata.",
  "settings.breaker.evals":
    "Le sue stesse valutazioni hanno dato al braccio del plugin un punteggio peggiore in tre casi su cinque e migliore in nessuno (delta medio -0,147), non ricalcolato da allora.",
  "settings.foundAgents.hint":
    "Letti dagli alias della tua shell e dalle directory di configurazione, e nulla viene adottato automaticamente.",
  "settings.agentProfiles.hint":
    "Un profilo per installazione o account, e determina completamente quale account viene usato: gli alias della shell non si applicano, e un CLAUDE_CONFIG_DIR ambientale viene cancellato, mai ereditato.",
  "settings.keepRunning.hint":
    "Disattivato finché non lo attivi. Un nuovo Thread Codex che avvii in un proprio worktree continua allora dopo che esci da Tervin, finché non lo apri di nuovo o è passato un giorno. Ogni altro Thread termina con Tervin, come ora.",
  "settings.keepRunning.asks":
    "Mentre Tervin è chiuso non risponde a nulla: ciò che l'agente chiede aspetta, e ti viene sottoposto quando apri Tervin. Ciò che Codex fa senza chiedere continua senza che nessuno guardi: comandi consentiti dalla sua sandbox, e strumenti dei tuoi server MCP, che girano fuori da quella sandbox.",
  "settings.keepRunning.risk":
    "Il rischio: qualsiasi programma che gira con il tuo utente potrebbe raggiungere l'agente mentre Tervin è chiuso, e approvare ciò che chiede. I controlli di Tervin lo rendono più difficile e non lo impediscono.",
  "settings.keepRunning.limits":
    "Non si è visto Tervin fare questo con un turno Codex reale, né attraverso un aggiornamento di un'app installata. Un Tervin più nuovo messo dove è questo continua con l'agente. Uno in un'altra cartella non può né continuarlo né fermarlo. Non aprirne uno più vecchio mentre un agente è tenuto: potrebbe solo riuscire a fermarlo, o non sapere che c'è.",
  "settings.keepRunning.switch": "Continua a eseguire {name} quando Tervin si chiude",
  "settings.keepRunning.secret":
    "Questo profilo usa un segreto tramite un indirizzo locale, e quell'indirizzo si chiude con Tervin.",
  "settings.keepRunning.none":
    "Nessuno dei tuoi profili agente si può tenere: solo Codex, tramite il suo app-server, può.",
  "settings.secretAddress.hint":
    "Permette a un agente di leggere da un sito con un segreto, senza che Tervin gli consegni il segreto. Ogni segreto è per un solo sito. Disattivato finché non ne configuri uno qui.",
  "settings.secretAddress.route":
    "A {profile} viene dato un sostituto come {name}, e un indirizzo su questo Mac come {address_env}. Le richieste a quell'indirizzo vanno a {host}.",
  "settings.secretAddress.profile": "Profilo agente",
  "settings.secretAddress.name": "Variabile del segreto",
  "settings.secretAddress.host": "Sito a cui va",
  "settings.secretAddress.address": "Variabile per l'indirizzo",
  "settings.secretAddress.value": "Il segreto stesso",
  "settings.secretAddress.valueFor": "Il segreto stesso, per {host}",
  "settings.secretAddress.add": "Aggiungi un segreto",
  "settings.secretAddress.row": "{host}, per {profile}",
  "settings.secretAddress.last": "Ultimo uso: {method} alle {time} da {thread}. {outcome}.",
  "settings.secretAddress.noOutcome": "Ancora nessuna risposta",
  "settings.secretAddress.unused": "Non usato da quando Tervin si è aperto.",
  "settings.secretAddress.allows":
    "Tervin invierà il segreto solo a {host}, via HTTPS, come Authorization: Bearer, e solo per leggere (GET e HEAD). Alcuni siti cambiano cose con una lettura, e Tervin non può saperlo.",
  "settings.secretAddress.hold": "Conservalo finché Tervin non si chiude",
  "settings.secretAddress.held":
    "Tervin tiene il segreto in memoria. {n, plural, one {Un Thread} other {# Thread}} può usarlo ora.",
  "settings.secretAddress.forget": "Dimentica il segreto",
  "settings.secretAddress.remove": "Rimuovi",
  "settings.secretAddress.partial":
    "Tervin passa un sostituto sotto ogni nome. Una copia del valore altrove potrebbe ancora trovarsi, e un agente può abusare di ciò che il segreto consente. Solo un Thread che avvii dalla casella o riprendi può usarlo. Cambiare il profilo dimentica i suoi segreti; aggiungerne un altro no.",
  "settings.mcp.hint":
    "Tervin li consegna agli agenti che parlano ACP all'avvio di una sessione. Claude Code e Codex leggono la propria configurazione e fanno il proprio accesso. Qui non viene chiesto né aperto nulla finché non premi per farlo.",
  "settings.mcp.none": "Non ci sono server in {path}.",
  "settings.mcp.kind": "Tipo",
  "settings.mcp.kind.stdio": "programma",
  "settings.mcp.kind.http": "HTTP",
  "settings.mcp.kind.sse": "SSE, il tipo più vecchio",
  "settings.mcp.off": "disattivato in mcp.json",
  "settings.mcp.tokenFrom": "Il suo token viene letto da {name}.",
  "settings.mcp.check": "Controlla",
  "settings.mcp.checkFor": "Controlla {name}",
  "settings.mcp.checking": "Chiedo a {name}…",
  "settings.mcp.answers": "{name} risponde, e non chiede accesso.",
  "settings.mcp.answersSignedIn": "{name} risponde con il tuo accesso.",
  "settings.mcp.isOlder": "{name} parla il tipo SSE più vecchio e mcp.json dice HTTP.",
  "settings.mcp.setOlder": "Annotalo come SSE",
  "settings.mcp.olderSet": "{name} è annotato come SSE.",
  "settings.mcp.signedInAt": "Accesso effettuato con {issuer}, {time}.",
  "settings.mcp.again": "L'accesso è stato rifiutato. Premi Controlla per accedere di nuovo.",
  "settings.mcp.unsaved":
    "Il tuo Portachiavi non ha accettato il token rinnovato. Funziona finché Tervin non si chiude, e poi accedi di nuovo.",
  "settings.mcp.signOut": "Esci",
  "settings.mcp.signOutOf": "Esci da {name}",
  "settings.mcp.signingOut": "Uscita in corso…",
  "settings.mcp.signedOut.yes": "I token sono eliminati qui e revocati presso il servizio.",
  "settings.mcp.signedOut.notOffered":
    "I token sono eliminati qui. Il servizio non offre modo di revocarli, quindi scadono da sé.",
  "settings.mcp.signedOut.failed":
    "I token sono eliminati qui. Il servizio non ha confermato di averli revocati.",
  "settings.mcp.signedOut.nothing": "Non c'era alcun token conservato.",
  "settings.mcp.left": "Con accesso effettuato, e non più in mcp.json:",
  "settings.mcp.remove": "Rimuovi",
  "settings.mcp.removeNamed": "Rimuovi {name}",
  "settings.mcp.removing": "Rimozione di {name}…",
  "settings.mcp.removed":
    "{name} è fuori da mcp.json. Un agente in esecuzione ora lo conserva finché non termina.",
  "settings.mcp.saving": "Scrittura di mcp.json…",
  "settings.mcp.waiting": "In attesa di te nel browser. Termina dopo cinque minuti.",
  "settings.mcp.cancel": "Annulla l'accesso",
  "settings.mcp.signedIn": "Accesso effettuato a {name}. Un agente lo ha dalla sua prossima sessione.",
  "settings.mcp.sheet.title": "Accedi a {name}",
  "settings.mcp.sheet.server": "Il token va a",
  "settings.mcp.sheet.issuer": "Accesso gestito da",
  "settings.mcp.sheet.opens": "Il tuo browser apre",
  "settings.mcp.sheet.exchanges": "Scambiato presso",
  "settings.mcp.sheet.registers": "Tervin si registra presso",
  "settings.mcp.sheet.scopes": "Richiede",
  "settings.mcp.sheet.noScopes": "nulla per nome, quindi decide il servizio",
  "settings.mcp.sheet.kept":
    "Il server ha nominato questi indirizzi, e nessuno qui ha controllato chi ci sia dietro. Il token è conservato nel tuo Portachiavi. A un agente viene dato un indirizzo su questo Mac invece del token, e può usare ciò che l'accesso consente.",
  "settings.mcp.sheet.needsId":
    "Client id, che questo servizio richiede. Registra lì http://127.0.0.1/callback, con qualsiasi porta",
  "settings.mcp.sheet.ownId": "Client id, se ne hai uno tuo",
  "settings.mcp.sheet.idFirst": "Indica prima un client id.",
  "settings.mcp.sheet.signIn": "Apri il browser e accedi",
  "settings.mcp.close": "Chiudi",
  "settings.mcp.addOne": "Aggiungi un server…",
  "settings.mcp.form": "Aggiungi un server MCP",
  "settings.mcp.add": "Aggiungi a mcp.json",
  "settings.mcp.added": "{name} è in mcp.json. Un agente lo ha dalla sua prossima sessione.",
  "settings.mcp.name": "Nome",
  "settings.mcp.command": "Programma",
  "settings.mcp.args": "Argomenti, uno per riga",
  "settings.mcp.envFrom": "Variabili che riceve, per nome",
  "settings.mcp.url": "Indirizzo",
  "settings.mcp.tokenEnv": "Variabile che contiene il suo token, se serve",
  "settings.mcp.willRun":
    "Un agente che parla ACP avvia questo programma con il tuo accesso, dalla sua prossima sessione.",
  "settings.mcp.willReach":
    "Un agente che parla ACP può usare questo server dalla sua prossima sessione, se accetta server via HTTP. A uno che non può viene detto che è stato escluso.",
  "settings.mcp.hidden":
    "Quella voce contiene qualcosa che questi campi non possono mostrare, come un carattere nascosto o un argomento vuoto, quindi non è stata compilata.",
  "settings.mcp.choose": "Scegli da un elenco…",
  "settings.mcp.unreviewed":
    "Nessuno di Tervin ha revisionato alcuno di questi server. Usa compila il modulo, e non viene aggiunto nulla finché non premi Aggiungi lì.",
  "settings.mcp.from.app": "Scritti dentro Tervin, ciascuno dalla pagina propria del suo editore:",
  "settings.mcp.from.files":
    "Nominati nei file degli altri tuoi strumenti. Usa mostra quella sola voce, senza i valori delle sue variabili e intestazioni:",
  "settings.mcp.from.noFiles": "I file degli altri tuoi strumenti non nominano alcun server.",
  "settings.mcp.from.registry":
    "Da un registro di cui digiti l'indirizzo. Tervin non ne suggerisce alcuno. La lettura invia la richiesta e le parole che cerchi, e nient'altro.",
  "settings.mcp.publisher": "Da {name}:",
  "settings.mcp.use": "Usa",
  "settings.mcp.useNamed": "Usa {name}",
  "settings.mcp.registry.address": "Indirizzo del registro",
  "settings.mcp.registry.words": "Cerca, se vuoi",
  "settings.mcp.registry.read": "Leggi questo registro",
  "settings.mcp.registry.reading": "Lettura del registro…",
  "settings.mcp.registry.head": "{n, plural, one {Un server} other {# server}}, come elencati alle",
  "settings.mcp.registry.more": "Il registro ne ha più di questa pagina. Cerca per restringere.",
  "settings.mcp.registry.noWay":
    "Qui non c'è nulla che Tervin possa scrivere come un solo programma o indirizzo.",
  "settings.routing.rules": "{n, plural, one {# regola} other {# regole}}",
  "settings.routing.off": "{n} disattivate",
  "settings.routing.default": "predefinito {runtime}",
  "settings.routing.refused":
    "Questo è ciò che Tervin ha caricato, e non ciò che il file dice ora, che non si può usare: {problem}",
  "settings.routing.open": "Apri il file",
  "settings.routing.outside": "{reason} È {path}. Premi di nuovo Apri il file per aprirlo.",
  "settings.projectInstructions.hint":
    "File di istruzioni che questo repository ha già, con l'indicazione se il runtime che scegli obbedirà a ciascuno.",
  "settings.terminalProfileForm.hint":
    "Lascia vuoto il programma per usare la tua shell di login; gli argomenti richiedono un programma a cui passarli.",
  "settings.terminalProfiles.hint":
    "Un profilo per terminale con nome: programma, argomenti, directory, ambiente, aspetto. Un tema impostato qui colora solo quel riquadro e lascia intatta la cornice della finestra.",
  "settings.helpCompletion.hint":
    "Analizza --help per i comandi per cui la tua shell non ha completamenti. Disattivato di norma, perché esegue il programma per leggerne i flag.",
  "settings.aliases.hint":
    "Letti dalla tua shell, così un alias viene espanso prima che il suo rischio sia classificato, e vedi cosa verrà davvero eseguito.",
  "settings.supervisor.hint":
    "Quale processo possiede gli pseudoterminali dei tuoi riquadri: un processo proprio in background, chiamato demone, o questa finestra dove non si è potuto usare. Il demone tiene in esecuzione i riquadri oltre il crash di una finestra, ogni riquadro dice in base alla propria prova se la sua sessione è tornata, e un riquadro il cui demone se n'è andato non è mai dichiarato uscito: nulla lo ha visto uscire.",
  "settings.pauseAgents": "Metti in pausa gli agenti inattivi",
  "settings.pauseAgents.hint":
    "Per un agente in un riquadro che dice quando il suo turno finisce, come fa Claude Code. Mai mentre lavora o aspetta te. Esso e i suoi server MCP allora non fanno nulla finché non ci vai o digiti.",
  "settings.pauseAgents.never": "Mai",
  "settings.pauseAgents.after": "{n} min",
  "settings.keepTerminals": "Terminali che restano in esecuzione",
  "settings.label.keepTerminals": "Mantieni i terminali in esecuzione quando Tervin si chiude",
  "settings.keepTerminals.hint":
    "Un processo proprio di Tervin li tiene, quindi continuano quando esci, aggiorni o c'è un crash. Parte con Tervin e mai al login. Se nulla si collega per sette giorni, termina con i terminali che contiene.",
  "settings.keepTerminals.next":
    "Si applica al prossimo avvio. Disattivato, i nuovi terminali terminano con Tervin, e quelli già mantenuti restano finché non li fermi.",
  "settings.keepTerminals.needsRestore":
    "Riapri l'ultima sessione è disattivato, quindi nessun riquadro vi tornerebbe.",
  "settings.keepTerminals.none": "Nessun terminale è mantenuto.",
  "settings.keepTerminals.attach": "Qualsiasi altro terminale può mostrarli: tervin attach.",
  "settings.label.attachPrefix": "Tasto prefisso di tervin attach",
  "settings.attachPrefix.hint":
    "Ad esempio ctrl+a. Vuoto, è quello del tuo tmux.conf, e altrimenti Ctrl-b. Un tasto dato con --prefix precede entrambi.",
  "settings.keepTerminals.unnamed": "Terminale",
  "settings.keepTerminals.tab": "scheda {n}",
  "settings.keepTerminals.notShown": "non in questa finestra",
  "settings.keepTerminals.otherVersion":
    "Un'altra versione di Tervin tiene questo, quindi questa versione non può mostrarlo.",
  "settings.keepTerminals.readAgain": "Rileggi",
  "settings.keepTerminals.stop": "Ferma",
  "settings.keepTerminals.stopOne": "Ferma {name}",
  "settings.keepTerminals.stopping": "Arresto…",
  "settings.keepTerminals.sure": "Fermalo con ciò che vi gira",
  "settings.keepTerminals.keep": "Conservalo",
  "settings.shellIntegration.hint":
    "Facoltativo: con essa, ogni comando diventa un Block che porta il suo testo esatto, il codice di uscita, la durata e la directory di lavoro. Tervin aggiunge una riga delimitata e prima fa una copia di backup del file.",
  "settings.orphanBindings.hint":
    "Azioni che questa versione di Tervin non ha: nessuna di esse associa qualcosa ora, e rimuoverne una cambia solo ciò che è salvato.",
  "settings.customBindings.hint":
    "Un'azione su una combinazione o su una sequenza di due combinazioni; il passaggio oltre è offerto solo per le azioni che possono rispondere se sia successo qualcosa.",
  "settings.hotkey.hint":
    "Una sola combinazione, trattenuta dal sistema operativo, che porta Tervin in primo piano e lo mette via di nuovo.",
  "settings.quickHotkey.hint":
    "Una seconda combinazione che apre una shell su un bordo dello schermo, sopra qualsiasi applicazione, e la mette via di nuovo. La finestra del workspace non viene toccata.",
  "settings.renderer.hint":
    "WebGL è ciò che tiene un log di build in streaming al frame rate; il renderer DOM è più lento e ugualmente corretto.",
  "settings.promptEditing.hint":
    "Solo la casella del messaggio; un riquadro di terminale riceve sempre ogni tasto intatto. ⌘⏎ invia in ogni modalità, ⏎ da solo va a capo.",
  "settings.layout.hint": "Dove stanno la barra delle schede e l'esploratore di file.",
  "settings.screenReader.hint":
    "Le righe che il terminale disegna sono replicate in una live region che uno screen reader può leggere; copre solo la griglia.",
  "settings.accessibility.hint":
    "La cornice del workspace porta ruoli e nomi, e il conteggio delle attese è una live region; la griglia del terminale si legge in altro modo, cioè con l'interruttore qui sotto.",
  "settings.graphemes.hint":
    "Ha effetto sui riquadri aperti dopo la modifica. zsh e bash misurano un'emoji composta un carattere alla volta, quindi con questo attivo il cursore può risultare spostato di una o più celle mentre modifichi un comando che ne contiene una.",
  "settings.ligatures.toggle": "Disegna => e != come glifi singoli, dove il carattere li fornisce.",
  "settings.ligatures.hint":
    "Il testo monospaziato proprio di Tervin, e la griglia del terminale con il suo interruttore. La griglia unisce un elenco fisso di sequenze (=> != === -> e simili), quindi una legatura che il tuo carattere ha per altro non viene disegnata.",
  "settings.keyHints.hint":
    "Una riga sopra la barra di stato che nomina le associazioni in vigore, che elenca ciò che ci sta e dice quante ne ha escluse.",
  "settings.audibleBell.hint": "Riproduce un breve tono al volume di uscita del sistema.",
  "settings.visualBell.hint":
    "Segna per un momento il bordo del riquadro, e la scheda quando ha suonato in un riquadro in cui non ti trovi.",
  "settings.editorVim.hint":
    "Nel pannello che si apre dall'albero dei file. Escape esce da una modalità, e in modalità normale chiude il pannello e conserva la modifica. :w è Salva.",
  "settings.guessTyping": "Mostra subito ciò che digiti su un collegamento lento",
  "settings.guessTyping.hint":
    "In un riquadro la cui shell è su un'altra macchina. Le lettere sono sottolineate finché non le ha mostrate. Disegnate solo dopo che si è visto che mostra ciò che digiti, quindi non a una richiesta di password, e non su un collegamento veloce.",
  "settings.commandField": "Modifica i comandi in un campo di testo",
  "settings.commandField.hint":
    "Per zsh e bash su questo Mac. I tasti propri della shell, la modalità vi e i suggerimenti non funzionano in esso.",
  "commandField.label": "Comando per",
  "commandField.placeholder": "Scrivi un comando. Return lo esegue, Shift-Return aggiunge una riga.",
  "commandField.here": "Campo di testo per un comando",
  "commandField.gone": "Il campo di testo è via",
  "commandField.shell": "Modifica nella shell",
  "commandField.sending": "In attesa della tua shell",
  "commandField.history": "Inviato come scritto: {what} non ripete un comando precedente qui.",
  "commandField.unknown":
    "Tervin non può dire se sia stato eseguito. Guarda qui sopra prima di inviarlo di nuovo.",
  "commandField.refused.held":
    "Quel testo contiene un carattere di controllo ({held}), che una shell legge come un tasto. Non è stato inserito nulla.",
  "commandField.refused.control":
    "Questo contiene un carattere di controllo, che una shell legge come un tasto. Nulla è stato eseguito.",
  "commandField.refused.lines":
    "bash esegue ogni riga come un comando a sé, quindi lì non si invia più di una riga. Nulla è stato eseguito.",
  "commandField.refused.lineBreaks":
    "Questo terminale non trasmetterebbe le interruzioni di riga come le hai scritte. Nulla è stato eseguito.",
  "commandField.refused.tooLong":
    "zsh può andare in crash con un comando così lungo. Accorcialo o mettilo in uno script. Nulla è stato eseguito.",
  "commandField.refused.notNow": "La tua shell non è più a un prompt vuoto. Nulla è stato eseguito.",
  "commandField.refused.notEmptied":
    "La tua shell non ha risposto che la sua riga è vuota. Potrebbe essere aperta una ricerca o un'altra modalità della riga. Nulla è stato eseguito.",
  "commandField.refused.changed":
    "La tua shell non ha preso esattamente questa riga: qualcosa di tuo l'ha cambiata, o non è arrivata intera. Guarda qui sopra prima di inviarla di nuovo.",
  "commandField.refused.shellLines":
    "La riga della tua shell accetta una sola riga senza tabulazioni, perché lì un'interruzione di riga è un Return. Non è stato spostato nulla.",
  "commandField.refused.shell":
    "La tua shell non è a un prompt che possa accettarlo. Non è stato spostato nulla.",
  "commandField.never.tmux":
    "Nessun campo di testo in questo riquadro: Tervin non può dire su quale macchina sia un riquadro tmux.",
  "commandField.never.elsewhere": "Nessun campo di testo in questo riquadro: è per una shell su questo Mac.",
  "commandField.never.otherShell":
    "Nessun campo di testo in questo riquadro: richiede zsh o bash su questo Mac, con l'integrazione della shell di Tervin.",
  "commandField.never.keyTaken":
    "Nessun campo di testo in questo riquadro: un'altra associazione di tasti è al posto di quella con cui Tervin consegna una riga, o la modifica della riga è disattivata.",
  "settings.fileAutosave.hint":
    "Nel pannello file, un secondo dopo che smetti di digitare e solo mentre il file è sullo schermo. Un file cambiato su disco, o che non si può scrivere, non viene mai salvato da sé.",
  "settings.formatOnSave.hint":
    "Nel pannello file, dal language server che hai attivato per il progetto, prima di ogni salvataggio. Ha sei secondi. Senza risposta il file viene salvato com'è, e il pannello lo dice.",
  "settings.scrollOnInput.hint":
    "Una pressione riporta la vista alla fine attiva; l'output non trascina mai la vista con sé.",
  "settings.translucency.refused":
    "Rifiutato, non mancante: richiede un'opzione di compilazione che questa build non ha.",
  "settings.translucency.why":
    "Entrambe richiedono una finestra trasparente, che su macOS è un'API privata che Tauri compila per l'intera build dietro macOSPrivateApi. Il sostituto, sfumare il terminale dentro una finestra opaca, mostrerebbe lo sfondo di Tervin, non la scrivania.",
  "settings.terminalFont.hint":
    "I glifi di powerlevel10k e starship richiedono un Nerd Font; senza, i prompt mostrano riquadri.",
  "settings.disclosure.hint":
    "Nessun livello toglie una conferma di sicurezza né cambia cosa un agente è autorizzato a fare.",
  "settings.chrome.hint":
    "Lo stesso layout e gli stessi caratteri su un diverso set di token. La superficie del terminale resta scura in entrambi, quindi i colori di un programma non cambiano.",
  "settings.chrome.systemDeciding": "sta scegliendo il sistema",
  "triggers.project.hint":
    "Committati nel repository in .tervin/triggers.toml e letti da lì. Tervin non scrive .tervin/, quindi sono elencati qui e modificati lì. Corrispondono già all'output di questo progetto, perché la corrispondenza non esegue nulla; ciò che aspetta la risposta su quella directory è il comando che un trigger esegue e il Thread che avvia.",
  "triggers.editing.hint": "Nulla qui è in vigore finché l'insieme non è salvato.",
  "triggers.own.hint":
    "Un'espressione regolare sull'output di ogni riquadro aperto, applicata una riga alla volta. La corrispondenza di per sé non esegue né invia nulla: cosa fa si sceglie per trigger qui sotto.",
  "connections.layouts.hint":
    "Disposizioni di riquadri con nome che puoi riaprire. Un comando salvato viene offerto e Return è tuo, a meno che la disposizione ti chieda qualcosa: allora vedi ogni comando, e Apri li esegue.",
  "connections.wsl.hint": "Distribuzioni di Windows Subsystem for Linux.",
  "connections.multiplexers.hint":
    "Sessioni esistenti. Collegandosi si riusa la sessione invece di avviarne una nuova.",
  "connections.shells.hint":
    "Le tue shell installate. Tervin le esegue come shell di login, quindi prompt, alias e plugin restano intatti.",
  "connections.saved.hint":
    "I tuoi nomi per le connessioni che usi. Il nome è di Tervin: non cambia ~/.ssh/config, e non viene salvato nulla di segreto.",
  "palette.text.hint":
    "Ciò attraverso cui si legge la superficie del terminale quando un programma non nomina alcun colore.",
  "palette.ansi.hint":
    "I programmi scelgono uno slot, non un colore, quindi questi sedici decidono l'aspetto di ls, git e di un framework di prompt.",
  "plan.revision": "proposto {at}",
  "plan.proposedBy.fallback": "L'agente",
  "plan.save": "Salva nel file",
  "plan.save.busy": "Salvataggio…",
  "plan.save.why": "Riscrivi in {path}, sostituendo ciò che l'agente ha scritto",
  "plan.save.unchanged": "Non è stato cambiato ancora nulla",
  "plan.save.done": "Piano salvato in {path}.",
  "plan.save.matches": "Il file corrisponde a questo piano.",
  "plan.save.notYet": "Questo piano non è ancora nel file.",
  "plan.rendered": "Leggilo formattato",
  "plan.rendered.why": "Leggilo impaginato, nella vista markdown di Tervin",
  "plan.pane": "Il riquadro in cui gira",
  "plan.pane.why":
    "Mostra il riquadro in cui questo Thread sta lavorando, e offre la via di ritorno qui. Tervin registra il riquadro per Thread e non per passo, quindi è il riquadro dell'intero piano e non di un passo.",
  "plan.takeSteps": "{n, plural, one {Estrai il suo # passo} other {Estrai i suoi # passi}}",
  "plan.takeSteps.why":
    "{n, plural, one {Trasforma # voce numerata in un passo} other {Trasforma # voci numerate in passi}} che puoi riordinare e saltare. Diventano la tua revisione, non il piano dell'agente.",
  "plan.backToDocument": "Modifica il documento",
  "plan.backToDocument.why": "Torna al piano come documento, con ogni riordino già incluso",
  "plan.onDisk": "Su disco in",
  "plan.document.note":
    "Un documento anziché un elenco di passi: qui non c'è nulla da riordinare o saltare, e il markdown qui sotto è come l'agente l'ha scritto.",
  "plan.document.asWritten": "Come l'agente l'ha scritto",
  "plan.document.asStands": "Il piano com'è ora",
  "plan.steps.label": "Passi",
  "plan.state.observedSuffix": " · osservato",
  "plan.step.skipped": "saltato",
  "plan.step.included": "incluso",
  "plan.step.skip": "Salta",
  "plan.step.include": "Includi",
  "plan.dragHint": "Trascina un passo per riordinare.",
  "plan.refused.staysOnRecord": "e resta nel registro",
  "plan.guidance.ended":
    "Questo Thread è terminato, quindi non si può rimandargli nulla. Il piano si può comunque eseguire: modificalo qui e avvia un nuovo Thread.",
  "plan.guidance.waiting.document":
    "L'agente sta aspettando. Approvalo, o modifica il piano qui sopra e rimanda la revisione.",
  "plan.guidance.waiting.steps":
    "L'agente sta aspettando. Approva, rivedi i passi o passa le consegne dall'intestazione del Thread.",
  "plan.guidance.working": "L'agente è andato oltre questo piano e sta lavorando. Nulla da approvare.",
  "plan.guidance.idle.document":
    "L'agente si è fermato e qui nulla è sotto gate. Modifica il piano qui sopra e rimanda la revisione come prompt.",
  "plan.guidance.idle.steps":
    "L'agente si è fermato e qui nulla è sotto gate. Rivedendo i passi li rimandi come prompt.",
  "plan.sending": "Invio…",
  "plan.approve": "Approva e continua",
  "plan.approve.why": "Dice all'agente di procedere con questo piano",
  "plan.approve.notWaiting": "L'agente ora non sta aspettando una decisione",
  "plan.sendRevision": "Invia piano rivisto",
  "plan.sendRevision.why": "Rimanda il piano riordinato all'agente",
  "plan.sendRevision.nothingEdited": "Prima riordina, modifica o salta un passo",
  "plan.newThread": "Eseguilo in un nuovo Thread",
  "plan.newThread.why":
    "Mette questo piano nella casella come prompt di un nuovo Thread. Nulla viene inviato finché non premi Invia.",
  "plan.newThread.done":
    "Il piano è nella casella, che ora avvia un nuovo Thread. Non è stato ancora inviato nulla.",
  "tasks.title": "Committati in questo repo",
  "tasks.couldNotRead": "Non si è potuto leggere",
  "tasks.sequences.dir": ".tervin/workflows/",
  "tasks.sequences.reading": "Lettura di .tervin/…",
  "tasks.notice.noPane": "Non c'è un riquadro in cui eseguire una sequenza.",
  "tasks.state.runsNothing": "elencata, non esegue nulla",
  "tasks.state.consented": "acconsentita",
  "tasks.state.stale": "obsoleta, byte cambiati",
  "tasks.state.notEnabled": "elencata, non abilitata",
  "tasks.notEnabled.stale":
    "La .tervin/ di questo progetto è cambiata da quando è stata abilitata, quindi nulla in essa si può avviare finché non è stata riletta.",
  "tasks.notEnabled.unasked":
    "La .tervin/ di questo progetto non è abilitata, quindi nulla in essa si può avviare finché non sono state lette le righe di comando.",
  "tasks.openDirectory": "Apri directory del progetto",
  "tasks.openInWorkflows": "Aprila in Workflow",
  "tasks.fillInWorkflows": "Compilali in Workflow",
  "tasks.run": "Esegui",
  "tasks.cancel": "Annulla",
  "tasks.unused.keys":
    "{keys} {n, plural, one {è una chiave} other {sono chiavi}} su cui questa build non agisce",
  "tasks.unused.arguments":
    "{names} {n, plural, one {è dichiarato} other {sono dichiarati}} e non usato da alcun comando",
  "tasks.unused.adoptedByNothing": ". Letto ed elencato, e non adottato da nulla.",
  "tasks.detail.reading": "Lettura dei comandi che questa sequenza invierebbe…",
  "tasks.detail.unfilled":
    "{names} {n, plural, one {non ha} other {non hanno}} alcun valore né un valore predefinito dichiarato, quindi questa sequenza non si può avviare da qui.",
  "tasks.step.notClassified": "non classificato",
  "tasks.run.inFlight": "“{name}” non è terminato.",
  "tasks.run.unfilled": "Questa sequenza ha valori senza valore predefinito.",
  "tasks.run.unread": "I comandi che questa sequenza invierebbe non sono stati letti.",
  "tasks.run.unobserved": "Questo riquadro non può dichiarare cosa abbia fatto un passo.",
  "tasks.consent.noCommandLine":
    "Questo file non porta alcuna riga di comando: nulla da eseguire, nulla a cui acconsentire.",
  "tasks.consent.stale":
    "La .tervin/ di questo progetto è cambiata dopo il tuo consenso. Leggi le nuove righe e acconsenti di nuovo: Apri directory del progetto, qui sopra.",
  "tasks.consent.unasked":
    "La .tervin/ di questo progetto non è stata abilitata, quindi qui nulla si può avviare. Apri directory del progetto, qui sopra.",
  "tasks.consent.notRead":
    "Le righe qui sopra sono quelle proprie del file. Cosa questa sequenza invierebbe non è stato letto, quindi Esegui non viene offerto.",
  "tasks.consent.inFlight": "Non verrà inviato nulla finché “{name}” è ancora in corso.",
  "tasks.consent.hole":
    "Un valore senza predefinito resta nel comando come buco, quindi questa sequenza non si può avviare da qui.",
  "tasks.consent.unreadable":
    "Non è stato possibile leggere le righe che questa sequenza invierebbe, quindi non se ne può avviare nulla. Le righe qui sopra sono quelle proprie del file.",
  "tasks.consent.reading": "I comandi vengono letti. Nulla si può avviare prima che siano sullo schermo.",
  "tasks.consent.unobserved":
    "Una sequenza si ferma al primo passo che non riesce, e il riquadro con il focus non può dichiarare cosa abbia fatto un passo, quindi non gli viene inviato nulla.",
  "tasks.consent.ready":
    "Queste sono le righe proprie del file, buchi compresi. Ognuna viene sottoposta a Tervin Rules, digitata al prompt del riquadro con il focus e inviata, e l'esecuzione si ferma al primo passo che non riesce.",
  "tasks.triggers.reading": "Lettura dei tuoi trigger…",
  "tasks.triggers.inForce": "{n} in vigore",
  "tasks.trigger.fromProject": "da .tervin/",
  "tasks.trigger.fromProject.why":
    "Committato in .tervin/triggers.toml di questo progetto. Tervin legge quella directory e non la scrive mai, quindi questo non è modificabile qui né nelle Impostazioni.",
  "tasks.trigger.neverMatched": "Nessuna corrispondenza da quando si è aperta questa finestra",
  "tasks.trigger.lastMatched": "Ultima corrispondenza alle {at}",
  "tasks.background.count": "{n} in questa sessione",
  "tasks.background.running": "{n} in esecuzione",
  "tasks.reindex.why": "Sostituisce l'indice che il completamento di @path e la ricerca file leggono.",
  "tasks.reindex.failed": "Non è stato possibile ricostruire l'indice dei file: {error}",
  "impact.dependents":
    "{n, plural, one {# punto dipende} other {# punti dipendono}} da {what}, entro tre passaggi.",
  "impact.dependents.atLeast":
    "Almeno {n, plural, one {# punto dipende} other {# punti dipendono}} da {what}.",
  "impact.dependents.inferred":
    "{n, plural, one {# punto può} other {# punti possono}} dipendere da {what}, alcuni trovati per corrispondenza di nome.",
  "impact.dependents.none": "Non ha trovato nulla che dipenda da {what}.",
  "impact.tests": "{n, plural, one {# test lo esegue} other {# test lo eseguono}}.",
  "impact.tests.atLeast": "Almeno {n, plural, one {# test lo esegue} other {# test lo eseguono}}.",
  "impact.tests.inferred":
    "{n, plural, one {# test può} other {# test possono}} eseguirlo, alcuni trovati per corrispondenza di nome.",
  "impact.tests.none": "Non ha trovato alcun test che lo esegua.",
  "impact.what.file": "questo file",
  "impact.what.one": "{name}",
  "impact.what.more": "{name} e altri {n}",
  "impact.read.none_seen": "Proofmesh, leggendo il commit {commit}:",
  "impact.read.other_file":
    "Proofmesh, leggendo il commit {commit}, ha letto un'altra versione di questo file rispetto a quella in modifica:",
  "impact.read.not_compared":
    "Proofmesh, leggendo il commit {commit}; Tervin non ha potuto capire se abbia letto questo file com'è in modifica:",
  "impact.list.dependents": "Dipende da esso",
  "thread.event.claim": "controllo Proofmesh dell'agente: {verdict}",
  "recipe.read": "Leggi la ricetta",
  "recipe.reading": "Lettura della ricetta dal tuo Proofmesh…",
  "recipe.lead":
    "L'agente l'ha preparata perché Proofmesh la esegua una volta, in una copia dei file dello snapshot. Approvarla vincola tutto:",
  "recipe.expires": "Proofmesh la tiene fino alle {at}.",
  "recipe.state": "Proofmesh dice che questa ricetta è {state}, quindi qui non si può approvare.",
  "recipe.run": "Approva ed esegui",
  "recipe.running": "Approvazione ed esecuzione…",
  "recipe.asYou":
    "Entrambi i comandi sono tuoi: per ognuno si chiede a Tervin Rules, e ognuno è una tua riga nel Ledger.",
  "recipe.unsandboxed":
    "Tervin lo esegue senza container: Proofmesh ne limita allora solo il tempo e l'output. Il comando gira come un semplice processo su questo Mac, con i tuoi file e la rete, qualunque cosa dica il binding.",
  "review.deletion.used":
    "Proofmesh, leggendo il commit {commit}: {n, plural, one {# punto usa} other {# punti usano}} {name}, che questo elimina:",
  "review.deletion.used_unnamed":
    "Proofmesh, leggendo il commit {commit}: qualcosa usa {name}, che questo elimina, anche se non nomina alcun punto: {why}",
  "review.deletion.unused":
    "Proofmesh, leggendo il commit {commit}: nulla di ciò che vede usa {name}, che questo elimina.",
  "review.deletion.unknown":
    "Proofmesh, leggendo il commit {commit}, non ha potuto capire se qualcosa usi {name}, che questo elimina.",
  "impact.list.tests": "Test che lo eseguono",
  "impact.list.more": "e altri {n}",
  "impact.list.inferred": "(per corrispondenza di nome)",
  "impact.list.limits": "Cosa dice di non poter vedere",
  "impact.mainCheckout":
    "Proofmesh legge il checkout principale del progetto, mai il worktree proprio di un agente, e può aver letto modifiche che nessuno ha committato; è stato confrontato solo questo file. Non cambia nulla di ciò che Tervin Rules decidono.",
  "unknot.map": "secondo unknot {version} al {commit}",
  "unknot.noCommit": "commit sconosciuto",
  "unknot.stale": "obsoleta: mappa a {mapped}, HEAD a {head}; `unknot map` la aggiorna",
  "unknot.reaches": "Raggiunge, secondo la mappa di Unknot",
  "unknot.reading": "lettura della mappa di Unknot",
  "unknot.outside": "La mappa di Unknot non ha alcun nodo in questo percorso.",
  "unknot.importer": "importato da {id}",
  "unknot.importers": "importato da {n} moduli",
  "unknot.hub": "rango hub {rank} dei primi {listed} per fan-in di {edge_type}",
  "unknot.cut": "{n} mostrati, tagliato dal limite di Unknot",
  "unknot.confidence": "confidenza {value}",
  "unknot.mcp":
    "dentro un run Unknot, i server MCP fuori da mcp.allowed_servers di Unknot sono negati dagli hook di Unknot",
  "unknot.verdict":
    "L'approvazione delle modifiche di Unknot è separata: `unknot approve {slice} --role <role> --as <you>` in un riquadro in cui digiti tu; questa slice è {state} secondo unknot",
  "unknot.override": "Approva nonostante Unknot",
  "unknot.bundle.ledger": "La prima lettura registra il rapporto di Unknot nel Ledger.",
  "unknot.bundle.read": "Leggi il bundle di prove di Unknot",
  "unknot.bundle.title": "Bundle di prove di Unknot",
  "unknot.bundle.broker": "verificato dal broker di Unknot",
  "unknot.bundle.human": "umano",
  "unknot.bundle.diff": "diff.patch",
  "unknot.bundle.uncertainties": "uncertainties.md",
  "unknot.bundle.recovery": "recovery.md",
  "unknot.architecture": "Architettura, secondo Unknot",
  "unknot.hubs": "Hub per fan-in di {type}",
  "unknot.cycleLink": " → ",
  "unknot.cycles": "Cicli",
  "unknot.cycleCut": "Unknot ha accorciato questo elenco di cicli.",
  "unknot.none": "Nessuno dichiarato",
  "unknot.diagnose": "Esegui unknot diagnose (registra un run in .unknot/)",
  "unknot.ran": "Ultima diagnosi alle {time}",
  "unknot.finding": "{id} · {kind} · {risk} · priorità {priority}, {source}",
  "unknot.unknown": "sconosciuto",
  "unknot.explain": "Spiega",
  "unknot.noAnswer": "non può rispondere",
  "unknot.alternatives": "Alternative",
  "unknot.accept": "unknot accept {id} --rationale \"\"",
  "unknot.fill": "Riempi un riquadro con {command}",
  "unknot.slice": "{state} secondo unknot",
  "unknot.campaign": "Pianifica da una campagna Unknot",
  "unknot.campaigns": "Campagne",
  "unknot.write": "Scrivi il file Spec",
  "unknot.file": "Registra {n, plural, one {# Task proposto} other {# Task proposti}}",
  "unknot.filed": "Piano registrato",
  "unknot.replayed": "Questo piano era già registrato. I suoi Task sono sulla Board.",
  "unknot.created": "{n, plural, one {# Task registrato} other {# Task registrati}} sulla Board.",
  "unknot.diagnosing": "Esecuzione di unknot diagnose e registrazione di un run in .unknot/…",
  "unknot.bundle.reading": "Lettura del bundle di prove di Unknot…",
  "unknot.specs.loading": "Lettura dei file Spec del progetto…",
  "unknot.specs.busy": "In attesa che finisca l'operazione Spec in corso.",
  "approvalCard.heading": "L'agente è in attesa di approvazione",
  "approvalCard.headingObserved": "Azione dell'agente osservata",
  "approvalCard.stages": "Come {agent} ha diviso il comando",
  "approvalCard.stage.incomplete": "(non per intero)",
  "approvalCard.stage.resolution": "{agent} lo contrassegna:",
  "approvalCard.stage.prefix": "{agent} suggerisce di consentire sempre:",
  "approvalCard.stage.noRule": ". Tervin non scrive alcuna regola simile.",
  "approvalCard.waited": "{agent} · in attesa da {age}",
  "approvalCard.age.now": "meno di 1 min",
  "approvalCard.age.minutes": "{n} min",
  "approvalCard.age.hours": "{n} h",
  "approvalCard.command": "Comando che {agent} vuole eseguire",
  "approvalCard.commandObserved": "Comando eseguito da {agent}",
  "approvalCard.why": "Perché è stato segnalato",
  "approvalCard.rule": "Corrisponde alla tua regola {rule}.",
  "approvalCard.where": "Dove",
  "approvalCard.host": "Su {host}",
  "approvalCard.more": "Altre risposte",
  "approvalCard.position": "Richiesta {n} di {total} in questo riquadro",
  "approvalCard.recorded": "La tua risposta è registrata nella Cronologia.",
  "approvalCard.paused": "{agent} è in pausa finché non rispondi.",
  "tokenLimit.title": "Limite di token",
  "tokenLimit.field": "Token",
  "tokenLimit.hint":
    "A questo numero di token l'agente del Task si ferma e chiede a te. Si conta ogni token dichiarato dal suo runtime, anche quelli in cache, e un agente che non ne dichiara non viene mai fermato. Lascia vuoto per nessun limite.",
  "tokenLimit.notANumber": "Un numero intero sopra zero, come 50.000.",
  "tokenLimit.save": "Salva",
  "tokenLimit.raise": "Alza il limite",
  "tokenLimit.raise.above": "Impostalo sopra i {used} già usati.",
  "tokenLimit.stop": "Ferma l'agente",
  "tokenLimit.stop.reason": "Fermato al limite di token del suo Task.",
  "tokenLimit.card": "{used} di {limit} token usati",
  "tokenLimit.card.none": "Limite {limit} token, nessuno dichiarato",
  "approvalCard.keysHeld": "La digitazione in questo riquadro è trattenuta finché non rispondi.",
  "paneHead.split": "Dividi riquadro",
  "paneHead.close": "Chiudi riquadro",
  "paneHead.broadcast": "Trasmissione",
  "paneHead.broadcast.why":
    "I tasti digitati in un riquadro membro vanno a ogni membro. Un riquadro escluso quando è stata attivata, o aperto dopo, non ne fa parte, né un riquadro di un'altra scheda a meno che tu non l'abbia aggiunto.",
  "paneHead.keyPrefix": "{chord} in attesa",
  "paneHead.keyPrefix.why":
    "{chord} inizia una sequenza di tasti. Escape la annulla. Un tasto che non ne fa parte va al riquadro, dopo i tasti trattenuti qui.",
  "paneHead.focused": "con focus",
  "paneHead.zoomed": "Ingrandito · {n} nascosti",
  "paneHead.zoomed.waiting": "{n} in attesa",
  "paneHead.zoomed.why":
    "Questo riquadro riempie la sua scheda. {n, plural, one {L'altro riquadro è} other {Gli altri # riquadri sono}} nascosti e continuano a girare; Ingrandisci riquadro di nuovo li mostra.",
  "paneHead.rename": "Fai doppio clic per rinominare questo riquadro.",
  "paneHead.runsIn.python": "py {name}",
  "paneHead.runsIn.python.why":
    "L'ambiente Python che la shell di questo riquadro ha dichiarato al suo ultimo prompt.",
  "paneHead.runsIn.node": "node {name}",
  "paneHead.runsIn.node.why":
    "La versione nella cartella del node che la shell di questo riquadro avvierebbe. Tervin non lo ha eseguito.",
  "paneHead.runsIn.kube": "k8s {name}",
  "paneHead.runsIn.kube.why":
    "Il contesto corrente nel file che la shell di questo riquadro dà a kubectl, letto all'ultimo prompt di qualsiasi riquadro. Una modifica fatta fuori da Tervin compare al successivo, e --context su un comando la sovrascrive.",
  "paneHead.runsIn.none":
    "La shell del riquadro con il focus non ha dichiarato alcun ambiente Python, alcuna versione di Node leggibile da Tervin né un contesto Kubernetes.",
  "paneHead.branchOutside":
    "Non viene disegnato alcun branch: questa directory è fuori dal progetto aperto, e Tervin legge git solo al suo interno.",
  "glyph.running": "In esecuzione",
  "glyph.waitingApproval": "In attesa di approvazione",
  "glyph.waitingAnswer": "In attesa di risposta",
  "glyph.observed": "Osservato",
  "glyph.queued": "In coda",
  "glyph.merging": "Unione in corso",
  "glyph.finished": "Finito",
  "glyph.failed": "Fallito",
  "glyph.stopped": "Fermato",
  "glyph.exit": "uscita {code}",
  "glyph.done": "Fatto",
  "glyph.cancelled": "Annullato",
  "glyph.notReviewed": "Non rivisto",
  "glyph.accepted": "Accettato",
  "glyph.found": "Trovato",
  "glyph.notFound": "Non trovato",
  "glyph.couldNotCheck": "Impossibile controllare",
  "card.feed": "Comandi finiti",
  "card.copy": "Copia output",
  "card.checkpoint.title":
    "Checkpoint {sha}, preso subito dopo che questo comando è finito: questa copia del repo com'era allora. Lo apre in Review, dove si può ripristinare.",
  "card.copied": "Copiato l'output di {command}",
  "card.copiedCommands": "{n, plural, one {Copiato # comando} other {Copiati # comandi}}",
  "card.copiedOutputs": "Copiato l'output di {n} comandi",
  "card.copiedBoth":
    "{n, plural, one {Copiato # comando e il suo output} other {Copiati # comandi e il loro output}}",
  "card.copyEmpty": "Non c'è output da copiare, quindi non è stato copiato nulla.",
  "card.copyRefused": "Gli appunti hanno rifiutato il testo, quindi non è stato copiato nulla.",
  "card.menu": "Azioni per {command}",
  "card.menu.footer":
    "Rimetti digita il comando al prompt di questo riquadro. Nessun Return viene inviato con esso; valgono le associazioni di tasti della tua shell.",
  "card.menu.copyCommand": "Copia comando",
  "card.menu.copyBoth": "Copia comando e output",
  "card.menu.bookmark": "Aggiungi ai segnalibri",
  "card.menu.unbookmark": "Rimuovi segnalibro",
  "card.menu.put": "Rimetti al prompt",
  "card.menu.putSudo": "Rimetti con sudo",
  "card.menu.find": "Trova in questo output",
  "card.menu.filter": "Mostra solo le righe corrispondenti",
  "card.filter.name": "Cerca nell'output di {command}",
  "card.filter.query": "Testo da cercare",
  "card.filter.regex": "Espressione regolare",
  "card.filter.case": "Maiuscole e minuscole",
  "card.filter.invert": "Inverti",
  "card.filter.invert.name": "Righe che non corrispondono",
  "card.filter.only": "Solo corrispondenti",
  "card.filter.context": "Righe attorno",
  "card.filter.prev": "Riga corrispondente precedente",
  "card.filter.next": "Riga corrispondente successiva",
  "card.filter.clear": "Cancella",
  "card.filter.reading": "Lettura dell'output salvato",
  "card.filter.searching": "Ricerca",
  "card.filter.invalid": "Non è ancora un'espressione regolare completa",
  "card.filter.aside": "Si mostra ogni riga mentre la ricerca del riquadro è su questo comando.",
  "card.filter.stopped":
    "Questo modello è stato eseguito per 2 secondi ed è stato fermato. Si mostra ogni riga.",
  "card.filter.failed": "Non è stato possibile cercare nell'output: {detail}",
  "card.filter.count":
    "{n, plural, one {# riga corrisponde} other {# righe corrispondono}} su {total}, {hidden} nascoste",
  "card.filter.at": "Corrispondenza {at}:",
  "card.filter.unread":
    "{n, plural, one {La prima riga non è stata letta} other {Le prime # righe non sono state lette}}, quindi non è contata.",
  "card.filter.more":
    "{n, plural, one {Mostra # altra riga corrispondente} other {Mostra altre # righe corrispondenti}}",
  "card.filter.window":
    "Sono disegnate le righe da {from} a {to} di {total}. Passa a una corrispondenza per vedere le altre.",
  "card.menu.save": "Salva in un file…",
  "card.menu.agent": "Allega a un prompt per l'agente",
  "card.menu.select": "Seleziona",
};

export const READ: LanguageFile["READ"] = {};
