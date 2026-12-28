import type { LanguageFile } from "../language";

export const LINES: LanguageFile["LINES"] = {
  // App.tsx
  "app.terminal": "Terminal",
  "app.board": "Board",
  "app.agents": "Agents",
  "app.review": "Review",
  "app.history": "Geschiedenis",
  "app.graph": "Graph",
  "app.usage": "Gebruik",
  "app.diagnostics": "Diagnose",
  "app.settings": "Instellingen",
  "app.thisShellEnds": "Deze shell stopt:",
  "app.theseShellsEnd": "Deze shells stoppen:",
  "app.cancel": "Annuleren",
  "app.closePane": "Paneel sluiten",
  "app.replaceTab": "Tab vervangen",
  "app.repository": "Repository",
  "app.connections": "Verbindingen",
  "app.close": "Sluiten",
  "app.finishedInAPaneYou": "{command} is klaar ({status}) in een paneel waar je niet naar kijkt",
  "app.andMore": ", en nog {others}",
  "app.changeSetsToReview": "{n, plural, one {# wijzigingenset} other {# wijzigingensets}} om na te kijken",
  "app.commandsStillRunningOldest": "{n} opdrachten lopen nog, de oudste: {masked}",
  "app.stillRunning": "Loopt nog: {masked}",
  "app.aPaneInThisTab": "Een paneel in deze tab is gestopt",
  "app.expandGroup": "Groep uitklappen",
  "app.collapseGroup": "Groep inklappen",
  "app.tabs": "· {members} tabs",
  "app.groupName": "Naam van de groep",
  "app.tabName": "Naam van de tab",
  "app.colour": "Kleur: {colour}",
  "app.renamed": "{shown} · hernoemd",
  "app.named": "benoemd",
  "app.close2": "{shown} sluiten",
  "app.closeTab": "Tab sluiten",
  "app.ownsTheGridNotRecording": "heeft het hele scherm: er wordt niets vastgelegd",
  "app.notFormingRuns": "geen runs",
  "app.recordingRunsNotDrawingThem": "runs worden vastgelegd, niet getekend",
  "app.recordingEveryLine": "elke regel wordt vastgelegd",
  "app.moreForAllOfThem": "nog {dropped} · {referenceChord} voor allemaal",
  "app.moreInSettingsUnderKeyboard": "nog {dropped} in Instellingen, onder Toetsenbord",
  "app.hide": "Verbergen",
  "app.cacheRead": "uit cache gelezen",
  "app.cacheWrite": "naar cache geschreven",
  "app.theProgramNamedSelectionNot":
    "Het programma noemde selectie “{selection}”, niet het klembord; macOS heeft maar één klembord, dus als je dit toestaat wordt daar geschreven.",
  "app.aProgramOnAskedTo": "Een programma op {where} vroeg om {bytes} bytes naar het klembord te schrijven.",
  "app.alwaysAllowFrom": "Altijd toestaan vanaf {where}",
  "app.deny": "Weigeren",
  "app.allow": "Toestaan",
  "app.aShell": "een shell",
  "app.thisPane": "dit paneel",
  "app.newTab": "Nieuwe tab",
  "app.newPane": "Nieuw paneel",
  "app.newWindow": "Nieuw venster",
  "app.noTabToGoTo": "Er is geen tab {arg} om heen te gaan; de strook heeft er {n}.",
  "app.theTurnWasNotInterrupted": "De beurt is niet onderbroken en loopt dus nog: {reason}",
  "app.openAProject": "Een project openen",
  "app.noProject": "geen project",

  // components/ApprovalSheet.tsx
  "approvalSheet.thisLineHoldsCharactersThat":
    "Deze regel bevat tekens die niets tekenen en is dus niet precies wat hij lijkt: {unseenIn}.",
  "approvalSheet.whoAsked": "Wie het vroeg",
  "approvalSheet.itReaches": "Het bereikt",
  "approvalSheet.stoppable": "Te stoppen",
  "approvalSheet.afterwards": "Achteraf",
  "approvalSheet.tervinCannotUndoItYour":
    "Tervin kan het niet ongedaan maken. Je antwoord gaat naar het auditlog, in Instellingen onder Rules.",
  "approvalSheet.workingDirectory": "Werkmap",
  "approvalSheet.host": "Host",
  "approvalSheet.whateverYouChooseGoesTo":
    "Wat je ook kiest, het gaat als jouw beslissing naar het auditlog, en Instellingen noemt wat niet kon worden weggeschreven. Als je dit toestaat, sta je precies deze actie toe en geen andere: een ja op",
  "approvalSheet.isNeverAYesTo": "is nooit een ja op",
  "approvalSheet.tervinDidNotWorkThis":
    "Tervin heeft dit niet uitgezocht: dit verzoek is geen opdrachtregel.",
  "approvalSheet.tervinCouldNotTellThe":
    "Tervin kon het niet zeggen. De regel bestaat uit substituties, dus waar hij naar wijst wordt pas bij het uitvoeren bepaald.",
  "approvalSheet.nothingThisBuildCouldName": "Niets in de regel dat deze build kon benoemen.",
  "approvalSheet.pathsOutsideTheCopyOf": "Paden buiten de kopie van de repo die deze Thread kreeg.",
  "approvalSheet.pathsInsideTheCopyOf": "Paden binnen de kopie van de repo die deze Thread kreeg.",

  // components/BlocksPanel.tsx
  "blocksPanel.running": "Loopt",
  "blocksPanel.commands": "{n} opdrachten",
  "blocksPanel.noBlocksMatchThisFilter":
    "Geen Blocks passen bij dit filter. Maak het zoekveld hierboven leeg of zet de knoppen ernaast uit; elk daarvan kan deze lijst leeg houden.",
  "blocksPanel.noBlocksYet": "Nog geen Blocks.",
  "blocksPanel.newTabInTheCommand": "Nieuwe tab in het opdrachtenpalet",
  "blocksPanel.opensAShellAndEach":
    "opent een shell, en elke opdracht die je daarin uitvoert wordt een Block. Dat vraagt shell-integratie: Instellingen → Shell-integratie toont de ene regel die ze toevoegt.",
  "blocksPanel.failing": "{failed} mislukt",
  "blocksPanel.passed": "{passed} geslaagd",
  "blocksPanel.runByAnAgentNot": "Uitgevoerd door een agent, niet getypt in een paneel",
  "blocksPanel.agent": "agent",
  "blocksPanel.portsMentionedInOutput": "Poorten die in de uitvoer genoemd worden",
  "blocksPanel.exit": "exit {exitCode}",
  "blocksPanel.removeBookmark": "Bladwijzer verwijderen",
  "blocksPanel.bookmark": "Bladwijzer maken",
  "blocksPanel.bookmarked": "Bladwijzer gemaakt",
  "blocksPanel.copyCommand": "Opdracht kopiëren",
  "blocksPanel.copyOutput": "Uitvoer kopiëren",
  "blocksPanel.typeThisCommandAtThe":
    "Typ deze opdracht bij de prompt van het paneel in focus, zonder Return",
  "blocksPanel.noPaneIsFocusedSo": "Geen paneel heeft de focus, dus er is geen plek voor de opdracht.",
  "blocksPanel.theFocusedPaneHasNo":
    "Het paneel in focus heeft geen shell die dit venster kan bereiken, dus er is niets getypt.",
  "blocksPanel.reRun": "Opnieuw uitvoeren",
  "blocksPanel.note": "Notitie",
  "blocksPanel.addANoteSearchableIn": "Voeg een notitie toe. Te vinden in Geschiedenis.",
  "blocksPanel.line": "regel {first}",
  "blocksPanel.linesTo": "regels {first} tot en met {last}",
  "blocksPanel.line2": "Regel {n}",
  "blocksPanel.clickALineNumberTo":
    "Klik op een regelnummer om er een aantekening bij te maken. Shift-klik op een tweede om een bereik te kiezen.",
  "blocksPanel.annotate": "Aantekening bij {describeRange}",
  "blocksPanel.annotation": "Aantekening",
  "blocksPanel.whatThisShows": "Wat dit laat zien",
  "blocksPanel.save": "Bewaren",
  "blocksPanel.cancel": "Annuleren",
  "blocksPanel.keptAgainstTheseLinesOf":
    "Bewaard bij deze regels van de opgeslagen uitvoer van dit Block, dus na een herstart staat het er nog, en in Geschiedenis is het te vinden op wat er staat.",
  "blocksPanel.theFullOutputCouldNot":
    "De volledige uitvoer kon niet gelezen worden: {unreadable}. Regelnummers worden daarover geteld, dus hierboven staat het opgeslagen voorbeeld en is er niets om een aantekening bij te maken.",
  "blocksPanel.thisOutputIsLinesThe":
    "Deze uitvoer is {n} regels lang. De regelnummers worden tot {aNNOTATABLELINES} getekend, dus een aantekening bij een deel ervan kan hier niet.",
  "blocksPanel.annotationsPointingPastTheEnd": "Aantekeningen voorbij het einde van deze uitvoer",
  "blocksPanel.annotationsOnThisBlock": "Aantekeningen bij dit Block",
  "blocksPanel.trigger": "Trigger",
  "blocksPanel.removeTheAnnotationOn": "De aantekening bij {where} verwijderen",
  "blocksPanel.remove": "Verwijderen",
  "blocksPanel.theProgramReportsDoneBy": "Het programma meldt {percent}% klaar, naar eigen telling",
  "blocksPanel.theProgramReportsItsOperation": "Het programma meldt dat zijn bewerking mislukt is",
  "blocksPanel.theProgramReportsItsOperation2":
    "Het programma meldt dat zijn bewerking op {percent}% mislukt is",
  "blocksPanel.theProgramReportsItIs": "Het programma meldt dat het gepauzeerd is",
  "blocksPanel.theProgramReportsItIs2": "Het programma meldt dat het op {percent}% gepauzeerd is",
  "blocksPanel.theProgramReportsActivityAnd":
    "Het programma meldt dat het bezig is en noemde geen hoeveelheid, dus er is geen percentage te tonen",

  // components/CodeBlock.tsx
  "codeBlock.thisFenceIsNotClosed":
    "Dit codeblok is in het bestand niet afgesloten, dus alles erna wordt als code getoond.",

  // components/CodeEditor.tsx

  // components/CommandHistory.tsx
  "commandHistory.moreLines": "{n, plural, one {… nog # regel} other {… nog # regels}}",
  "commandHistory.thereIsNoPaneTo": "Er is geen paneel om een opdracht naartoe te sturen.",
  "commandHistory.theFocusedPaneHasNo":
    "Het paneel in focus heeft geen shell die dit venster kan bereiken, dus er is niets getypt.",
  "commandHistory.commandHistory": "Opdrachtgeschiedenis",
  "commandHistory.searchEveryCommandYouHave": "Zoek in elke opdracht die je hebt uitgevoerd",
  "commandHistory.searchCommandHistory": "Zoeken in de opdrachtgeschiedenis",
  "commandHistory.noCommandYouRanIn":
    "Geen opdracht die je in {project} uitvoerde past bij “{query}”. Zet hieronder “Alleen {project2}” uit om in elk project te zoeken.",
  "commandHistory.noCommandYouHaveRun": "Geen opdracht die je hebt uitgevoerd past bij “{query}”.",
  "commandHistory.commandsAppearHereAsYou":
    "Opdrachten verschijnen hier zodra je ze uitvoert, uit elk paneel en project.",
  "commandHistory.closeBelow": "Sluiten hieronder",
  "commandHistory.returnsToThePane": "brengt je terug naar het paneel.",
  "commandHistory.commandHistoryResults": "Resultaten uit de opdrachtgeschiedenis",
  "commandHistory.thisFailedTheLastTime": "Dit mislukte de laatste keer dat je het uitvoerde",
  "commandHistory.failedLastTime": "vorige keer mislukt",
  "commandHistory.runs": "{uses} keer uitgevoerd",
  "commandHistory.enterFillsThePromptWith":
    "Enter zet de opdracht als getypte tekst bij de prompt. Er wordt geen Return meegestuurd; de toetsinstellingen van je shell gelden.",
  "commandHistory.onlyCommandsRunIn": "Alleen opdrachten die in {project} zijn uitgevoerd",
  "commandHistory.only": "Alleen {project}",
  "commandHistory.close": "Sluiten",

  // components/CommandPalette.tsx
  "commandPalette.waitingOnYou": "Wacht op jou",
  "commandPalette.goTo": "Ga naar",
  "commandPalette.terminal": "Terminal",
  "commandPalette.show": "Tonen",
  "commandPalette.approve": "{needs} goedkeuren",
  "commandPalette.answer": "Beantwoorden: {needs}",
  "commandPalette.answer2": "{agent} antwoorden: {needs}",
  "commandPalette.sleepyMode": "Sleepy Mode",
  "commandPalette.couldNotStartSleepyMode": "Sleepy Mode kon niet starten.",
  "commandPalette.openPreview": "Voorbeeld openen",
  "commandPalette.enterAPortAHost":
    "Geef een poort, een host met poort, of een volledig localhost-adres. Return opent de pagina op deze machine in een eigen venster, dat niets bewaart als het sluit.",
  "commandPalette.openInternetPage": "Internetpagina openen",
  "commandPalette.enterASitesHttpsAddress":
    "Geef het https-adres van een site. Return opent het in een venster van jezelf: Tervin laat geen agent het openen, lezen of besturen. Het bewaart niets als het sluit.",
  "commandPalette.openPreviewInASplit": "Voorbeeld openen in een splitsing",
  "commandPalette.enterAPortAHost2":
    "Geef een poort, een host met poort, of een volledig localhost-adres. Return opent de pagina op deze machine in een paneel naast dat in focus. Het bewaart geen cookies.",
  "commandPalette.openInternetPageInA": "Internetpagina openen in een splitsing",
  "commandPalette.enterASitesHttpsAddress2":
    "Geef het https-adres van een site. Return opent het in een paneel naast dat in focus: Tervin laat geen agent het openen, lezen of besturen. Cookies en het adres worden niet bewaard.",
  "commandPalette.tokenUseForThisPane": "Tokenverbruik van dit paneel",
  "commandPalette.hasReportedTokens": "{title} heeft {tokens} tokens gemeld.",
  "commandPalette.noAgentInTheFocused": "Geen agent in het paneel in focus heeft tokenverbruik gemeld.",
  "commandPalette.costReportedInThisWindow": "Gemelde kosten in dit venster",
  "commandPalette.noAgentInThisWindow":
    "Geen agent in dit venster heeft kosten gemeld. De meeste runtimes melden tokens en geen prijs.",
  "commandPalette.reportedByAgentsInThis":
    "{cost} gemeld door {n, plural, one {# agent} other {# agents}} in dit venster.",
  "commandPalette.machineLoad": "Belasting van de machine",
  "commandPalette.memory": "Geheugen",
  "commandPalette.tervinCouldNotAskThis": "Tervin kon deze machine niet naar haar belasting vragen: {reason}",
  "commandPalette.toolVersions": "Versies van tools",
  "commandPalette.tervinCouldNotAskThis2":
    "Tervin kon deze machine niet vragen welke versies zijn geïnstalleerd: {reason}",
  "commandPalette.whatThisPaneRunsIn": "Waarin dit paneel draait",
  "commandPalette.tervinCouldNotAskWhat": "Tervin kon niet vragen waarin dit paneel draait: {reason}",
  "commandPalette.newTab": "Nieuwe tab",
  "commandPalette.newPane": "Nieuw paneel",
  "commandPalette.newThread": "Nieuwe Thread",
  "commandPalette.openThread": "Thread openen, {title}",
  "commandPalette.newPane2": "Nieuw paneel · {name}",
  "commandPalette.defaultForNewPanes": "standaard voor nieuwe panelen",
  "commandPalette.commandHistory": "Opdrachtgeschiedenis",
  "commandPalette.savedCommands": "Opgeslagen opdrachten",
  "commandPalette.projectDirectoryTervin": "Projectmap: .tervin/",
  "commandPalette.thisProjectHasNone": "dit project heeft er geen",
  "commandPalette.enabled": "ingeschakeld",
  "commandPalette.foundNotEnabled": "gevonden · niet ingeschakeld",
  "commandPalette.inTervin": "{workspaceDir} in .tervin/",
  "commandPalette.notEnabled": "· niet ingeschakeld",
  "commandPalette.readingOnly": "· alleen lezen",
  "commandPalette.jumpToADirectory": "Naar een map springen",
  "commandPalette.openADifferentProject": "Een ander project openen",
  "commandPalette.untilTheFocusedPaneMoves": "tot het paneel in focus het verplaatst",
  "commandPalette.findInTerminal": "Zoeken in de terminal",
  "commandPalette.splitRight": "Naar rechts splitsen",
  "commandPalette.splitDown": "Naar beneden splitsen",
  "commandPalette.undoLayoutChange": "Wijziging van de indeling ongedaan maken",
  "commandPalette.redoLayoutChange": "Wijziging van de indeling opnieuw doen",
  "commandPalette.zoomPane": "Paneel vergroten",
  "commandPalette.hideTheContextInspector": "De contextinspector verbergen",
  "commandPalette.showTheContextInspector": "De contextinspector tonen",
  "commandPalette.arrangePanes": "Panelen schikken: {label}",
  "commandPalette.movePaneToTab": "Paneel naar tab verplaatsen: {tabDisplayTitle}",
  "commandPalette.swapPaneWithNext": "Paneel wisselen met het volgende",
  "commandPalette.detachPaneToNewTab": "Paneel losmaken naar een nieuwe tab",
  "commandPalette.goTo2": "Ga naar {label}",
  "commandPalette.historyCommandsRunsAndDecisions": "Geschiedenis: opdrachten, runs en beslissingen",
  "commandPalette.requestsTervinMade": "Verzoeken die Tervin deed",
  "commandPalette.inDiagnostics": "in Diagnose",
  "commandPalette.specs": "Specs",
  "commandPalette.onTheBoard": "op het Board",
  "commandPalette.runs": "Runs",
  "commandPalette.inHistory": "in Geschiedenis",
  "commandPalette.commitGraph": "Commitgrafiek",
  "commandPalette.inReview": "in Review",
  "commandPalette.commitAndPush": "Committen en pushen",
  "commandPalette.compareWithABranchOr": "Vergelijken met een branch of commit",
  "commandPalette.openAPullRequestFrom": "Een pull request openen vanaf een branch",
  "commandPalette.blameAFile": "Blame van een bestand",
  "commandPalette.stashes": "Stashes",
  "commandPalette.rebaseABranch": "Een branch rebasen",
  "commandPalette.checkpoints": "Checkpoints",
  "commandPalette.launchpad": "Launchpad",
  "commandPalette.decisionsTheLedger": "Beslissingen, het Ledger",
  "commandPalette.promptHistory": "Promptgeschiedenis",
  "commandPalette.checkTheLedgersSeal": "Het zegel van het Ledger controleren",
  "commandPalette.inHistoryDecisions": "in Geschiedenis, Beslissingen",
  "commandPalette.hideTheThreadsColumn": "De kolom Threads verbergen",
  "commandPalette.showTheThreadsColumn": "De kolom Threads tonen",
  "commandPalette.hideThePinnedAgentsPanel": "Het vastgezette zijpaneel Agents verbergen",
  "commandPalette.showThePinnedAgentsPanel": "Het vastgezette zijpaneel Agents tonen",
  "commandPalette.hideTheRepositoryBesideReview": "De repository naast Review verbergen",
  "commandPalette.showTheRepositoryBesideReview": "De repository naast Review tonen",
  "commandPalette.branchUpstreamAndAnyRebase": "branch, upstream en een lopende rebase of merge",
  "commandPalette.hideTheAgentGraphDock": "Het dock met de agentgrafiek verbergen",
  "commandPalette.showTheAgentGraphDock": "Het dock met de agentgrafiek tonen",
  "commandPalette.showTheCodeMap": "De codekaart tonen",
  "commandPalette.theGraphSurfacesCodeView": "de weergave Code van Graph",
  "commandPalette.collapseTheSidebarToIcons": "De zijbalk inklappen tot pictogrammen",
  "commandPalette.expandTheSidebar": "De zijbalk uitklappen",
  "commandPalette.inAWindow1000pxOr": "in een venster van 1000px of breder",
  "commandPalette.hideTheKeyboardHints": "De toetshints verbergen",
  "commandPalette.showTheKeyboardHints": "De toetshints tonen",
  "commandPalette.quickTerminalItsChordIn": "Quick terminal: de toetscombinatie, in Instellingen",
  "commandPalette.triggersInSettings": "Triggers, in Instellingen",
  "commandPalette.terminalPalettesAndTheirEditor":
    "Kleurenpaletten voor de terminal en hun editor, in Instellingen",
  "commandPalette.renameTab": "Tab hernoemen",
  "commandPalette.thisTabTakesTheName":
    "Deze tab krijgt de naam en houdt hem, hoe het programma erin zich ook noemt. Return hernoemt; Escape sluit zonder te hernoemen. Om de naam terug te geven aan het paneel, hernoem je de tab in de strook en laat je het veld leeg.",
  "commandPalette.newNameForThisTab": "Nieuwe naam voor deze tab",
  "commandPalette.renamePane": "Paneel hernoemen",
  "commandPalette.inTheWellsHeader": "in de kop van de terminal",
  "commandPalette.replaceThisTabWith": "Deze tab vervangen door {name}",
  "commandPalette.saveThisTabAsA": "Deze tab als indeling bewaren",
  "commandPalette.theTabsAndPanesOf":
    "De tabs en panelen van deze tab, bewaard onder een naam. Return bewaart; Escape sluit zonder te bewaren.",
  "commandPalette.nameForThisLayout": "Naam voor deze indeling",
  "commandPalette.keyboardReference": "Toetsenoverzicht",
  "commandPalette.welcomeToTervin": "Welkom bij Tervin",
  "commandPalette.openSettings": "Instellingen openen",
  "commandPalette.rebuildTheFileIndex": "De bestandsindex opnieuw opbouwen",
  "commandPalette.agent": "Agent: {name}",
  "commandPalette.noRunnableCells": "geen uitvoerbare cellen",
  "commandPalette.actsOnTheFocusedPane": "“{label}” werkt op het paneel in focus, en dat is er niet.",
  "commandPalette.nothingInThisWindowAnswers": "Niets in dit venster beantwoordt “{label}”.",
  "commandPalette.commandOrSearch": "Opdracht of zoekterm",
  "commandPalette.nothingIsSentWhileThe": "Er wordt niets verstuurd zolang het veld leeg is.",
  "commandPalette.nothingMatchesAndThereIs":
    "Niets past bij “{query}”, en er is geen paneel in focus om het in te zetten.",
  "commandPalette.nothingMatchesReturnTypesIt":
    "Niets past bij “{query}”. Return typt het bij de prompt van het paneel in focus. Er wordt geen Return meegestuurd; de toetsinstellingen van je shell gelden.",
  "commandPalette.thePaletteCoversWhatIs":
    "Het palet omvat wat op jou wacht, acties en hun toetscombinaties, onderdelen, indelingen, opstellingen, tabs, achtergrondtaken, agentprofielen, de workflows, notebooks en elk bestand van dit project, opdrachtgeschiedenis, aliassen, branches, de laatste {rECENTCOMMITS} commits, SSH-hosts en opgeslagen verbindingen. Er zijn geen helpartikelen: het toetsenoverzicht is het enige document dat Tervin meelevert.",
  "commandPalette.namesTervinInItsMessage": "{shortSha} · noemt Tervin in het bericht",

  // components/CompletionMenu.tsx
  "completionMenu.shellCompletions": "Aanvullingen van de shell",
  "completionMenu.askingYourShell": "Je shell wordt gevraagd…",
  "completionMenu.of": "{n} van {n2}",
  "completionMenu.noCompletionsCameFromYour": "Je shell gaf geen aanvullingen, dus voerde Tervin",
  "completionMenu.andReadItsFlagsYou":
    "uit en las de vlaggen. Dat heb je in Instellingen aangezet. Bij het vragen is niets naar de prompt gestuurd.",
  "completionMenu.yourOwnShellsCompletionAnswered":
    "De aanvulling van je eigen shell antwoordde, in de map van dit paneel; bij het vragen is niets naar de prompt gestuurd. Tervin levert geen aanvullingen mee.",
  "completionMenu.toMoveToInsertAccepting":
    "↑↓ om te bewegen, ↵ om in te voegen. Als je er een kiest, worden de ontbrekende tekens bij de prompt getypt. Er wordt geen Return meegestuurd; de toetsinstellingen van je shell gelden.",
  "completionMenu.close": "Sluiten",
  "completionMenu.tervinRules": "Tervin Rules",
  "completionMenu.commands": "{n} opdrachten",
  "completionMenu.wholeLine": "hele regel",
  "completionMenu.tervinRulesCouldNotRead": "Tervin Rules kon deze regel niet lezen: {failed}",
  "completionMenu.aliasExpanded": "Alias uitgeschreven",
  "completionMenu.tervinRulesFoundNoCommand": "Tervin Rules vond in deze regel geen opdracht om in te delen.",
  "completionMenu.tervinRulesGatesWhatAn":
    "Tervin Rules toetst vooraf wat een agent wil uitvoeren. Dit wordt niet getoetst: Return stuurt de regel naar je shell. Deze niveaus zijn wat de indeling leest, geen beslissing die iemand erover heeft genomen.",
  "completionMenu.aLowGitCommandKeeps":
    "Een git-opdracht met niveau laag behoudt de geschiedenis op de remote, je wijzigingen in gevolgde bestanden en de commits die de reflog kan terughalen, met jouw git-configuratie. Ze kan nog steeds genegeerde of niet-gevolgde bestanden overschrijven, een versie vervangen die alleen gestaged is, een toegepaste stash verwijderen, en commits laten vallen die alleen een lopende bewerking vasthoudt.",
  "completionMenu.tervinDoesNotCompleteIn":
    "Tervin vult niet aan in een paneel dat tmux draait. Tab van de shell zelf doet dat wel.",
  "completionMenu.tervinCannotReadThisPanes":
    "Tervin kan de opdrachtregel van dit paneel niet lezen, dus er is niets aan te vullen. De shell-integratie is er niet geladen, wat gebruikelijk is voor een paneel geopend op",
  "completionMenu.orOnAShellTervin":
    "of op een shell waarin Tervin niets mocht laden. Een opdracht over meer dan één rij leest op dezelfde manier.",
  "completionMenu.nothingIsTypedAtThe":
    "Er is niets getypt bij de prompt. Typ een deel van een opdracht en druk opnieuw.",
  "completionMenu.tervinCouldNotCompleteThis": "Tervin kon deze regel niet aanvullen: {reason}",
  "completionMenu.yourShellWasAskedAnd": "Je shell is gevraagd en bood niets aan voor deze regel.",

  // components/ConnectionsPanel.tsx
  "connectionsPanel.here": "Hier",
  "connectionsPanel.addAConnectionRenameIt":
    "Een verbinding toevoegen, hernoemen, vergeten. Dit is de editor.",
  "connectionsPanel.whileWorking": "Tijdens het werk",
  "connectionsPanel.opensTheSameListsTo":
    "opent dezelfde lijsten om uit te kiezen. Er is één van elke lijst, dus wat hier verandert staat daar zonder herstart.",
  "connectionsPanel.lookingForShellsHostsSessions": "Zoekt naar shells, hosts, sessies en apparaten…",
  "connectionsPanel.rename": "Hernoemen",
  "connectionsPanel.forget": "Vergeten",
  "connectionsPanel.noneYet": "Nog geen.",
  "connectionsPanel.name": "een naam geven",
  "connectionsPanel.onAnyConnectionBelowSaves":
    "bij een verbinding hieronder bewaart die hier onder een eigen naam.",
  "connectionsPanel.noShellWasFoundOn": "Er is op deze machine geen shell gevonden.",
  "connectionsPanel.rescan": "Opnieuw zoeken",
  "connectionsPanel.belowLooksAgainIfIt":
    "hieronder kijkt nog eens; vindt dat er nog steeds geen, dan heeft Tervin niets om een paneel mee te openen.",
  "connectionsPanel.readFromSshConfigTervin":
    "Gelezen uit ~/.ssh/config. Tervin start je eigen ssh, dus tussenhosts en agent forwarding werken zoals ingesteld.{sftp}",
  "connectionsPanel.jumpsVia": "Springt via {proxyJump}",
  "connectionsPanel.via": "via {proxyJump}",
  "connectionsPanel.uses": "Gebruikt {identityFile}",
  "connectionsPanel.key": "sleutel",
  "connectionsPanel.commandsRecordedOnInHistory": "Opdrachten vastgelegd op {recordedName}, in Geschiedenis",
  "connectionsPanel.history": "geschiedenis",
  "connectionsPanel.runsMosh": "Voert uit: mosh {alias}",
  "connectionsPanel.noHostsInSshConfig": "Geen hosts in ~/.ssh/config. Een",
  "connectionsPanel.stanzaWithA": "-blok met een",
  "connectionsPanel.underItAppearsHereTervin":
    "eronder verschijnt hier; Tervin leest dat bestand en schrijft het nooit, dus voeg er daar een toe en",
  "connectionsPanel.below": "hieronder.",
  "connectionsPanel.attached": "gekoppeld",
  "connectionsPanel.attachAsTabs": "Koppelen als tabs",
  "connectionsPanel.detach": "Loskoppelen",
  "connectionsPanel.defaultDistribution": "standaarddistributie",
  "connectionsPanel.secretsAreNeverShownTervin":
    "Geheimen worden nooit getoond. Tervin legt vast welk identiteitsbestand een host noemt, nooit de inhoud.",
  "connectionsPanel.noneYetAnArrangementIs":
    "Nog geen. Een opstelling is de tabs en panelen waarin je zit, bewaard onder een naam, en niets wat hier openstaat kan heropend worden.",
  "connectionsPanel.saveThisArrangement": "Deze opstelling bewaren",
  "connectionsPanel.belowRecordsTheTabsAnd":
    "hieronder legt de tabs en panelen vast waarin je zit, en opent ze de volgende keer op dezelfde manier.",
  "connectionsPanel.nothingOpenHereCanBe":
    "Niets wat hier openstaat kan heropend worden, dus er valt niets te bewaren. Een paneel waarin een agent draait is niet te herstarten; de Thread ervan staat in Geschiedenis.",
  "connectionsPanel.canBeSaved": "{describeArrangement} kan bewaard worden.",
  "connectionsPanel.launch": "Starten",
  "connectionsPanel.save": "Bewaren",
  "connectionsPanel.cancel": "Annuleren",
  "connectionsPanel.commandFor": "Opdracht voor {title}",
  "connectionsPanel.aCommandSavedHereIs":
    "Een opdracht die hier bewaard is, wordt bij de prompt van dat paneel getypt als de opstelling opent, met de cursor erachter. Tervin verstuurt haar niet.",
  "connectionsPanel.in": "{p} in {t}",
  "connectionsPanel.runs": "Voert uit: {preview}",
  "connectionsPanel.startsIn": "Begint in",
  "connectionsPanel.thisSessionStartsWhereverThe":
    "Deze sessie begint waar de andere kant je neerzet, dus Tervin stelt er geen map voor in.",
  "connectionsPanel.sshIsRunningPidStop":
    "ssh draait (pid {pid}). Stoppen beëindigt dat proces; de forwards gaan mee.",
  "connectionsPanel.stopsTheSshProcessCarrying": "Stopt het ssh-proces dat de forwards van {alias} draagt",
  "connectionsPanel.stop": "Stoppen",
  "connectionsPanel.runsSshNOExitonforwardfailure": "Voert uit: ssh -N -o ExitOnForwardFailure=yes {alias}",
  "connectionsPanel.startForwards": "Forwards starten",
  "connectionsPanel.aMultiplexedConnectionToIs": "Er staat al een gedeelde verbinding met {alias} open",
  "connectionsPanel.connected": "verbonden",
  "connectionsPanel.msToConnect": "{connectMs} ms om te verbinden",
  "connectionsPanel.refused": "geweigerd",
  "connectionsPanel.noAnswer": "geen antwoord",
  "connectionsPanel.unknownName": "onbekende naam",
  "connectionsPanel.notCheckable": "niet te controleren",
  "connectionsPanel.someBlocks": "sommige Blocks",
  "connectionsPanel.blocksUnverified": "Blocks niet nagegaan",
  "connectionsPanel.noBlocks": "geen Blocks",
  "connectionsPanel.isNotInTheAgent":
    "{path} zit niet in de agent, dus bij het verbinden wordt om de wachtwoordzin gevraagd. Voeg hem toe met: ssh-add --apple-use-keychain {path2}",
  "connectionsPanel.keyNotLoaded": "sleutel niet geladen",
  "connectionsPanel.keyNotCheckable": "sleutel niet te controleren",

  // components/ContextInspector.tsx
  "contextInspector.exit": "exit {exitCode}",
  "contextInspector.failing": "{failed} mislukt",
  "contextInspector.passed": "{passed} geslaagd",
  "contextInspector.theInspectorFollowsTheThread":
    "De inspector volgt de Thread in focus. Start er een onder Agents of kies er daar een, en hij verschijnt hier.",
  "contextInspector.nothingHasHappenedOnThis":
    "Er is op deze Thread nog niets gebeurd. Elk bestand dat hij leest, elke opdracht die hij uitvoert en elke toestemming die hij vraagt wordt hier getekend zodra het gebeurt.",
  "contextInspector.noThreadInFocusSo": "Geen Thread in focus, dus er is geen activiteit te tonen.",
  "contextInspector.theSurfaceSwitcherAbove": "De onderdelenlijst hierboven",
  "contextInspector.opensAgentsWhereAThread": "opent Agents, waar een Thread begint.",

  // components/DescribeCommand.tsx
  "describeCommand.thereIsNoPaneTo": "Er is geen paneel om een opdracht naartoe te sturen.",
  "describeCommand.theFocusedPaneHasNo":
    "Het paneel in focus heeft geen shell die dit venster kan bereiken, dus er is niets getypt.",
  "describeCommand.describeACommand": "Een opdracht beschrijven",
  "describeCommand.describeWhatTheCommandShould": "Beschrijf wat de opdracht moet doen",
  "describeCommand.lookingForModelEndpoints": "Zoekt naar model-endpoints.",
  "describeCommand.tervinCouldNotFindOut":
    "Tervin kon niet achterhalen welke endpoints draaien, dus er kan nog niets gevraagd worden.",
  "describeCommand.lookAgain": "Opnieuw kijken",
  "describeCommand.noModelEndpointIsAnswering":
    "Geen model-endpoint antwoordt, dus er is niemand om iets te vragen en er wordt niets verstuurd. Start een lokale server zoals LM Studio of Ollama, of voeg een endpoint toe in Instellingen, Agents:",
  "describeCommand.settingsInTheCommandPalette": "Instellingen in het opdrachtenpalet",
  "describeCommand.answeredBy": "Beantwoord door",
  "describeCommand.sendsOnlyWhatYouTyped":
    "Stuurt alleen wat je hierboven typte, met een instructie die om één regel vraagt, naar {displayName}, met het eerste model dat het noemt. Agents die kunnen handelen worden hier niet aangeboden. De lijst is gelezen toen dit venster openging.",
  "describeCommand.asking": "{displayName} wordt gevraagd.",
  "describeCommand.didNotGiveALine": "{displayName} gaf geen regel: {reason}",
  "describeCommand.enterAsksEnterFillsThe":
    "Enter vraagt; ⌘Enter zet de regel als getypte tekst bij de prompt. Er wordt geen Return meegestuurd; de toetsinstellingen van je shell gelden.",
  "describeCommand.noModelEndpointAnsweredSo":
    "Geen model-endpoint antwoordde, dus er is niemand om het te vragen.",
  "describeCommand.typeWhatTheCommandShould": "Typ eerst wat de opdracht moet doen.",
  "describeCommand.alreadyAsking": "{displayName} wordt al gevraagd.",
  "describeCommand.ask": "Vragen",
  "describeCommand.thereIsNoLineTo": "Er is nog geen regel om in te vullen: vraag eerst.",
  "describeCommand.fillThePrompt": "Bij de prompt zetten",
  "describeCommand.close": "Sluiten",

  // components/DirectoryJump.tsx
  "directoryJump.thereIsNoPaneTo": "Er is geen paneel om de map van te wijzigen.",
  "directoryJump.jumpToADirectory": "Naar een map springen",
  "directoryJump.everyDirectoryAPaneHas": "Elke map waarin een paneel heeft gezeten",
  "directoryJump.directoryQuery": "Zoeken naar een map",
  "directoryJump.noDirectoryYouHaveVisited": "Geen map die je bezocht past bij “{query}”.",
  "directoryJump.directoriesAppearHereAsYou": "Mappen verschijnen hier zodra je er met cd naartoe gaat.",
  "directoryJump.closeBelow": "Sluiten hieronder",
  "directoryJump.returnsToThePane": "brengt je terug naar het paneel.",
  "directoryJump.directories": "Mappen",
  "directoryJump.thisDirectoryNoLongerExists": "Deze map bestaat niet meer",
  "directoryJump.goneClickToForget": "weg: klik om te vergeten",
  "directoryJump.visits": "{n, plural, one {# bezoek} other {# bezoeken}}",
  "directoryJump.rankedByHowOftenYou":
    "Gerangschikt op hoe vaak en hoe recent je er komt, en dan op wat je typte. Vult",
  "directoryJump.andLeavesTheReturnTo":
    "in en laat de Return aan jou. Er wordt geen Return meegestuurd; de toetsinstellingen van je shell gelden.",
  "directoryJump.close": "Sluiten",

  // components/FileExplorer.tsx
  "fileExplorer.nothingHere": "Hier is niets.",
  "fileExplorer.dotfilesAreHidden": "Puntbestanden zijn verborgen.",
  "fileExplorer.dotfiles": "Puntbestanden",
  "fileExplorer.aboveListsThem": "hierboven toont ze.",
  "fileExplorer.ignoredEntriesMayBeWithheld": "Genegeerde items worden mogelijk weggelaten.",
  "fileExplorer.ignored": "Genegeerd",
  "fileExplorer.newTabInTheCommand": "Nieuwe tab in het opdrachtenpalet",
  "fileExplorer.opensAShellHere": "opent hier een shell.",

  // components/GitPanel.tsx
  "gitPanel.thisProjectIsNotA": "Dit project is geen git-repository.",
  "gitPanel.stageAll": "Alles stagen",
  "gitPanel.unstageAll": "Alles unstagen",
  "gitPanel.tervinNeverCommitsOnYour":
    "Tervin commit nooit namens jou. Review toont precies wat er veranderde, en commit en pusht het als jij erop drukt.",
  "gitPanel.conflicted": "Conflicten",
  "gitPanel.staged": "Gestaged",
  "gitPanel.unstaged": "Niet gestaged",
  "gitPanel.untracked": "Niet gevolgd",
  "gitPanel.detachedHead": "losse HEAD",
  "gitPanel.noBranch": "geen branch",
  "gitPanel.committingNowMeansSomethingDifferent":
    "{operationInProgress}. Nu committen betekent iets anders dan een gewone commit.",

  // components/HostCopy.tsx
  "hostCopy.cancel": "Annuleren",

  // components/KeptShells.tsx
  "keptShells.cancel": "Annuleren",

  // components/KeyReference.tsx
  "keyReference.noActionAndNoChord":
    "Geen actie en geen toetscombinatie past bij “{query}”. Dit noemt de eigen toetsen van Tervin; een toets die de shell beantwoordt hoort daar niet bij.",

  // components/LaunchModal.tsx
  "launchModal.agentProfile": "Agentprofiel",
  "launchModal.agentProfile2": "Agentprofiel{lane}",
  "launchModal.selectAnAgentProfile": "Kies een agentprofiel",
  "launchModal.profiles": "Profielen",
  "launchModal.model": "Model",
  "launchModal.thisRuntimePublishesNoModel":
    "Deze runtime publiceert geen lijst met modellen. De start gebruikt het model van het profiel zelf, of de standaard van de runtime.",
  "launchModal.model2": "Model{lane}",
  "launchModal.selectAModel": "Kies een model",
  "launchModal.models": "Modellen",
  "launchModal.effort": "Effort{lane}",
  "launchModal.selectAnEffort": "Kies een effort",
  "launchModal.efforts": "Efforts",
  "launchModal.conversationalThisRuntimeWritesNo": "Alleen gesprek: deze runtime schrijft geen bestanden.",
  "launchModal.permissionMode": "· permissiemodus {permissionMode}",
  "launchModal.everyCheckHeld": "elke controle klopte",
  "launchModal.observedAtThrough": "{level}, waargenomen om {evidence} via {destination}",
  "launchModal.configuredNotYetObserved": "ingesteld, nog niet waargenomen: {note}",
  "launchModal.configuredNotYetObserved2": "ingesteld, nog niet waargenomen",
  "launchModal.image": "Image",
  "launchModal.docker": "Docker",
  "launchModal.network": "Netwerk",
  "launchModal.agentInTheImage": "Agent in de image",
  "launchModal.whichPrinted": ", die dit afdrukte: {agentInImage}",
  "launchModal.git": "Git",
  "launchModal.gate": "Gate",
  "launchModal.widensReach": "Verruimt het bereik",
  "launchModal.isolationLevel": "Isolatieniveau",
  "launchModal.asTheRulesSay": "zoals de regels zeggen",
  "launchModal.nowRunsIn": "{name} draait nu {levelWord}, in {tier}",
  "launchModal.noRoleIn": "geen Role, in {tier}",
  "launchModal.thePermissionLevelPermissionMode":
    "Het permissieniveau, de permissiemodus, de mounts of de isolatie zijn veranderd nadat dit overzicht getekend werd: {held}. Lees ze opnieuw voordat je start.",
  "launchModal.theLaunchAttemptIsStill": "De startpoging is nog niet terug.",
  "launchModal.waitingForTheLaunchPreview": "Wacht op het startoverzicht.",
  "launchModal.thePromptChangedAfterThis":
    "De prompt is veranderd nadat dit overzicht getekend werd. Lees hem opnieuw voordat je start.",
  "launchModal.theRolesToolsChangedAfter":
    "De tools van de Role zijn veranderd nadat dit overzicht getekend werd. Lees ze opnieuw voordat je start.",
  "launchModal.startArenaRun": "Arena-run starten",
  "launchModal.startAgentRun": "Agent-run starten",
  "launchModal.readPreviewAgain": "Overzicht opnieuw lezen",
  "launchModal.startingTheReviewedLaunchAttempt": "De nagekeken startpoging begint…",
  "launchModal.readingTheLaunchPreview": "Het startoverzicht wordt gelezen…",
  "launchModal.baseBranch": "Basisbranch",
  "launchModal.mainOrAnotherLocalBranch": "main of een andere lokale branch",
  "launchModal.lanes": "Lanes",
  "launchModal.eachLaneIsASeparate":
    "Elke lane is een aparte agent met een eigen quotum, in een eigen checkout, met dezelfde prompt. Je kiest er een in Review; de andere blijven bewaard tot je oordeel.",
  "launchModal.lane": "Lane {letter}",
  "launchModal.lane2": ", lane {letter}",
  "launchModal.roleRecordedOnTheTask": "Role vastgelegd op de Task",
  "launchModal.noRolesAreDefinedIn":
    "In dit project zijn geen roles gedefinieerd, dus deze start legt er geen vast. Instellingen → Geavanceerd → Roles definieert er een.",
  "launchModal.role": "Role",
  "launchModal.selectABaseBranch": "Kies een basisbranch",
  "launchModal.localBranches": "Lokale branches",
  "launchModal.branch": "Branch",
  "launchModal.whereItRuns": "Waar het draait",
  "launchModal.thisMachine2": "Deze machine",
  "launchModal.hostsInYourSshConfig": "Hosts in je ssh-configuratie",
  "launchModal.repositoryPathOn": "Pad van de repository op {alias}",
  "launchModal.nothingIsSentToUntil": "Er gaat niets naar {alias} voordat je op Agent starten drukt.",
  "launchModal.isolation": "Isolatie",
  "launchModal.unavailable": "Niet beschikbaar",
  "launchModal.mounts": "Mounts: {mounts}",
  "launchModal.codeGraph": "Codegraaf",
  "launchModal.giveThisAgentProofmeshsCode":
    "Geef deze agent de codegraaf-tools van Proofmesh (alleen lezen, lokaal)",
  "launchModal.adds": "Voegt toe: {adds}",
  "launchModal.baseCommit": "Basiscommit",
  "launchModal.worktree": "Worktree",
  "launchModal.mounts2": "Mounts",
  "launchModal.none": "Geen",
  "launchModal.writesInTheWorktree": "Schrijft in de worktree",
  "launchModal.costBasis": "Grondslag van de kosten",
  "launchModal.mergeApproval": "Goedkeuring van de merge",
  "launchModal.host": "Host",
  "launchModal.repositoryThere": "Repository daar",
  "launchModal.tmuxSession": "tmux-sessie",
  "launchModal.commandLine": "Opdrachtregel",
  "launchModal.launchOnAHost": "Starten op een host: {note}",
  "launchModal.scriptSentToShOn": "Script dat naar sh op {alias} gaat",
  "launchModal.promptSentToEveryLane": "Prompt die naar elke lane gaat",
  "launchModal.promptSentToTheAgent": "Prompt die naar de agent gaat",
  "launchModal.readTheNewPrompt": "Lees de nieuwe prompt",
  "launchModal.readTheNewTools": "Lees de nieuwe tools",
  "launchModal.readTheNewRestrictions": "Lees de nieuwe beperkingen",
  "launchModal.cancel": "Annuleren",
  "launchModal.launchAgents": "{others} agents starten",
  "launchModal.launchAgent": "Agent starten",

  // components/MarkdownView.tsx
  "markdownView.viewing": "{path} wordt bekeken",
  "markdownView.savedBytesTo": "{bytes} bytes bewaard in {path}. {unformatted}",
  "markdownView.thisFileIsEmpty": "Dit bestand is leeg.",
  "markdownView.switchTo": "Schakel naar",
  "markdownView.edit": "Bewerken",
  "markdownView.toPutTheFirstLine": "om de eerste regel erin te zetten.",
  "markdownView.nothingCanBeAddedTo": "Er kan hier niets aan worden toegevoegd: {notWritable}",
  "markdownView.imageNotLoaded": "[afbeelding niet geladen",

  // components/Notebook.tsx
  "notebook.isStillBeingSavedIt": "{path} wordt nog bewaard. Het opent als dat klaar is.",
  "notebook.wroteBytesTo": "{bytes} bytes geschreven naar {path}.",
  "notebook.noRunsOutputWentInto": "Er ging geen uitvoer van een run in mee.",
  "notebook.whatRunsPrintedIsIn":
    "{n, plural, one {Wat # run afdrukte staat} other {Wat # runs afdrukten staat}} in het bestand.",
  "notebook.recordedRunsAreNamedIn":
    "{n, plural, one {# vastgelegde run wordt erin genoemd zonder uitvoer, omdat deze machine niet heeft wat hij afdrukte.} other {# vastgelegde runs worden erin genoemd zonder uitvoer, omdat deze machine niet heeft wat ze afdrukten.}}",
  "notebook.thereIsNoPaneTo": "Er is geen paneel om een cel in uit te voeren.",
  "notebook.thisCellReadsHereAnd":
    "Deze cel leest hier “{command}” en in het bestand staat nu “{command2}”. Er is niets ingediend. Bewaar dit notebook, of open het opnieuw om te zien wat er in het bestand staat.",
  "notebook.notebooks": "Notebooks",
  "notebook.tervinNotebooksIn": ".tervin/notebooks/ in {projectRoot}",
  "notebook.close": "Sluiten",
  "notebook.isStillBeingSavedSo": "{path} wordt nog bewaard, dus er is geen notebook met die naam gemaakt.",
  "notebook.readingThisProjectsNotebooks": "De notebooks van dit project worden gelezen…",
  "notebook.thisProjectHasNoNotebooks": "Dit project heeft geen notebooks.",
  "notebook.newNotebook": "Nieuw notebook",
  "notebook.belowWritesOneAMarkdown": "hieronder schrijft er een: een markdownbestand in",
  "notebook.committedToTheRepositoryHolding":
    ", gecommit in de repository, met tekst en opdrachtcellen die één voor één worden uitgevoerd.",
  "notebook.commands": "{n, plural, one {# opdracht} other {# opdrachten}}",
  "notebook.runs": "{n, plural, one {# run} other {# runs}}",
  "notebook.recorded": "vastgelegd",
  "notebook.discoveryStoppedAtItsCap":
    "Het zoeken stopte bij zijn grens, dus dit is een deel van wat er staat en niet alles.",
  "notebook.newNotebookName": "Naam van het nieuwe notebook",
  "notebook.typeANameFirst": "Typ eerst een naam.",
  "notebook.thisNotebookHasNotBeen":
    "Dit notebook is nog niet geschreven. Een cel wordt uitgevoerd zoals het bestand haar heeft, dus bewaar het eerst.",
  "notebook.hasNotFinishedTervinFollows": "“{name}” is nog niet klaar. Tervin volgt één reeks tegelijk.",
  "notebook.theFocusedPaneHasNo":
    "In het paneel in focus draait geen shell, dus er is niets om een opdracht aan te geven.",
  "notebook.olderRunReferencesWere":
    "{n, plural, one {# oudere verwijzing naar een run is} other {# oudere verwijzingen naar een run zijn}}",
  "notebook.droppedANotebookKeepsThe":
    "weggelaten: een notebook houdt per cel de laatste paar. De Blocks zelf staan nog in de geschiedenis.",
  "notebook.line": "Regel {line}: {detail}",
  "notebook.thisNotebookIsEmpty": "Dit notebook is leeg.",
  "notebook.edit": "Bewerken",
  "notebook.belowAddsProseAndCommand":
    "hieronder voegt tekst en opdrachtcellen toe; een cel is één opdracht, één voor één uitgevoerd.",
  "notebook.thisNotebookHasNotBeen2":
    "Dit notebook is nog niet geschreven. Een export is van het bestand, dus bewaar het eerst.",
  "notebook.exportToAFile": "Naar een bestand exporteren",
  "notebook.includeWhatEachRunPrinted": "Ook wat elke run afdrukte",
  "notebook.exportWritesTheMarkdownWhere":
    "Exporteren schrijft de markdown waar jij het op deze machine aanwijst. Er wordt nergens iets naartoe gestuurd.",
  "notebook.thisPutsWhatEachRun":
    "Dit zet wat elke run afdrukte in het geëxporteerde bestand. In uitvoer staat vaak een token, een hostnaam of een thuismap; in het gecommitte notebook staat die nooit.",
  "notebook.whatEachRunPrintedStays":
    "Wat elke run afdrukte blijft in de geschiedenis van Blocks en staat niet in het bestand.",
  "notebook.theExportIsTheFile":
    "De export is het bestand op schijf, dus wat hier niet bewaard is staat er niet in.",
  "notebook.notWrittenYetSavingRecords":
    "Nog niet geschreven. Bewaren legt de tekst vast en een verwijzing naar elke run: het Block-id, de exitcode en de tijd. Nooit de uitvoer.",
  "notebook.aCellIsPutTo":
    "Een cel wordt aan Tervin Rules voorgelegd, bij de prompt van het paneel in focus getypt en verstuurd. Wat ze afdrukt blijft in de geschiedenis van Blocks.",
  "notebook.nothingHereDiffersFromThe": "Niets hier verschilt van het bestand.",
  "notebook.saving": "Bewaren…",
  "notebook.save": "Bewaren",
  "notebook.cancel": "Annuleren",
  "notebook.run": "Uitvoeren",
  "notebook.ranJustNow": "Zojuist uitgevoerd: {status}",
  "notebook.exit": "· exit {exitCode}",
  "notebook.notInTheFileUntil": ". Niet in het bestand tot je bewaart.",
  "notebook.recordedHere": "Hier vastgelegd:",
  "notebook.blockIsNotInThis":
    "Block {blockId} staat niet in de geschiedenis van deze machine, dus wat het afdrukte is niet te tonen. De run is misschien op een andere machine gebeurd en met het bestand hier gekomen.",
  "notebook.showAllBytes": "Alle {outputBytes} bytes tonen",
  "notebook.commandCell": "Opdrachtcel",
  "notebook.runsRecorded": "· {n, plural, one {# run} other {# runs}} vastgelegd",
  "notebook.remove": "Verwijderen",
  "notebook.addProse": "Tekst toevoegen",
  "notebook.addCommandCell": "Opdrachtcel toevoegen",
  "notebook.theFileIsMarkdownProse":
    "Het bestand is markdown: tekst wordt als markdown geschreven en elke opdrachtcel is een codeblok dat Tervin als uitvoerbaar markeert. Het blijft leesbaar in elke editor en in een pull request.",

  // components/PaneTree.tsx
  "paneTree.remote": "remote",
  "paneTree.processExitedClosesThisPane": "Proces gestopt. {closeChord} sluit dit paneel.",
  "paneTree.processExited": "Proces gestopt.",
  "paneTree.resizePanes": "Grootte van de panelen wijzigen",

  // components/PartnerSheet.tsx
  "partnerSheet.reported": "{command}: gemeld als {passed}",

  // components/PasteHistory.tsx
  "pasteHistory.thereIsNoPaneTo": "Er is geen paneel om in te plakken.",
  "pasteHistory.pasteHistory": "Plakgeschiedenis",
  "pasteHistory.searchWhatYouCopiedOr": "Zoek in wat je hier kopieerde of plakte",
  "pasteHistory.searchPasteHistory": "Zoeken in de plakgeschiedenis",
  "pasteHistory.pasteHistoryIsSwitchedOff":
    "De plakgeschiedenis staat uit in Instellingen, dus er wordt niets bewaard.",
  "pasteHistory.settingsUnderMoreInThe": "Instellingen, onder Meer in de zijbalk,",
  "pasteHistory.opensTheSettingThatSwitches": "opent de instelling die haar weer aanzet.",
  "pasteHistory.nothingYouCopiedOrPasted": "Niets wat je hier kopieerde of plakte past bij “{query}”.",
  "pasteHistory.whatYouCopyOrPaste":
    "Wat je binnen Tervin kopieert of plakt verschijnt hier. Wat je in een andere app kopieert niet: Tervin kan het systeemklembord niet lezen en houdt het niet in de gaten.",
  "pasteHistory.closeBelow": "Sluiten hieronder",
  "pasteHistory.returnsToThePane": "brengt je terug naar het paneel.",
  "pasteHistory.pasteHistoryEntries": "Items in de plakgeschiedenis",
  "pasteHistory.enterPastesItAtThe":
    "Enter plakt het bij de prompt van het paneel zoals ⌘V dat zou doen. Er wordt geen Return meegestuurd. Alleen in het geheugen bewaard, hooguit {pASTEHISTORYCAP} items, en weg als Tervin stopt.",
  "pasteHistory.forgetEveryEntryNowRather": "Vergeet elk item, nu en niet pas bij het afsluiten",
  "pasteHistory.clear": "Wissen",
  "pasteHistory.close": "Sluiten",

  // components/PathComplete.tsx
  "pathComplete.couldNotCompletePaths": "Paden konden niet aangevuld worden: {error}",
  "pathComplete.noFileMatchesTheIndex":
    "Geen bestand past bij “{query}”. De index loopt door het open project en volgt .gitignore.",
  "pathComplete.typeToSearchTheProjects":
    "Typ om in de bestanden van het project te zoeken. De index loopt door het open project en volgt .gitignore.",
  "pathComplete.fileCompletions": "Bestandsaanvullingen",

  // components/ProjectInstructions.tsx
  "projectInstructions.cursorRules": "Cursor-regels",
  "projectInstructions.copilotInstructions": "Copilot-instructies",
  "projectInstructions.windsurfRules": "Windsurf-regels",
  "projectInstructions.clineRules": "Cline-regels",
  "projectInstructions.aLocalModel": "Een lokaal model",
  "projectInstructions.couldNotReadTheProject": "Het project kon niet gelezen worden: {error}",
  "projectInstructions.lookingForInstructionFiles": "Zoekt naar instructiebestanden…",
  "projectInstructions.instructionsInForce": "Instructies van kracht",
  "projectInstructions.readingAs": "Leest als",
  "projectInstructions.runtimeToReportReadershipFor": "Runtime waarvoor je wilt zien wat er gelezen wordt",
  "projectInstructions.noInstructionFilesHere": "Hier zijn geen instructiebestanden.",
  "projectInstructions.theNestedSearchWasCapped":
    "Het zoeken in submappen is afgekapt; dieper in de boom kunnen er meer zijn. De meeste agents lezen een AGENTS.md in de hoofdmap van het project.",
  "projectInstructions.anAgentsMdYouCommit":
    "Een AGENTS.md die je in de hoofdmap van het project commit wordt door de meeste agents gelezen, ook door Claude Code en Codex; Tervin noemt wat er is en schrijft er niets van.",
  "projectInstructions.personalNotCommitted": "· persoonlijk, niet gecommit",
  "projectInstructions.theNestedSearchWasCapped2":
    "Het zoeken in submappen is afgekapt, dus er kan meer zijn dan dit.",
  "projectInstructions.mcpServers": "MCP-servers",
  "projectInstructions.configuredInOtherToolsFiles":
    "Ingesteld in bestanden van andere tools. Alleen namen: Tervin leest hier geen opdracht of omgeving van een server.",
  "projectInstructions.couldNotBeParsed": "kon niet gelezen worden: {error}",
  "projectInstructions.noServersConfigured": "geen servers ingesteld",
  "projectInstructions.couldBeAdopted": "Kan worden overgenomen",
  "projectInstructions.tervinSuppliesMcpServersTo":
    "Tervin geeft MCP-servers aan ACP-agents, die zelf geen configuratie hebben. Er een kopiëren geeft een agent tools erbij, dus er wordt niets vanzelf overgenomen: kies het bij Instellingen, Agents, MCP-servers voor ACP-agents.",
  "projectInstructions.from": "uit {source}",
  "projectInstructions.tervinAlreadyHasThisName": "· Tervin heeft deze naam al",
  "projectInstructions.ignoredIsPresent": "genegeerd, {beside} is aanwezig",
  "projectInstructions.readAfterWorkspaceTrust": "gelezen nadat je de werkruimte vertrouwt",
  "projectInstructions.inForce": "van kracht",
  "projectInstructions.afterTrust": "na vertrouwen",
  "projectInstructions.thisRuntimeDoesNotRead": "Deze runtime leest dit bestand niet.",
  "projectInstructions.notRead": "niet gelezen",
  "projectInstructions.thisRuntimeReadsNoInstruction":
    "Deze runtime leest geen instructiebestanden, dus Tervin kan de tekst meegeven. Dat gaat niet vanzelf: het verandert wat de agent te horen kreeg.",
  "projectInstructions.tervinCanPassIn": "Tervin kan het meegeven",
  "projectInstructions.tervinHasNoVerifiedEntry":
    "Tervin heeft voor deze runtime geen nagegaan gegeven. Misschien leest hij dit bestand, misschien niet, en raden is erger dan dat zeggen.",
  "projectInstructions.unknown": "onbekend",
  "projectInstructions.claudeCodeHardcodesClaudeMd":
    "Claude Code zoekt altijd naar CLAUDE.md / AGENTS.md (nagegaan in 2.1.352)",
  "projectInstructions.codexReadsAgentsMdAs": "Codex leest AGENTS.md als instructiebestand",
  "projectInstructions.museReadsAgentsMdOr":
    "Muse leest AGENTS.md, of CLAUDE.md waar geen AGENTS.md naast staat, en pas nadat je de werkruimte in Muse vertrouwt (waargenomen in 1.5.5)",
  "projectInstructions.geminiCliReadsGeminiMd": "Gemini CLI leest GEMINI.md als contextbestand",
  "projectInstructions.cursorReadsCursorrulesAndCursor": "Cursor leest .cursorrules en .cursor/rules/",
  "projectInstructions.copilotReadsGithubCopilotInstructions":
    "Copilot leest .github/copilot-instructions.md",
  "projectInstructions.claudeCodeLoadsAgentsMd":
    "Claude Code laadt AGENTS.md alleen uit zichzelf waar het project geen CLAUDE.md of CLAUDE.local.md heeft (sinds 2.1.277; nagegaan in 2.1.352). Een CLAUDE.md die @AGENTS.md importeert, of Claude's instelling instructionFiles, laadt het toch, en Tervin leest geen van beide",
  "projectInstructions.museReadsOneFilePer":
    "Muse leest één bestand per map, en AGENTS.md gaat voor CLAUDE.md (waargenomen in 1.5.5)",
  "projectInstructions.yourHomeDirectorySoEvery": "je thuismap, dus elk project",
  "projectInstructions.projectRoot": "hoofdmap van het project",

  // components/PromptHistory.tsx
  "promptHistory.keptTheLastDaysOf":
    "De laatste {days} dagen agentgeschiedenis zijn bewaard en {n, plural, one {# oudere gebeurtenis is} other {# oudere gebeurtenissen zijn}} verwijderd. Oudere regels in het auditlog worden op de achtergrond verwijderd. Blocks zijn niet aangeraakt.",
  "promptHistory.agentHistoryAndTheAudit": "Agentgeschiedenis en het auditlog blijven voorgoed bewaard.",
  "promptHistory.agentHistoryIsKeptFor":
    "Agentgeschiedenis blijft {days} dagen bewaard, en niets was oud genoeg om te verwijderen. Oudere regels in het auditlog worden op de achtergrond verwijderd.",
  "promptHistory.prompts": "Prompts",
  "promptHistory.searching": "Zoeken…",
  "promptHistory.noMatches": "Niets gevonden",
  "promptHistory.nothingRecordedYet": "Nog niets vastgelegd",
  "promptHistory.results": "{n, plural, one {# resultaat} other {# resultaten}}",
  "promptHistory.searchWhatYouAskedAnd": "Zoek in wat je vroeg en wat agents antwoordden",
  "promptHistory.searchPrompts": "Prompts doorzoeken",
  "promptHistory.nothingMatchesSearchCoversYour":
    "Niets past bij “{query}”. Er wordt gezocht in je prompts en in wat agents antwoordden.",
  "promptHistory.noAgentPromptsRecordedYet": "Nog geen prompts aan agents vastgelegd.",
  "promptHistory.newThreadOnTheAgents": "Nieuwe Thread onder Agents",
  "promptHistory.startsAThreadItsPrompts":
    "start een Thread; de prompts en antwoorden ervan blijven hier bewaard en zijn te doorzoeken.",
  "promptHistory.projectThisWasAskedIn": "Project waarin dit gevraagd werd",
  "promptHistory.copy": "Kopiëren",
  "promptHistory.loadThisPromptIntoThe":
    "Zet deze prompt in het invoerveld van Agents. Hij wordt niet verstuurd.",
  "promptHistory.reuse": "Hergebruiken",
  "promptHistory.openThread": "Thread openen",
  "promptHistory.tervinCouldNotReadHow":
    "Tervin kon niet lezen hoe lang agentgeschiedenis bewaard wordt, dus hieronder is geen periode gemarkeerd. Er wordt niets verwijderd door een instelling die niet te lezen is. {retentionUnread}",
  "promptHistory.keepAgentHistoryFor": "Agentgeschiedenis bewaren",
  "promptHistory.neverDeleteAgentHistoryOr": "Agentgeschiedenis en regels in het auditlog nooit verwijderen",
  "promptHistory.deleteAgentEventsAndAudit":
    "Agentgebeurtenissen en regels in het auditlog ouder dan {days} dagen verwijderen",
  "promptHistory.thisCoversAgentHistorySaved":
    "Dit gaat over agentgeschiedenis, bewaarde uitvoer van panelen en het auditlog. Opdrachten, en de uitvoer in hun Blocks, blijven bewaard.",

  // components/ProofmeshFresh.tsx
  "proofmeshFresh.proofmeshReadingHowCurrentIts":
    "Proofmesh: er wordt gelezen hoe actueel de momentopname is.",
  "proofmeshFresh.stopKeepingItFresh": "Niet meer bijhouden",
  "proofmeshFresh.keepItFresh": "Bijhouden",
  "proofmeshFresh.runs": "Voert uit: {command}",
  "proofmeshFresh.proofmeshSaid": "Proofmesh zei: {last}",

  // components/SavedCommands.tsx
  "savedCommands.thereIsNoPaneTo": "Er is geen paneel om een opdracht naartoe te sturen.",
  "savedCommands.fillIn": "{name} invullen",
  "savedCommands.saveACommand": "Een opdracht bewaren",
  "savedCommands.savedCommands": "Opgeslagen opdrachten",
  "savedCommands.searchSavedCommands": "Zoek in opgeslagen opdrachten",
  "savedCommands.searchSavedCommands2": "Zoeken in opgeslagen opdrachten",
  "savedCommands.nothingSavedMatches": "Geen opgeslagen opdracht past bij “{query}”.",
  "savedCommands.nothingSavedYet": "Nog niets opgeslagen.",
  "savedCommands.belowWritesOneWithThe": "hieronder schrijft er een, met namen voor de delen die veranderen:",
  "savedCommands.toFill": "{n} in te vullen",
  "savedCommands.forgetThisCommand": "Deze opdracht vergeten",
  "savedCommands.forget": "Vergeten",
  "savedCommands.enterFillsThePromptWith":
    "Enter zet de opdracht als getypte tekst bij de prompt. Er wordt geen Return meegestuurd; de toetsinstellingen van je shell gelden.",
  "savedCommands.close": "Sluiten",
  "savedCommands.thisIsWhatWillBe": "Dit wordt er getypt",
  "savedCommands.notFilledInOneWith":
    "{unfilled} niet ingevuld. Een deel met een standaard wordt als die standaard verstuurd; een deel zonder als zijn plaatshouder, zoals geschreven.",
  "savedCommands.itIsTypedIntoThe":
    "Het wordt zonder Return in het paneel getypt; de toetsinstellingen van je shell gelden.",
  "savedCommands.back": "Terug",
  "savedCommands.typeIntoThePane": "In het paneel typen",
  "savedCommands.name": "Naam",
  "savedCommands.commandNameThePartsThat": "Opdracht. Geef de delen die veranderen een naam:",
  "savedCommands.or": "of",
  "savedCommands.whatItDoesOptional": "Wat ze doet (optioneel)",
  "savedCommands.noPartsToFillIn": "Geen delen om in te vullen; ze gaat meteen het paneel in.",
  "savedCommands.youWillBeAskedFor": "Er wordt gevraagd naar: {unique}",
  "savedCommands.save": "Bewaren",

  // components/SavedPrompts.tsx
  "savedPrompts.noPromptIsKeptYet": "Er is nog geen prompt bewaard.",
  "savedPrompts.keepAPrompt": "Een prompt bewaren",
  "savedPrompts.belowWritesOneWithThe": "hieronder schrijft er een, met namen voor de delen die veranderen:",

  // components/SearchOverlay.tsx
  "searchOverlay.n1LongCommand": "1 lange opdracht",
  "searchOverlay.longCommands": "{inPart} lange opdrachten",
  "searchOverlay.searchedInPart": ", {result} deels doorzocht",
  "searchOverlay.noMatch": "niets gevonden{inPart}",
  "searchOverlay.inCommands": "in {commands} opdrachten",
  "searchOverlay.andOnScreen": "{commands} en op het scherm",
  "searchOverlay.regularExpression": "Reguliere expressie",
  "searchOverlay.findInScrollback": "Zoeken in de scrollback",
  "searchOverlay.findInTerminal": "Zoeken in de terminal",
  "searchOverlay.noPane": "geen paneel",
  "searchOverlay.matchCase": "Hoofdlettergevoelig",
  "searchOverlay.wholeWord": "Heel woord",
  "searchOverlay.previousMatch": "Vorige treffer",
  "searchOverlay.previous": "Vorige (⇧⏎)",
  "searchOverlay.nextMatch": "Volgende treffer",
  "searchOverlay.next": "Volgende (⏎)",
  "searchOverlay.closeFindInTerminal": "Zoeken in de terminal sluiten",
  "searchOverlay.closeEsc": "Sluiten (Esc)",

  // components/TerminalPane.tsx
  "terminalPane.onTheAlternateScreen": "op het alternatieve scherm",
  "terminalPane.aPaneWasReattachedIts": "Een paneel is opnieuw gekoppeld{boundary}; de sessie loopt nog.",
  "terminalPane.notEverythingCameBack": "Niet alles kwam terug: {missing}.",
  "terminalPane.blocksResumeAtItsShells":
    "Blocks gaan verder bij de volgende prompt van de shell; een opdracht die al liep wordt niet vastgelegd.",
  "terminalPane.aCommandStartedInThis":
    "Een opdracht begon in dit paneel zonder markering van het einde van de prompt ervoor. Blocks worden nog vastgelegd; de terminal kan ze niet tekenen en de regel die je typt is niet te lezen.",
  "terminalPane.aPromptWasDrawnHere":
    "Hier werd een prompt getekend en er volgde uitvoer zonder markering van het einde van de prompt of van een opdracht ertussen. Niets in dit paneel wordt als Block vastgelegd.",
  "terminalPane.theShellAtThisPrompt":
    "De shell bij deze prompt markeert zijn opdrachten, maar de markeringen dragen niet de handtekening van dit paneel, dus Tervin legt ze niet vast. Open een nieuw paneel op deze machine voor Blocks.",
  "terminalPane.thisShellPrintedTheSecret":
    "Deze shell drukte het geheim af waarmee hij zijn markeringen ondertekent, dus Tervin legt hier niets meer vast. Open een nieuw paneel voor Blocks.",
  "terminalPane.sshConfigResolvesTo": "`~/.ssh/config` maakt van {target} {configuredTarget}.",
  "terminalPane.blocksAreNotFormingIn":
    "Er ontstaan geen Blocks in dit paneel: `{command}` loopt en van daarbinnen kwamen geen promptmarkeringen aan.{resolved}",
  "terminalPane.thisPaneHasNoTerminal":
    "Dit paneel heeft nog geen terminal, dus er is niets om hints bij te tonen.",
  "terminalPane.hintModeIsNotAvailable":
    "Hints zijn niet beschikbaar zolang een programma het hele scherm gebruikt: de labels kunnen daar niet getekend worden.",
  "terminalPane.noLinkPathOrHash": "Er staat geen link, pad of hash op het scherm in dit paneel.",
  "terminalPane.thisPaneHasNoTerminal2":
    "Dit paneel heeft nog geen terminal, dus er is geen scrollback om door te lopen.",
  "terminalPane.viModeScrollbackIsNot":
    "Scrollback met vi-toetsen is niet beschikbaar zolang een programma het hele scherm gebruikt: het alternatieve scherm houdt geen scrollback bij.",
  "terminalPane.theseRowsWereNotCaptured": "deze rijen zijn niet vastgelegd",
  "terminalPane.thisShell": "deze shell",
  "terminalPane.commandsInThisPaneWill":
    "Opdrachten in dit paneel worden niet als Blocks vastgelegd: Tervin heeft geen shell-hook voor {shell}.",
  "terminalPane.lostTheConnectionToThe":
    "De verbinding met de paneelsupervisor is weg: {reason} Elk paneel dat hij vasthield zegt dat en biedt aan om opnieuw naar zijn sessie te zoeken; niets is als gestopt gemeld, want er is niets waargenomen dat stopte.",
  "terminalPane.interactiveSession": "interactieve sessie",
  "terminalPane.localPty": "lokale pty",
  "terminalPane.tmuxCcOverSsh": "tmux -CC via ssh",
  "terminalPane.on": "op {host}: {cwd}",
  "terminalPane.alternateScreen": "alternatief scherm",
  "terminalPane.aProgramIsPaintingThe":
    "Een programma tekent het hele scherm; er wordt niets vastgelegd zolang het dat vasthoudt.",
  "terminalPane.sessionEnded": "sessie beëindigd",
  "terminalPane.theProcessExitedNothingIs":
    "Het proces is gestopt; er wordt niets vastgelegd tot een nieuwe sessie begint.",
  "terminalPane.noSessionYet": "nog geen sessie",
  "terminalPane.tervinAskedForASession": "Tervin vroeg hier om een sessie en heeft nog geen antwoord.",
  "terminalPane.notRecordingCommands": "opdrachten worden niet vastgelegd",
  "terminalPane.somePromptMarks": "sommige promptmarkeringen",
  "terminalPane.shellIntegrationOn": "shell-integratie aan",
  "terminalPane.tervinsHookIsLoadedHere":
    "De hook van Tervin is hier geladen, dus elke opdracht die hij meldt wordt een run.",
  "terminalPane.running": "{running} lopen",
  "terminalPane.thisPaneReachesBeyondThis":
    "Dit paneel reikt voorbij deze machine. Tervin heeft de verbinding niet gestart en kan haar dus niet noemen.",
  "terminalPane.isRunningInThisPane":
    "{runtimeId} draait in dit paneel. Dit opent wat Tervin ervan heeft vastgelegd, “{title}”.",
  "terminalPane.noBranch": "geen branch",
  "terminalPane.readingInputItDoesNot":
    "Leest invoer zonder die te tonen: scherm niet bewaard, uitzending opgehouden, geplakte tekst niet bewaard",
  "terminalPane.searchScrollback": "Scrollback doorzoeken",
  "terminalPane.noMatchFor": "Niets gevonden voor “{missed}”",
  "terminalPane.hjklMoveWBWords":
    "hjkl bewegen · w b woorden · gg G uiteinden · / zoeken · n volgende · v V selecteren · y kopiëren · Esc weg",
  "terminalPane.finishedCommands": "· {finished} voltooide opdrachten",
  "terminalPane.recordingIsPausedThisProgram":
    "Vastleggen is gepauzeerd: dit programma heeft het hele scherm",
  "terminalPane.nothingIsInterceptedWhileThis":
    "Er wordt niets onderschept zolang dit er staat, en de lijst met runs komt terug als het weggaat.",
  "terminalPane.jumpToBottom": "Naar beneden springen, {distance}",
  "terminalPane.jumpToBottom2": "Naar beneden springen",
  "terminalPane.connecting": "Verbinden",
  "terminalPane.disconnected": "Verbinding verbroken",
  "terminalPane.reconnect": "Opnieuw verbinden",
  "terminalPane.controlModeEnded": "Control mode beëindigd",
  "terminalPane.nothingAboveIsUpdating": "{reason} Hierboven wordt niets bijgewerkt. {ended}",
  "terminalPane.connections": "Verbindingen",
  "terminalPane.startingANewSession": "Er begint een nieuwe sessie",
  "terminalPane.supervisorUnreachable": "Supervisor onbereikbaar",
  "terminalPane.whateverWasRunningHereIs":
    "Wat hier liep wordt niet hervat, en loopt misschien nog waar dit venster het niet kan zien.",
  "terminalPane.nothingAboveIsUpdatingThe":
    "{reason} Hierboven wordt niets bijgewerkt. De sessie loopt misschien nog waar dit venster haar niet kan zien, dus er wordt niets als gestopt gemeld. Opnieuw koppelen vraagt een supervisor ernaar",
  "terminalPane.startsAFreshShell": "start een nieuwe shell",
  "terminalPane.runs": "voert {hostCommand} uit",
  "terminalPane.newSessionLeavingWhateverWas":
    "; Nieuwe sessie {hostCommand}, en laat wat er liep waar het is.",
  "terminalPane.reattach": "Opnieuw koppelen",
  "terminalPane.newSession": "Nieuwe sessie",
  "terminalPane.tervinNoLongerHasThe":
    "Tervin heeft de opdracht die de host bereikte niet meer en kan dus niet opnieuw verbinden. Open de host opnieuw vanuit Verbindingen.",
  "terminalPane.ended": "{command} is beëindigd.",
  "terminalPane.exitedWithStatus": "{command} is gestopt met status {exitCode}.",
  "terminalPane.reconnectRunsItAgain": "{ended} Opnieuw verbinden voert het nog eens uit: {nEWSESSION}",
  "terminalPane.runningAgain": "{command} wordt nog eens uitgevoerd: {nEWSESSION}",
  "terminalPane.aNewShellOnThe":
    "een nieuwe shell op de host, onder de uitvoer hierboven. De verbinding met de vorige is beëindigd, en niets hierboven wordt hersteld.",
  "terminalPane.copy": "Kopiëren",
  "terminalPane.nothingSelected": "niets geselecteerd",
  "terminalPane.paste": "Plakken",
  "terminalPane.selectAll": "Alles selecteren",
  "terminalPane.select": "{kind} selecteren",
  "terminalPane.openWithDefaultApplication": "Openen met de standaardapp",
  "terminalPane.sendSelectionToAgent": "Selectie naar agent sturen",
  "terminalPane.searchInThisPane": "Zoeken in dit paneel",
  "terminalPane.renamePane": "Paneel hernoemen",
  "terminalPane.clearTerminal": "Terminal wissen",
  "terminalPane.movePaneToTab": "Paneel naar tab verplaatsen: {tabDisplayTitle}",
  "terminalPane.confirmPaste": "Plakken bevestigen",
  "terminalPane.pasteLines": "{lines} regels plakken?",
  "terminalPane.enablingBracketedPasteInYour": "Met bracketed paste aan in je shell verdwijnt deze vraag.",
  "terminalPane.cancel": "Annuleren",
  "terminalPane.confirmOpeningAPathOutside": "Bevestigen om een pad buiten het project te openen",
  "terminalPane.openAPathOutsideThe": "Een pad buiten het project openen?",
  "terminalPane.opensInTheEditorYou": "Opent in de editor die je in Instellingen koos.",
  "terminalPane.opensWithYourDefaultApplication": "Opent met je standaardapp voor dit bestand.",
  "terminalPane.open": "Openen",

  // components/ThemeEditor.tsx
  "themeEditor.defaultTextInTheWell": "Standaardtekst in de terminal",
  "themeEditor.cursor": "Cursor",
  "themeEditor.copy": "{name} kopie",
  "themeEditor.thisIsNotAPalette": "Dit is nog geen palet.",
  "themeEditor.aSavedPaletteAlreadyHas":
    "Een bewaard palet heeft het id {id} al, en dit bewaren zou dat vervangen. Geef dit een eigen id, of open dat palet en bewerk het.",
  "themeEditor.writtenTo": "Geschreven naar {path}",
  "themeEditor.theColoursOf": "de kleuren van {name}",
  "themeEditor.into": "in {name}",
  "themeEditor.loadedFromNothingIsSaved":
    "{read}{editing} geladen uit {picked}{editing2}. Er is niets bewaard tot jij het bewaart.",
  "themeEditor.editing": "{name} bewerken",
  "themeEditor.newPaletteFrom": "Nieuw palet op basis van {name}",
  "themeEditor.cancel": "Annuleren",
  "themeEditor.saveChanges": "Wijzigingen bewaren",
  "themeEditor.saveAndApply": "Bewaren en toepassen",
  "themeEditor.name": "Naam",
  "themeEditor.id": "Id",
  "themeEditor.drawnFor": "Getekend voor",
  "themeEditor.aDarkBackground": "Een donkere achtergrond",
  "themeEditor.aLightBackground": "Een lichte achtergrond",
  "themeEditor.saysWhatTheseHuesWere":
    "Zegt waartegen deze kleuren gekozen zijn. Een palet voor een lichte pagina leest zwak op de donkere terminal.",
  "themeEditor.note": "Notitie",
  "themeEditor.oneLineOnWhatThis": "Eén regel over waar dit palet voor is. Staat in de keuzelijst.",
  "themeEditor.exportToAFile": "Naar een bestand exporteren",
  "themeEditor.importFromAFile": "Uit een bestand importeren…",
  "themeEditor.deleteConfirm": "{name} verwijderen · bevestigen",
  "themeEditor.keepIt": "Behouden",
  "themeEditor.deletePalette": "Palet verwijderen",
  "themeEditor.previewTerminal": "Voorbeeld · terminal {name}",
  "themeEditor.oneColourIsNotA": "Eén kleur is nog geen hexwaarde, dus dit is het laatste volledige palet.",
  "themeEditor.contrastCannotBeMeasuredUntil": "Contrast is pas te meten als elke kleur een hexwaarde is.",
  "themeEditor.whatTheWellIsRead": "waardoor je de terminal leest, waar WCAG AA {aa}:1 is",
  "themeEditor.aProgramsOwnOutputUnreadable": "eigen uitvoer van een programma, onleesbaar onder {aaLarge}:1",
  "themeEditor.contrast": "Contrast",
  "themeEditor.aWarningNotABlock": "Een waarschuwing, geen blokkade: het palet wordt hoe dan ook bewaard.",
  "themeEditor.ansiBlackIsExactlyThe":
    "ansi-zwart is precies de achtergrond, dus een programma dat er een vlak mee vult tekent niets",
  "themeEditor.measuredOnTheTerminalThe":
    "{name} · {ratio} · {ratio2} · gemeten op de terminal {name2}, die van kracht is",
  "themeEditor.paletteSlotsOnTheTerminal":
    "{n} kleuren van het palet op de terminal {name} · zwakste {name2} met {ratio} · {n2} onder WCAG AA, wat gewoon is voor de heldere en gedimde kleuren",
  "themeEditor.ansiBlackAFillRather":
    "ansi-zwart · {ratio} · een vulling en geen tekstkleur, dus gemeten en hierboven niet meegeteld",
  "themeEditor.swatch": "kleurstaal {key}",

  // components/ThreadPanel.tsx
  "threadPanel.noThreadOpenDescribeA":
    "Geen Thread open. Beschrijf een taak in het invoerveld hieronder en verstuur haar met",
  "threadPanel.theSendButton": "de knop Versturen",
  "threadPanel.nothingHasHappenedOnThis": "Er is op deze Thread nog niets gebeurd.",
  "threadPanel.typesThisAtTheFocused":
    "Typt dit bij de prompt van het paneel in focus. Er wordt geen Return meegestuurd; de toetsinstellingen van je shell gelden.",
  "threadPanel.plan": "Plan",
  "threadPanel.resume": "Hervatten",
  "threadPanel.tools": "Tools",
  "threadPanel.edits": "Bewerkingen",
  "threadPanel.gate": "Gate",
  "threadPanel.cost": "Kosten",

  // components/ThreadRecord.tsx
  "threadRecord.inProgress": "bezig",
  "threadRecord.toDo": "te doen",

  // components/TmuxSessions.tsx
  "tmuxSessions.detach": "Loskoppelen",
  "tmuxSessions.cancel": "Annuleren",
  "tmuxSessions.attachAsTabs": "Koppelen als tabs",

  // components/Triggers.tsx
  "triggers.newTrigger": "Nieuwe trigger",
  "triggers.yourTriggersCouldNotBe": "Je triggers konden niet gelezen worden: {unavailable}",
  "triggers.readingYourTriggers": "Je triggers worden gelezen…",
  "triggers.tervinStoresUpToTriggers":
    "Tervin bewaart hooguit {maxStored} triggers en deze lijst heeft er al {n}. Er is niets toegevoegd.",
  "triggers.theLastSaveIsStill":
    "De laatste keer Bewaren wordt nog opgeslagen. Druk daarna nog eens op Bewaren.",
  "triggers.nothingWasSaved": "Er is niets bewaard. {blank}",
  "triggers.nothingWasSaved2": "Er is niets bewaard. {reason}",
  "triggers.nothingWasSaved3": "Er is niets bewaard. {aboutTrigger}",
  "triggers.savedTriggersMatchingOutputNow":
    "Bewaard. {n, plural, one {# trigger let} other {# triggers letten}} nu op uitvoer.",
  "triggers.theListNowShowsTheirs":
    "{reason} De lijst toont nu die van hen met jouw wijzigingen eroverheen; kijk haar na en druk dan op Bewaren.",
  "triggers.matchingOutputNowOfStored":
    "{inForce} letten nu op uitvoer, van {n} hier bewaard en {n2} in dit project. Hooguit {maxEnabled} ingeschakelde triggers worden tegelijk gecompileerd; hooguit {maxStored} worden bewaard.",
  "triggers.ofTheseAreSwitchedOn":
    "{enabled} hiervan staan aan en er worden er {maxEnabled} tegelijk gecompileerd. Als je deze lijst bewaart, houdt de rest een naam en vindt niets.",
  "triggers.youHaveNoTriggers": "Je hebt geen triggers.",
  "triggers.addATrigger": "Een trigger toevoegen",
  "triggers.belowWritesAPatternAnd":
    "hieronder schrijft een patroon en verder niets: er wordt niets uitgevoerd en niets verstuurd tot een actie erom vraagt.",
  "triggers.save": "Bewaren",
  "triggers.changesHereAreNotSaved": "Wijzigingen hier zijn niet bewaard, en vinden niets tot ze dat zijn.",
  "triggers.isSwitchedOn": "{name} staat aan",
  "triggers.close": "Sluiten",
  "triggers.edit": "Bewerken",
  "triggers.remove": "Verwijderen",
  "triggers.tervinCouldNotPutThis": "Tervin kon dit patroon niet aan de engine voorleggen: {reason}",
  "triggers.editing": "“{name}” bewerken",
  "triggers.name": "Naam",
  "triggers.patternMatchedOneLineAt": "Patroon. Per regel vergeleken, met de escape-reeksen er al uit, dus",
  "triggers.and": "en",
  "triggers.areTheEndsOfThe": "zijn de uiteinden van de regel.",
  "triggers.sampleOutputPasteWhatA":
    "Voorbeelduitvoer. Plak wat een paneel afdrukte: deze tekst gaat door dezelfde engine als in een paneel, zonder paneel, bestand of proces erachter.",
  "triggers.whatAMatchDoesChosen":
    "Wat een treffer doet, hier gekozen. Een trigger die om niets hiervan vraagt vindt in stilte.",
  "triggers.saySoInTheNotice": "Zeg het in de strook met meldingen",
  "triggers.oneLineNamingThisTrigger":
    "Eén regel met de naam van deze trigger en de gevonden regel, opgeteld in plaats van herhaald zolang hij blijft vinden.",
  "triggers.noteTheMatchOnThe": "Zet de treffer als notitie op het Block",
  "triggers.writesTheMatchedLineOnto":
    "Schrijft de gevonden regel op het Block waarin de opdracht liep. Daar is een Block voor nodig: in een paneel zonder shell-integratie, of een dat direct op een andere machine geopend is, wordt gezocht maar is niets om een notitie op te schrijven.",
  "triggers.noOpenPaneIsForming":
    "Er is nu geen open paneel waarin Blocks ontstaan, dus een notitie heeft geen plek.",
  "triggers.runACommand": "Een opdracht uitvoeren",
  "triggers.waitsForTheMatchedCommand":
    "Wacht tot de gevonden opdracht klaar is en legt haar dan aan Tervin Rules voor als een partij zonder toezicht: ze wordt alleen bij de prompt getypt als een regel of een persoon het toestaat. Een trigger die al iets uitvoert start het niet nog eens, en een treffer in een paneel zonder grenzen tussen opdrachten wordt met naam geweigerd.",
  "triggers.startAThreadAboutThe": "Een Thread starten over de treffer",
  "triggers.waitsForTheMatchedCommand2":
    "Wacht tot de gevonden opdracht klaar is en start dan één Thread met jouw prompt en de uitvoer van die opdracht als bijlage.",
  "triggers.attachTheOutputOfThe": "De uitvoer van de gevonden opdracht bijvoegen",
  "triggers.theOnlyThingOnThis":
    "Het enige op deze pagina dat iets van deze machine af stuurt, en de enige toestemming die daarvoor bestaat. Zonder dit wordt er helemaal geen Thread gestart.",
  "triggers.thisTriggerAlsoAsksTo": "Deze trigger vraagt ook om {kept}.",
  "triggers.pasteOutputAboveToSee": "Plak hierboven uitvoer om te zien welke regels dit patroon vindt.",
  "triggers.thePatternCompiledAndMatched":
    "Het patroon is gecompileerd en vond geen regel in dit voorbeeld, wat iets anders is dan een patroon dat niet gecompileerd kon worden.",
  "triggers.matchingLines": "{n, plural, one {# regel gevonden} other {# regels gevonden}}",
  "triggers.theNumbersAreTheOnes":
    ". De nummers zijn die van een Block, geteld vanaf de eerste regel uitvoer.",
  "triggers.lineCutToWhatThe": "regel afgekapt tot wat de scanner leest",
  "triggers.furtherMatchesWereFoundAnd":
    "Er zijn nog {suppressed} treffers gevonden en niet genoemd. Een patroon dat dat in een geplakt voorbeeld haalt, haalt het ook bij echte uitvoer.",
  "triggers.onlyTheHeadOfThis":
    "Alleen het begin van dit voorbeeld is bekeken. De rest is langer dan Tervin in één keer test, dus daarover wordt niets beweerd.",
  "triggers.thisProjectHasNoCommitted": "Dit project heeft geen gecommitte triggers. Ze staan in een",
  "triggers.inTheRepositoryWhichTervin": "in de repository, dat Tervin leest en nooit schrijft.",
  "triggers.openTheProjectDirectory": "De projectmap openen",
  "triggers.showsWhereItGoes": "laat zien waar het hoort.",
  "triggers.offInTheFile": "uit in het bestand",
  "triggers.runs": "Voert uit: {command}",
  "triggers.startsAThread": "Start een Thread: {prompt}",
  "triggers.matchedCommandsOutputAttached": "(uitvoer van de gevonden opdracht als bijlage)",
  "triggers.noOutputAttachedSoNothing": "(geen uitvoer als bijlage, dus er start niets)",
  "triggers.asksToRunACommand":
    "“{name}” vraagt om een opdracht uit te voeren en haar opdrachtregel is leeg. Een lege opdrachtregel drukt op Return bij de prompt van het paneel waarin de treffer was.",
  "triggers.asksToStartAThread":
    "“{name}” vraagt om een Thread te starten en de prompt is leeg. De prompt is alles wat er verstuurd zou worden.",
  "triggers.theNoteOnTheBlock": "de notitie op het Block",
  "triggers.theOutputItAttachesTo": "de uitvoer die hij bij een Thread voegt",
  "triggers.thePromptItWouldType": "de prompt waar hij zijn opdracht zou typen",
  "triggers.noOpenPaneIsForming2":
    "Er is geen open paneel waarin Blocks ontstaan, dus {what} {n, plural, one {heeft} other {hebben}} niets om aan vast te zitten. Een treffer wordt nog wel gemeld.",

  // components/UniversalSearch.tsx
  "universalSearch.anyTime": "Altijd",
  "universalSearch.pastDay": "Afgelopen dag",
  "universalSearch.pastWeek": "Afgelopen week",
  "universalSearch.pastMonth": "Afgelopen maand",
  "universalSearch.and": "{controls} en {last}",
  "universalSearch.theFiltersCouldNotBe":
    "{n, plural, one {Dit filter kon} other {Deze filters konden}} niet gemaakt worden: {named}. {reasons} {n, plural, one {Het ontbreekt} other {Ze ontbreken}} hier omdat het lezen mislukte, niet omdat er niets te kiezen valt.",
  "universalSearch.blocks": "Blocks",
  "universalSearch.noBlockMatchesBlocksNeed":
    "Geen Block past bij “{query}”. Blocks vragen shell-integratie: voer een opdracht uit in een terminal en de tekst, de uitvoer en de exitcode zijn hier te doorzoeken.",
  "universalSearch.prompts": "Prompts",
  "universalSearch.noPromptOrReplyMatches":
    "Geen prompt of antwoord past bij “{query}”. De redenering van een agent is met opzet buiten de index gelaten, dus een zin die alleen daar stond is niet te vinden.",
  "universalSearch.files": "Bestanden",
  "universalSearch.noFileMatchesTheIndex":
    "Geen bestand past bij “{query}”. De index loopt door het open project en volgt .gitignore, dus een bestand buiten het project, of een dat git negeert, wordt niet doorzocht.",
  "universalSearch.commits": "Commits",
  "universalSearch.noCommitMatchesSubjectsAuthor":
    "Geen commit past bij “{query}”. Er wordt gezocht in onderwerpen, namen van auteurs en het begin van een sha, in de recente geschiedenis van deze repository.",
  "universalSearch.sessions": "Sessies",
  "universalSearch.noSessionMatches": "Geen sessie past bij “{query}”.",
  "universalSearch.branch": "Branch",
  "universalSearch.agent": "Agent",
  "universalSearch.host": "Host",
  "universalSearch.tag": "Tag",
  "universalSearch.thereIsNoFocusedPane": "Er is geen paneel in focus om “{command}” in te zetten.",
  "universalSearch.thisBuildDoesNotKnow":
    "Deze build weet niet wat de bron “{source}” doorzoekt en kan dus niet zeggen wat hier zou passen. De host is nieuwer dan deze interface.",
  "universalSearch.typeToSearchWhatThe":
    "Typ om te zoeken in wat de open panelen vasthouden, de opdrachten die je uitvoerde, de prompts en antwoorden van elke Thread, de namen en de tekst van de bestanden in dit project, en de commits van deze repository.",
  "universalSearch.blocksPromptsFileNamesAnd":
    "{failure} Blocks, prompts, bestandsnamen en commits zijn niet doorzocht.",
  "universalSearch.enterTypesACommandAt":
    "Enter typt een opdracht bij de prompt van het paneel in focus. Er wordt geen Return meegestuurd; de toetsinstellingen van je shell gelden. Een prompt opent de Thread ervan; een regel scrollback opent het paneel waarin hij staat, en een regel van een bestand opent het bestand daar.",
  "universalSearch.searching": "Zoeken…",
  "universalSearch.onlyWhatSThreadsRan":
    "Alleen wat Threads van {agent} uitvoerden. Een opdracht die je in een gewoon paneel typte heeft geen Thread en staat hier dus niet, ook als ze past.",
  "universalSearch.thereIsNoTableBehind":
    "Hier zit geen tabel achter, dus dit is niet hetzelfde antwoord als “niets gevonden”.",
  "universalSearch.thisSourceReportedMatches":
    "{n, plural, one {Deze bron meldde # treffer} other {Deze bron meldde # treffers}}",
  "universalSearch.andThisBuildCouldNot": "en deze build kon niet tekenen:",
  "universalSearch.notSearched": "niet doorzocht",
  "universalSearch.matches": "{n, plural, one {# treffer} other {# treffers}}",
  "universalSearch.soFar": "{counted} tot nu toe",
  "universalSearch.theMostAskedFor": "{counted} · het meeste wat gevraagd kan worden",
  "universalSearch.aPaneThatHasClosed": "een paneel dat gesloten is",
  "universalSearch.and2": "{set} en {last}",
  "universalSearch.open": "openen",

  // components/WebPage.tsx
  "webPage.webPage": "webpagina: {site}",

  // components/Welcome.tsx
  "welcome.aTerminalFirstAgentsRun":
    "Eerst een terminal. Agents draaien naast je shell, en Tervin legt vast wat elk van hen deed.",
  "welcome.whereAgentsAreStarted": "Waar agents gestart worden",
  "welcome.from": "Vanuit",
  "welcome.agents": "Agents",
  "welcome.n3OrACardOn": "(⌘3) of een kaart op",
  "welcome.board": "Board",
  "welcome.n2AnAgentStartedThere":
    "(⌘2). Een agent die daar start, draait onder Tervin Rules, in een eigen git-worktree tenzij je de projectmap kiest.",
  "welcome.anAgentYouTypeInto": "Een agent die je zelf in een paneel typt, zoals",
  "welcome.isRecordedAsAThread":
    ", wordt vastgelegd als een Thread maar gaat niet door een gate: Tervin ziet wat hij doet en kan hem niet tegenhouden.",
  "welcome.whatObservedMeans": "Wat “waargenomen” betekent",
  "welcome.tervinSawTheActionAnd":
    "Tervin zag de actie en kon haar niet tegenhouden. Waar een runtime op het antwoord van Tervin wacht, zegt de interface goedgekeurd of geweigerd; waar dat niet zo is, zegt ze waargenomen en nooit goedgekeurd.",
  "welcome.offUntilYouTurnThem": "Uit tot jij ze aanzet",
  "welcome.externalControl": "Besturing van buitenaf:",
  "welcome.andApplescriptSettingsBridge": "en AppleScript (Instellingen › Bridge)",
  "welcome.andProjectFilesOverMcp":
    ", en projectbestanden via MCP, elk met een eigen schakelaar (Instellingen › Bridge)",
  "welcome.touchIdInFrontOf": "Touch ID voor goedkeuringen op niveau Hoog en Kritiek",
  "welcome.bannersRaisedByAProgram": "Meldingen van een programma in een paneel (Instellingen › Meldingen)",
  "welcome.tokenUseCostMachineLoad":
    "Tokenverbruik, kosten, belasting van de machine, versies van tools, en per paneel de Python-omgeving, de Node-versie en de Kubernetes-context (Instellingen › Gegevens)",
  "welcome.nothingLeavesThisMachineThat": "Niets verlaat deze machine wat jij niet hebt bijgevoegd.",

  // components/Workflows.tsx
  "workflows.isNotInAnExtension":
    "{path} zit niet meer in een extensie die in gebruik is. Deze lijst is zojuist gelezen.",
  "workflows.isNotInThisProjects":
    "{path} staat niet meer in de .tervin/ van dit project. Deze lijst is zojuist gelezen.",
  "workflows.wroteBytesTo": "{bytes} bytes geschreven naar {path}.",
  "workflows.thereIsNoPaneTo": "Er is geen paneel om een workflow in uit te voeren.",
  "workflows.workflows": "Workflows",
  "workflows.tervinWorkflowsIn": ".tervin/workflows/ in {projectRoot}",
  "workflows.close": "Sluiten",
  "workflows.readingThisProjectsWorkflows": "De workflows van dit project worden gelezen…",
  "workflows.thisProjectHasNoWorkflows":
    "Dit project heeft geen workflows. Een workflow is een YAML-bestand dat je commit in",
  "workflows.tervinReadsThatDirectoryAnd": ". Tervin leest die map en schrijft er nooit in.",
  "workflows.thisProjectsTervinHasChanged":
    "De .tervin/ van dit project is veranderd sinds hij werd ingeschakeld, dus er kan niets uit gestart worden tot hij opnieuw gelezen is.",
  "workflows.thisProjectsTervinIsNot":
    "De .tervin/ van dit project is niet ingeschakeld, dus er kan niets uit gestart worden tot de opdrachtregels gelezen zijn.",
  "workflows.openProjectDirectory": "Projectmap openen",
  "workflows.discoveryStoppedAtItsCap":
    "Het zoeken stopte bij zijn grens, dus dit is een deel van wat er staat en niet alles.",
  "workflows.aWorkflowRunsInThe":
    "Een workflow draait in het paneel in focus, stap voor stap. Elke stap gaat eerst door Tervin Rules, en de run stopt bij de eerste die niet slaagt. Exporteren schrijft het bestand waar jij het op deze machine aanwijst.",
  "workflows.warpFormatOneCommand": "Warp-formaat · één opdracht",
  "workflows.steps": "{n, plural, one {# stap} other {# stappen}}",
  "workflows.toFill": "{n} in te vullen",
  "workflows.exportToAFile": "Naar een bestand exporteren",
  "workflows.foundNotEnabledItsCommand":
    "Gevonden · niet ingeschakeld. De opdrachtregels kunnen pas voorbereid worden als de .tervin/ van dit project is ingeschakeld.",
  "workflows.declaredUnderArgumentsAndUsed":
    "{unusedArguments} onder arguments: opgegeven en door geen opdracht gebruikt.",
  "workflows.keysThisBuildDoesNot": "Sleutels waar deze build niets mee doet: {unrecognised}",
  "workflows.valuesAreSubstitutedAsWritten":
    "Waarden worden ingevuld zoals ze geschreven zijn, zonder aanhalingstekens voor de shell. Het volgende scherm toont de opdrachten zelf, voordat er een wordt ingediend.",
  "workflows.back": "Terug",
  "workflows.showTheCommands": "De opdrachten tonen",
  "workflows.warpFormatOneCommandWhich": "Warp-formaat: één opdracht, die slaagt of niet.",
  "workflows.stepsInThisOrderThe":
    "{n} stappen, in deze volgorde. De run stopt bij de eerste die niet slaagt.",
  "workflows.notFilledInTheyStay":
    "{unfilled} niet ingevuld. Ze blijven in de opdrachten staan, dus een stap mislukt bij de prompt in plaats van te lopen met een ontbrekend argument.",
  "workflows.hasNotFinishedTervinFollows":
    "“{name}” is nog niet klaar. Tervin volgt één reeks tegelijk, dus deze kan pas starten als die voorbij is.",
  "workflows.theFocusedPaneHasNo":
    "In het paneel in focus draait geen shell, dus er is niets om een reeks aan te geven.",
  "workflows.eachStepIsPutTo":
    "Elke stap wordt aan Tervin Rules voorgelegd, bij de prompt van het paneel in focus getypt en verstuurd. De run stopt bij de eerste stap die niet slaagt.",
  "workflows.nothingWillBeSubmittedWhile": "Er wordt niets ingediend zolang er nog een andere reeks loopt.",
  "workflows.thisPaneCannotReportWhat":
    "Dit paneel kan niet melden wat een stap deed, dus er wordt niets aan gegeven.",
  "workflows.hasNotFinished": "“{name}” is nog niet klaar.",
  "workflows.thisPaneCannotReportWhat2": "Dit paneel kan niet melden wat een stap deed.",
  "workflows.run": "Uitvoeren",
  "workflows.exit": "{status} · exit {exitCode}",
  "workflows.inFlight": "loopt",
  "workflows.notSubmitted": "niet ingediend",
  "workflows.waitingItsTurn": "wacht op zijn beurt",
  "workflows.everyStepThatRanLeft":
    "Elke stap die liep liet een Block achter in dit paneel, met uitvoer en exitcode.",
  "workflows.cancellingStopsTheNextStep":
    "Annuleren voorkomt dat de volgende stap wordt ingediend. Een stap die al in het paneel loopt wordt niet beëindigd.",
  "workflows.backToWorkflows": "Terug naar workflows",
  "workflows.cancel": "Annuleren",

  // components/WorkspaceDirectory.tsx
  "workspaceDirectory.readingThisProjectsTervinDirectory": "De map .tervin/ van dit project wordt gelezen…",
  "workspaceDirectory.thisProjectHasNoTervin":
    "Dit project heeft geen map .tervin/. Dat is een gewone map, gecommit in de repository, met workflows, notebooks, opgeslagen opdrachten en startconfiguraties die iedereen krijgt die aan de repository werkt.",
  "workspaceDirectory.thisProjectHasATervin":
    "Dit project heeft een map .tervin/ en er staat nog niets in. Workflows en triggers zijn bestanden die je erin commit; notebooks worden geschreven door",
  "workspaceDirectory.newNotebook": "Nieuw notebook",
  "workspaceDirectory.onTheNotebooksPanelTervin":
    "in het zijpaneel Notebooks. Tervin leest deze map en schrijft er nooit in.",
  "workspaceDirectory.noProject": "geen project",
  "workspaceDirectory.holdsCharactersOutsidePrintableAscii":
    "Bevat tekens buiten gewone ASCII; de getekende volgorde kan verschillen van de getypte.",
  "workspaceDirectory.holdsCharactersOutsidePrintableAscii2":
    "Bevat tekens buiten gewone ASCII; de getekende volgorde kan verschillen van de volgorde waarin het pad gebruikt wordt.",
  "workspaceDirectory.itsCodePointsInOrder": "De codepunten, op volgorde",
  "workspaceDirectory.pane": "paneel",
  "workspaceDirectory.writtenAs": "Geschreven als",
  "workspaceDirectory.opensIn": "Opent in",
  "workspaceDirectory.waitingForTheHostTo": "Wacht tot de host zegt waar deze map naartoe leidt.",
  "workspaceDirectory.theRepository": "de repository",
  "workspaceDirectory.resolvedInsideAtTheLast":
    "Leidde naar een plek binnen {root} bij de laatste controle voordat de shell start: dit venster vraagt het de host opnieuw als je op Openen drukt. Een map die na die controle verplaatst, vervangen of verwijderd is, wordt niet nog eens gecontroleerd.",
  "workspaceDirectory.theRootOf": "de hoofdmap van {root}",
  "workspaceDirectory.theRepositoryRoot": "de hoofdmap van de repository",
  "workspaceDirectory.notResolvedAtThatCheck":
    "Bij die controle niet gevonden, dus dit paneel begint in plaats daarvan in {root}, een pad dat na de controle bij Openen ook niet nog eens gecontroleerd wordt.",
  "workspaceDirectory.notTyped": "Niet getypt",
  "workspaceDirectory.runs": "Voert uit",
  "workspaceDirectory.typedNotRun": "Getypt, niet uitgevoerd",
  "workspaceDirectory.aCommandWithACode":
    "Een opdracht met een codepunt dat als U+XXXX getekend wordt, wordt niet uitgevoerd. Ze wordt in haar terminal aangeboden, met het teken zelf.",
  "workspaceDirectory.eachCodePointDrawnAs":
    "Elk codepunt dat hier als U+XXXX staat, wordt als het teken zelf getypt.",
  "workspaceDirectory.droppedFromTheFileA":
    "Weggelaten uit het bestand: {dropped}. Een gecommitte indeling mag niet kiezen wat er draait of waarmee, dus dit paneel opent als een loginshell.",
  "workspaceDirectory.theNewWorktree": "de nieuwe worktree",
  "workspaceDirectory.theFolderYouChose": "de map die je koos",
  "workspaceDirectory.readingTheLayoutWasRefused": "Het lezen van de indeling is geweigerd:",
  "workspaceDirectory.askingWhereItsDirectoriesLead": "Vragen waar de mappen naartoe leiden is geweigerd:",
  "workspaceDirectory.nothingWasOpened": "Er is niets geopend.",
  "workspaceDirectory.theLayoutFileChanged": "het indelingsbestand veranderd is",
  "workspaceDirectory.theRepositoryRootChanged": "de hoofdmap van de repository veranderd is",
  "workspaceDirectory.whereADirectoryLeadsChanged": "een map nu ergens anders naartoe leidt",
  "workspaceDirectory.nothingWasOpenedSinceThis":
    "Er is niets geopend: sinds dit overzicht getekend werd, veranderde het project of waar de antwoorden naartoe leiden. Hieronder wordt het opnieuw gevraagd.",
  "workspaceDirectory.nothingWasOpened2": "Er is niets geopend:",
  "workspaceDirectory.theProjectChangedFrom": "Het project veranderde van",
  "workspaceDirectory.sinceThisReviewWasDrawn":
    "sinds dit overzicht getekend werd, dus er is niets geopend. Het overzicht hieronder wordt opnieuw gelezen voor het project waarin het venster is.",
  "workspaceDirectory.whileOpenWasCheckingSo":
    "terwijl Openen nog controleerde, dus er is niets geopend. Het overzicht hieronder wordt opnieuw gelezen voor het project waarin het venster is.",
  "workspaceDirectory.nothingWasOpenedSinceThis2":
    "Er is niets geopend, omdat sinds het tekenen van dit overzicht {changed}. Het overzicht hieronder wordt opnieuw gelezen uit wat er nu staat.",
  "workspaceDirectory.reviewOfACommittedLayout": "Overzicht van een gecommitte indeling",
  "workspaceDirectory.layout": "Indeling",
  "workspaceDirectory.repositoryRoot": "Hoofdmap van de repository",
  "workspaceDirectory.readingTheLayoutAndAsking":
    "De indeling wordt gelezen en de host wordt gevraagd waar de mappen naartoe leiden…",
  "workspaceDirectory.openAsksTheHostAgain":
    "Openen vraagt het de host opnieuw, en opent deze alleen als hierboven niets veranderd is. {count}",
  "workspaceDirectory.openAsksTheHostAgain2":
    "Openen vraagt het de host opnieuw, en opent deze panelen alleen als hierboven niets veranderd is. Opdrachten worden getypt en wachten op Return.",
  "workspaceDirectory.askingTheHostAgain": "De host wordt opnieuw gevraagd…",
  "workspaceDirectory.theHostDidNotSay":
    "De host zei niet waar elke map naartoe leidt, dus er kan niets openen.",
  "workspaceDirectory.theTwoAnswersNamedDifferent":
    "De twee antwoorden noemden verschillende hoofdmappen van de repository, dus er kan niets openen.",
  "workspaceDirectory.nothingInThisLayoutCan": "Niets in deze indeling kan openen.",
  "workspaceDirectory.back": "Terug",
  "workspaceDirectory.open": "Openen",

  // components/panehead.tsx
  "panehead.pane": "paneel {ordinal}",
  "panehead.paneName": "Naam van het paneel",

  // components/ui/command.tsx
  "command.esc": "esc",

  // components/ui/dialog.tsx
  "dialog.close": "Sluiten",

  // components/ui/sidebar.tsx
  "sidebar.toggleSidebar": "Zijbalk in- of uitklappen",

  // design/contrast.ts
  "contrast.aaLarge": "AA groot",
  "contrast.belowAaLarge": "onder AA groot",

  // design/ground.ts
  "ground.dark": "Donker",
  "ground.light": "Licht",

  // design/tervin/Board.tsx
  "board.noAgent": "Geen agent",
  "board.assignAgent": "Agent toewijzen",
  "board.anAgentIsOnThis": "Een agent werkt aan deze Task in een Thread die dit venster niet heeft.",
  "board.taskActions": "Acties voor de Task",
  "board.role": "Role: {name}",
  "board.spec": "Spec",
  "board.reconnect": "Opnieuw verbinden",
  "board.fetchBranch": "Branch ophalen",
  "board.checksRunning": "Controles lopen",
  "board.stoppedAt": "Gestopt bij {stoppedAt}",
  "board.sendBack": "Terugsturen",
  "board.runChecksAgain": "Controles opnieuw uitvoeren",
  "board.openReview": "Review openen",
  "board.openTerminal": "Terminal openen",

  // design/tervin/Chart.tsx
  "chart.noDataYetThisSeries": "Nog geen gegevens. Deze reeks begint zodra een runtime ze meldt.",

  // design/tervin/CodeMap.tsx
  "codeMap.noCargoTomlPackageJson":
    "Geen Cargo.toml, package.json, pnpm-workspace.yaml of graphify-out/graph.json in de hoofdmap van dit project. Uit die bestanden wordt een kaart gelezen, en Tervin ontleedt zelf geen broncode, dus zonder zo'n bestand valt er niets te tekenen.",
  "codeMap.noMapReadYetNothing":
    "Nog geen kaart gelezen. Er is niets gelezen of uitgevoerd: elke bron hierboven zegt wat erop drukken doet.",

  // design/tervin/Diagnostics.tsx
  "diagnostics.diagnostics": "Diagnose",

  // design/tervin/DiffView.tsx
  "diffView.saveLine": "Regel bewaren",
  "diffView.saveLines": "Regels bewaren",
  "diffView.removeLine": "Regel verwijderen",
  "diffView.removeLines": "Regels verwijderen",
  "diffView.cancel": "Annuleren",
  "diffView.returnSavesEscapeGivesBack":
    "⌘Return bewaart, Escape geeft terug. Tot hier bewerken, op een andere regel, opent de regels tot daar.",
  "diffView.commentOnLine": "Opmerking bij {side} regel {n}",
  "diffView.whatYouTyped": "Wat je typte",
  "diffView.changedSinceYouOpenedThis":
    "{name} is veranderd sinds je dit opende. Er is niets bewaard. Dit is wat je typte:",
  "diffView.discardIt": "Weggooien",
  "diffView.editLinesTo": "Regels {min} tot en met {max} bewerken",
  "diffView.editLine": "Regel {n} bewerken",
  "diffView.editToHere": "Tot hier bewerken",
  "diffView.edit": "Bewerken",

  // design/tervin/Graph.tsx
  "graph.running": "Loopt",
  "graph.waiting": "Wacht",
  "graph.noPackagesOnThisMap": "Geen packages op deze kaart",
  "graph.noAgentsRunning": "Er draaien geen agents",
  "graph.threads": "Threads",
  "graph.recordedHandoffs": "{laid} {view}, {laid2} vastgelegde overdrachten",

  // design/tervin/History.tsx
  "history.history": "Geschiedenis",
  "history.aboutTheseResults": "Over deze resultaten",
  "history.slowestHere": "Langzaamste hier",
  "history.searchRunsOverCommandText": "Er wordt gezocht in de tekst van opdrachten",
  "history.and": "en",
  "history.outputAShellsHistoryHolds":
    "in de uitvoer. De geschiedenis van een shell bevat alleen wat je typte, dus de vlag die een half jaar geleden een build herstelde is hier te vinden en nergens anders.",

  // design/tervin/Lanes.tsx
  "lanes.arenaLanes": "Lanes van de arena",
  "lanes.picked": "Gekozen",

  // design/tervin/Literal.tsx
  "literal.codePoint": "codepunt {code}",

  // design/tervin/Picker.tsx
  "picker.filterModels": "Modellen filteren",

  // design/tervin/PreviewGrantSheet.tsx
  "previewGrantSheet.letAnAgentDriveThis": "Een agent dit voorbeeld laten besturen",
  "previewGrantSheet.startOpensANewWindow":
    "Starten opent een nieuw venster op deze pagina voor de Thread die je kiest. Het bewaart niets en is nergens ingelogd. De agent kan klikken, typen en naar andere pagina's gaan op",
  "previewGrantSheet.thePageCanSendWhat":
    ". De pagina kan wat de agent typt naar dat adres sturen. Stoppen hier of in de eigen balk van dat venster beëindigt de sessie en sluit het.",
  "previewGrantSheet.chooseARunningThread": "Kies een Thread die loopt",
  "previewGrantSheet.noThreadIsRunning": "Er loopt geen Thread.",
  "previewGrantSheet.refuse": "Weigeren",
  "previewGrantSheet.starting": "Start…",
  "previewGrantSheet.start": "Starten",

  // design/tervin/Review.tsx
  "review.changeSet": "Wijzigingenset",
  "review.per": "Volgens {reviewer}, {where}{severity}: {text} {cut}{state}.",
  "review.changeSets": "Wijzigingensets",
  "review.confirm": "Bevestigen",
  "review.blame": "Blame",
  "review.fromReviewers": "Van reviewers",
  "review.arguments": "Argumenten",
  "review.in": "In {cwd}",
  "review.filesSent": "Verstuurde bestanden",
  "review.run": "Uitvoeren",
  "review.cancel": "Annuleren",
  "review.stop": "Stoppen",
  "review.failingCase": "Mislukkend geval: {failingCase}",
  "review.evidence": "Bewijs: {evidence}",
  "review.verify": "Nagaan",
  "review.fillAPaneWithThe": "Een paneel vullen met het mislukkende geval",
  "review.commentWithIt": "Er een opmerking van maken",
  "review.drop": "Laten vallen",
  "review.comments": "Opmerkingen",
  "review.writeTheCommentFirst": "Schrijf eerst de opmerking",
  "review.addComment": "Opmerking toevoegen",
  "review.remove": "Verwijderen",
  "review.includeItWhenSending": "Meesturen",

  // design/tervin/ReviewCommit.tsx
  "reviewCommit.whatGitPrinted": "Wat git afdrukte",
  "reviewCommit.copyOfTheRepo": "Kopie van de repo",
  "reviewCommit.copiesOfTheRepo": "Kopieën van de repo",
  "reviewCommit.commit": "Commit",
  "reviewCommit.commitMessage": "Commitbericht",
  "reviewCommit.writeAMessageFirst": "Schrijf eerst een bericht.",
  "reviewCommit.push": "Push",
  "reviewCommit.commitsThatGo": "Commits die meegaan",
  "reviewCommit.staged": "Gestaged",
  "reviewCommit.compareWithABranch": "Vergelijken met een branch",
  "reviewCommit.branches": "Branches",
  "reviewCommit.branchTagOrCommit": "Branch, tag of commit",
  "reviewCommit.compare": "Vergelijken",
  "reviewCommit.committedHere": "Hier gecommit",

  // design/tervin/ReviewGit.tsx
  "reviewGit.overlap": "Overlap",
  "reviewGit.reach": "Bereik",
  "reviewGit.confirm": "Bevestigen",
  "reviewGit.cancel": "Annuleren",
  "reviewGit.circuitBreaker": "Stroomonderbreker",
  "reviewGit.hypotheses": "Hypothesen",
  "reviewGit.experiments": "Experimenten",
  "reviewGit.gates": "Gates",
  "reviewGit.conflicts": "Conflicten",
  "reviewGit.discardIt": "Weggooien",
  "reviewGit.noLines": "Geen regels",
  "reviewGit.useThis": "Dit gebruiken",

  // design/tervin/ReviewHistory.tsx
  "reviewHistory.checkout": "Checkout",
  "reviewHistory.checkouts": "Checkouts",
  "reviewHistory.file": "Bestand",
  "reviewHistory.read": "Lezen",

  // design/tervin/ReviewPull.tsx
  "reviewPull.branchesOnOrigin": "Branches op origin",
  "reviewPull.copyOfTheRepo": "Kopie van de repo",
  "reviewPull.copiesOfTheRepo": "Kopieën van de repo",
  "reviewPull.from": "Van",
  "reviewPull.branchToOpenItFrom": "Branch waarvan je hem opent",
  "reviewPull.chooseAPushedBranch": "Kies een gepushte branch",
  "reviewPull.into": "naar",
  "reviewPull.branchItGoesInto": "Branch waar hij naartoe gaat",
  "reviewPull.chooseABranch": "Kies een branch",
  "reviewPull.pullRequest": "Pull request",
  "reviewPull.commitsItHolds": "Commits die erin zitten",
  "reviewPull.commitAndPush": "Committen en pushen",
  "reviewPull.newPullRequest": "Nieuwe pull request",
  "reviewPull.title": "Titel",
  "reviewPull.text": "Tekst",
  "reviewPull.createRunsThisOnceWith":
    "Aanmaken voert dit één keer uit, met de titel en tekst hierboven. Het pusht niets, en werk dat niet gecommit is zit er niet in.",
  "reviewPull.writeATitleFirst": "Schrijf eerst een titel.",

  // design/tervin/ReviewRewrite.tsx
  "reviewRewrite.applyTo": "Toepassen op",
  "reviewRewrite.notText": "Geen tekst.",
  "reviewRewrite.copyOfTheRepo": "Kopie van de repo",
  "reviewRewrite.copiesOfTheRepo": "Kopieën van de repo",
  "reviewRewrite.whatBecomesOf": "Wat er met {subject} gebeurt",
  "reviewRewrite.newMessageFor": "Nieuw bericht voor {subject}",

  // design/tervin/ReviewVoice.tsx
  "reviewVoice.reviewVoice": "Review Voice",
  "reviewVoice.against": "Tegen",
  "reviewVoice.stop": "Stoppen",
  "reviewVoice.stopping": "Stopt…",
  "reviewVoice.filesInTheDiff": "Bestanden in de diff",
  "reviewVoice.changedAndLeftOutOf": "Gewijzigd, en door review-voice uit de diff gelaten",
  "reviewVoice.sentAsThisRepositorysConventions": "{path}, meegestuurd als de afspraken van deze repository",
  "reviewVoice.cutByReviewVoiceAs": ", door review-voice ingekort zoals getoond",
  "reviewVoice.run": "Uitvoeren",
  "reviewVoice.cancel": "Annuleren",
  "reviewVoice.dismiss": "Afwijzen",
  "reviewVoice.whyItIsNotA": "Waarom het geen bevinding is, optioneel",
  "reviewVoice.neverFlag": "Nooit melden",
  "reviewVoice.whyItShouldNotBe": "Waarom het niet meer genoemd moet worden, optioneel",
  "reviewVoice.rewrite": "Herschrijven",
  "reviewVoice.theWordsToUseInstead": "De woorden die er moeten staan",
  "reviewVoice.aRewriteNeedsItsWords": "Herschrijven vraagt om de woorden.",
  "reviewVoice.keep": "Houden",
  "reviewVoice.raiseSeverity": "Ernst verhogen",
  "reviewVoice.lowerSeverity": "Ernst verlagen",
  "reviewVoice.onlyInThisRepository": "Alleen in deze repository",
  "reviewVoice.whyTheseFindings": "Waarom deze bevindingen",

  // design/tervin/RowMenu.tsx
  "rowMenu.moreActions": "Meer acties",

  // design/tervin/Runs.tsx
  "runs.filterRuns": "Runs filteren",
  "runs.taskId": "Task-id",
  "runs.specHash": "Hash van de Spec",
  "runs.applyFilters": "Filters toepassen",
  "runs.resetFilters": "Filters wissen",
  "runs.refreshRuns": "Runs verversen",
  "runs.verifyChain": "Keten controleren",
  "runs.tamperEvidentNotSignedAnything":
    "Aan te zien als ermee geknoeid is, niet ondertekend. Alles wat in deze database kan schrijven kan de rijen ook opnieuw verzegelen.",
  "runs.walkingTheChain": "De keten wordt nagelopen…",
  "runs.readingRuns": "Runs worden gelezen…",
  "runs.selectARunToRead": "Kies een Run om het verloop te lezen.",
  "runs.recordedRuns": "Vastgelegde runs",
  "runs.run": "Run",
  "runs.actor": "Door",
  "runs.outcome": "Uitkomst",
  "runs.gate": "Gate",
  "runs.started": "Begonnen",
  "runs.duration": "Duur",
  "runs.task": "Task {task}",
  "runs.thisBuildCannotReadThis": "Deze build kan deze gate niet lezen.",
  "runs.tervinCouldStopThisAction": "Tervin kon deze actie tegenhouden.",
  "runs.thisWasNotAnEnforceable": "Dit was geen gate die iets kon tegenhouden.",
  "runs.olderRuns": "Oudere runs",
  "runs.readingTheSelectedTrace": "Het gekozen verloop wordt gelezen…",
  "runs.copyAsMarkdown": "Kopiëren als Markdown",
  "runs.copyAsInTotoStatement": "Kopiëren als in-toto-verklaring",
  "runs.copyingTheSelectedTrace": "Het gekozen verloop wordt gekopieerd…",
  "runs.theStoredInlineOutputCould": "De opgeslagen uitvoer kon niet gedecodeerd worden.",
  "runs.checkpoints": "Checkpoints",
  "runs.openInReview": "Openen in Review",
  "runs.after": "na {command}",
  "runs.replay": "Afspelen",
  "runs.replay2": "{name} afspelen",
  "runs.replayIsDeterministic": "Afspelen is deterministisch",
  "runs.tervinReRunsTheRecorded":
    "Tervin loopt de vastgelegde gebeurtenissen op volgorde nog eens door. Het roept geen model aan en schrijft geen bestand, dus afspelen bewijst wat er gebeurde, niet wat er nu zou gebeuren.",
  "runs.to": "{a} tot {b}",
  "runs.pipelineSteps": "Stappen van de pijplijn",
  "runs.noStepSummaryBesideThis":
    "Geen samenvatting van de stappen bij dit Block: het liep voordat run.json bestond, of was een --dry-run. Gezocht naar {lookedAt}.",
  "runs.perRunJsonWrittenBy": "volgens run.json, geschreven door het script",
  "runs.refused": "geweigerd",
  "runs.ran": "uitgevoerd",
  "runs.exit": "exit {exit}",
  "runs.byScriptsWardenMjs": "door scripts/warden.mjs: {refusedBecause}",
  "runs.selectedRunTrace": "Verloop van de gekozen Run",
  "runs.run2": "Run {id}",
  "runs.tervinObservedThisActionAnd": "Tervin nam deze actie waar en kon haar niet tegenhouden.",
  "runs.thisBuildCannotReadThe": "Deze build kan de gate die deze rij vastlegde niet lezen.",
  "runs.noGateWasAsked": "Er is geen gate gevraagd.",
  "runs.ended": "Geëindigd",
  "runs.exitCode": "Exitcode",
  "runs.noExitCodeWasRecorded": "Er is geen exitcode vastgelegd.",
  "runs.role": "Role",
  "runs.noRoleWasRecordedOn": "Bij deze Run is geen Role vastgelegd.",
  "runs.task2": "Task",
  "runs.noTaskWasRecordedOn":
    "Bij deze Run is geen Task vastgelegd. Een start vanaf het Board legt er een vast.",
  "runs.noSpecWasRecordedOn":
    "Bij deze Run is geen Spec vastgelegd. Een start vanaf het Board legt er een vast als de Task een goedgekeurde Spec heeft.",
  "runs.cost": "Kosten",
  "runs.noCostWasRecordedOn": "Bij deze Run zijn geen kosten vastgelegd.",
  "runs.tervinRecordsNoLinkFrom":
    "Tervin legt geen verband vast tussen de ene Run en de andere, dus hier wordt er geen getekend.",
  "runs.theSealCoversTheRun":
    "Het zegel dekt de rij van de Run, niet het Block of de gebeurtenissen van de Thread, die kunnen veranderen.",
  "runs.recordedRunRowAndSeal": "Vastgelegde rij van de Run en het zegel",
  "runs.findingsItLeftOnA": "Bevindingen die hij op een Task achterliet",
  "runs.theSidecarsClaimsKeptOn":
    "De beweringen van de sidecar, bewaard op de Task onder Van reviewers in Review. Het zegel dekt ze niet.",
  "runs.onlyTheFirst200Are": "Alleen de eerste 200 worden gelezen.",
  "runs.onTask": "{path}:{line} ({side}){kept}: {text} {state}, op Task {taskId}.",
  "runs.namedBlock": "Genoemd Block",
  "runs.blockExit": "Block {id} · {status} · exit",
  "runs.notRecorded": "niet vastgelegd",
  "runs.ms": "{durationMs} ms",
  "runs.durationNotRecorded": "duur niet vastgelegd",
  "runs.storedInlineOutputOnlySpill":
    "Alleen direct opgeslagen uitvoer; overloopbestanden worden niet gelezen. In totaal {totalBytes} bytes vastgelegd.",
  "runs.outputWasTruncated": "De uitvoer is afgekapt.",
  "runs.recordedBlockFields": "Vastgelegde velden van het Block",
  "runs.thisRunNamesNoBlock": "Deze Run noemt geen Block.",
  "runs.theNamedBlockIsNot": "Het genoemde Block is niet beschikbaar: {blockId}.",
  "runs.threadEvents": "Gebeurtenissen van de Thread",
  "runs.theseAreTheThreadsEvents":
    "Dit zijn de gebeurtenissen van de Thread in opgeslagen volgorde, geen tijdlijn van oorzaak en gevolg van deze Run.",
  "runs.storedEventRowsReadLimit":
    "{eventRowsRead} opgeslagen gebeurtenissen gelezen, grens {eventLimit}; {n} gedecodeerd.",
  "runs.couldNotBeDecoded": "{unreadable} konden niet gedecodeerd worden.",
  "runs.theReadReachedItsLimit":
    "Het lezen bereikte zijn grens; er kunnen meer gebeurtenissen van de Thread zijn.",
  "runs.thisRunNamesNoThread": "Deze Run noemt geen Thread.",
  "runs.theThreadRecordIsNot": "De vastlegging van de Thread is er niet.",
  "runs.noThreadEventsWereRetained":
    "Bij dit lezen waren er geen gebeurtenissen van de Thread bewaard. De bewaartermijn heeft ze misschien opgeruimd; dit betekent niet dat er niets gebeurde.",
  "runs.handoff": "overdracht",
  "runs.observedTervinCouldNotStop": "waargenomen: Tervin kon deze actie niet tegenhouden",
  "runs.recordedEvent": "Vastgelegde gebeurtenis",

  // design/tervin/Sparkline.tsx
  "sparkline.noTokensReported": "geen tokens gemeld",

  // design/tervin/TabMenu.tsx
  "tabMenu.renameTab": "Tab hernoemen",
  "tabMenu.colour": "Kleur: {c}",
  "tabMenu.noColour": "Geen kleur",
  "tabMenu.group": "Groep…",
  "tabMenu.group2": "Groep: {g}",
  "tabMenu.leaveGroup": "Groep verlaten",
  "tabMenu.closeTab": "Tab sluiten",

  // design/tervin/Timeline.tsx
  "timeline.approvalRequested": "goedkeuring gevraagd",
  "timeline.at": "{kind} om {at}",
  "timeline.playhead": "Afspeelpositie",
  "timeline.pause": "Pauzeren",
  "timeline.play": "Afspelen",
  "timeline.playbackSpeedTimesPressTo": "Afspeelsnelheid, {speed} keer. Druk om te wisselen.",
  "timeline.playbackSpeed": "Afspeelsnelheid",
  "timeline.live": "Live",
  "timeline.scrubbed": "Verschoven",

  // design/tervin/Toast.tsx
  "toast.dismiss": "Wegklikken",

  // design/theme-file.ts
  "themefile.readAndNotKeptAs":
    "Gelezen en niet bewaard, omdat een palet er geen plek voor heeft: {dropped}.",
  "themefile.anIdMayHoldLowercase":
    "Een id mag kleine letters, cijfers, - en _ bevatten, begint met een letter of cijfer en is hooguit {mAXTHEMEID} tekens lang. {jSON} kan geen bestandsnaam zijn, en een palet wordt onder zijn id geëxporteerd.",
  "themefile.thatFileIsNotJson": "Dat bestand is geen JSON: {reason}",
  "themefile.lineOfThatFileIs":
    "Regel {what} van dat bestand is geen regel key = value, dus het is geen Ghostty-thema.",
  "themefile.thatFileSetsWhichTervin":
    "Dat bestand stelt {key} in, wat Tervin niet leest. Alleen een Ghostty-thema met niets dan kleuren wordt gelezen, dus een hele configuratie wordt geweigerd in plaats van half gebruikt.",
  "themefile.paletteIsNotOneOf":
    "\"palette = {value}\" is niet palette 0 tot en met 15 gevolgd door een kleur.",
  "themefile.thatFileSetsTwiceAnd":
    "Dat bestand stelt {slot} twee keer in, en er is niet te zeggen welke bedoeld was.",
  "themefile.thatFileGivesAsWhich": "Dat bestand geeft {slot} als {jSON}, en dat is geen #rrggbb-kleur.",
  "themefile.thatGhosttyThemeHasNo": "Dat Ghostty-thema heeft geen {missing}.",
  "themefile.thatFileIsNotA":
    "Dat bestand is geen property list met één dictionary, dus het is geen kleurenschema van iTerm2.",
  "themefile.thatFileHoldsWhichIs":
    "Dat bestand bevat {jSON}, en dat is geen kleur. Alleen een kleurenschema van iTerm2 wordt gelezen, dus een heel voorkeurenbestand wordt geweigerd in plaats van half gebruikt.",
  "themefile.thatFileGivesItsTwice":
    "Dat bestand geeft {slot} zijn {field} twee keer, en er is niet te zeggen welke bedoeld was.",
  "themefile.thatFileGivesWithoutA":
    "Dat bestand geeft {slot} zonder een rood, groen en blauw deel tussen 0 en 1.",
  "themefile.thatIterm2ColourSchemeHas": "Dat kleurenschema van iTerm2 heeft geen {missing}.",

  // design/themes.ts
  "themes.dark": "Donker",
  "themes.light": "Licht",
  "themes.aStoredTheme": "een bewaard thema",
  "themes.notAnObject": "geen object",
  "themes.noId": "geen id",
  "themes.paletteHasNoName": "palet {id} heeft geen naam",
  "themes.paletteHasNoNote": "palet {id} heeft geen notitie",
  "themes.paletteDoesNotSayWhether":
    "palet {id} zegt niet of het voor een donkere of een lichte achtergrond getekend is",
  "themes.paletteHasNoAnsiColours": "palet {id} heeft geen ANSI-kleuren",
  "themes.paletteIsNotAHex": "palet {id}: {key} is geen hexkleur",
  "themes.paletteBackgroundIsNotA": "palet {id}: background is geen hexkleur",
  "themes.paletteAnsiIsNotA": "palet {id}: ansi.{key} is geen hexkleur",
  "themes.moreThanCustomPalettesThe": "meer dan {mAXCUSTOMPALETTES} eigen paletten; de rest is niet geladen",
  "themes.paletteUsesTheIdOf": "palet {jSON} gebruikt het id van een ingebouwd palet",
  "themes.paletteUsesAnIdKept": "palet {jSON} gebruikt een id dat voor extensies bewaard is",
  "themes.paletteUsesAnIdKept2": "palet {jSON} gebruikt een id dat voor je Ghostty-configuratie bewaard is",
  "themes.paletteIsListedTwice": "palet {jSON} staat er twee keer in",

  // lib/api.ts
  "api.inThisWorktree": "in deze worktree",
  "api.inTheProjectOutsideThis": "in het project, buiten deze worktree",
  "api.inYourHomeDirectory": "in je thuismap",
  "api.outsideTheProject": "buiten het project",
  "api.inASystemDirectory": "in een systeemmap",
  "api.partOfThisLineCould":
    "Een deel van deze regel kon niet gelezen worden, omdat aanhalingstekens niet kloppen, dus een pad daarin staat niet in de lijst hieronder.",
  "api.isExpandedByTheShell":
    "`{text}` wordt door de shell uitgebreid, dus wat het noemt wordt bepaald nadat Tervin gekeken heeft.",
  "api.isASubstitutionSoWhat":
    "`{text}` is een substitutie, dus wat het noemt wordt door de shell bepaald en kan overal zijn.",
  "api.wasGivenARecursiveFlag":
    "`{program}` kreeg een recursieve vlag, dus het bereikt alles onder de paden hieronder, niet alleen de paden zelf.",
  "api.allowedByAGate": "Toegestaan door een gate",
  "api.refusedByAGate": "Geweigerd door een gate",
  "api.heldAndNobodyAnswered": "Vastgehouden, en niemand antwoordde",
  "api.observedNotGated": "Waargenomen, geen gate",
  "api.nothingAsked": "Niets gevraagd",
  "api.aGateThisBuildCannot": "Een gate die deze build niet kan lezen",
  "api.succeeded": "Geslaagd",
  "api.failed": "Mislukt",
  "api.interrupted": "Onderbroken",
  "api.endedUnobserved": "Geëindigd, niet waargenomen",
  "api.neverRan": "Nooit uitgevoerd",
  "api.anEndingThisBuildCannot": "Een einde dat deze build niet kan lezen",
  "api.endedNoExitStatus": "Geëindigd, geen exitstatus",

  // lib/arena.ts
  "arena.notObservedRunningInThis": "in dit venster niet als lopend waargenomen",
  "arena.tokensOnlyTok": "alleen tokens, {tokens} tok",
  "arena.notReported": "niet gemeld",

  // lib/board.ts
  "board.backlog": "Backlog",
  "board.inProgress": "Bezig",
  "board.reviewAndApproval": "Review en goedkeuring",
  "board.toDo": "Te doen",
  "board.inReview": "In review",
  "board.done": "Klaar",
  "board.workNobodyHasStartedHas": "werk waaraan niemand begonnen is heeft niets om na te kijken",
  "board.aHeldCardHasNot":
    "aan een vastgehouden kaart is niet gewerkt, dus er is geen resultaat om te beoordelen",
  "board.queuedForAnAgentIs": "klaarstaan voor een agent is niet hetzelfde als door een agent gedaan",
  "board.aBlockedCardIsUnblocked":
    "een geblokkeerde kaart wordt eerst vrijgemaakt en dan nagekeken, niet nagekeken terwijl ze vastzit",
  "board.thisMoveIsNotIn":
    "deze verplaatsing staat niet in de overgangstabel, en er is geen reden voor vastgelegd",

  // lib/broadcasttabs.ts
  "broadcasttabs.aShell": "een shell",
  "broadcasttabs.pane": "{name} (paneel {ids})",

  // lib/disclosure.ts
  "disclosure.guided": "Begeleid",
  "disclosure.standard": "Standaard",
  "disclosure.expert": "Expert",
  "disclosure.tervinHasNoLevelThat": "Tervin heeft geen niveau dat een veiligheidsvraag weghaalt.",
  "disclosure.yourDisclosureLevelWasStored":
    "Je uitlegniveau was opgeslagen als {quoted}, en dat is geen niveau dat Tervin heeft, dus {disclosure} is van kracht.{bypass} Er een kiezen in Instellingen vervangt het.",

  // lib/ghostty.ts
  "ghostty.aLaterLineReplacesIt": "Een latere regel vervangt hem.",
  "ghostty.aLaterLineClearsIt": "Een latere regel wist hem.",
  "ghostty.itCountsBytesAndTervin":
    "Het telt bytes en Tervin telt regels. scrollback-limit-lines wordt gebruikt.",
  "ghostty.programsInAPaneCan":
    "Programma's in een paneel kunnen in Tervin de muis gebruiken, en Muismeldingen aan of uit houdt dat per paneel tegen.",
  "ghostty.settingsAppearancePasteWithA":
    "Instellingen, Weergave, Plakken met een klik heeft de middelste knop. Tervin plakt met één knop.",
  "ghostty.aDimmedPaneFadesToward": "Een gedimd paneel vervaagt naar de eigen achtergrond van de terminal.",
  "ghostty.tervinAsksYouEachTime":
    "Tervin vraagt het je elke keer als een programma het klembord wil lezen, en geen bestand verandert dat.",
  "ghostty.whetherAProgramMayWrite":
    "Of een programma op het klembord mag schrijven wordt in Tervin gevraagd of geweigerd, en geen bestand verandert dat.",
  "ghostty.tervinsOwnQuestionBeforeA":
    "De eigen vraag van Tervin voor het plakken blijft, wat een bestand ook zegt.",
  "ghostty.tervinHasItsOwnSetting":
    "Tervin heeft er een eigen instelling voor, die niet van Ghostty wordt overgenomen.",
  "ghostty.tervinHasItsOwnSettings":
    "Tervin heeft eigen instellingen voor de bel, die niet van Ghostty worden overgenomen.",
  "ghostty.tervinLeavesWhatIsOver":
    "Tervin laat wat er van hele kolommen en rijen overblijft rechts en onderaan.",
  "ghostty.tervinDrawsThatSpaceAs": "Tervin tekent die ruimte als de eigen achtergrond van de terminal.",
  "ghostty.usedAsTheLeastTervin": "Gebruikt als {least}, het minste dat Tervin toestaat.",
  "ghostty.usedAsTheMostTervin": "Gebruikt als {most}, het meeste dat Tervin toestaat.",
  "ghostty.tervinTakesOnlyTheName":
    "Tervin neemt hier alleen de naam van een gewicht, zoals Light of SemiBold.",
  "ghostty.ofAFontsAxesTervin": "Van de assen van een lettertype stelt Tervin alleen het gewicht, wght, in.",
  "ghostty.itIsNotAWeight": "Het is geen gewicht.",
  "ghostty.ofAFontWithFixed": "Van een lettertype met vaste gewichten tekent Tervin het dichtstbijzijnde.",
  "ghostty.tervinCopiesToTheClipboard":
    "Tervin kopieert naar het klembord. Een tweede voor selecties heeft het niet.",
  "ghostty.ghosttyCopiesToASecond":
    "Ghostty kopieert hier naar een tweede klembord, dat Tervin niet heeft, dus er wordt niets gekopieerd.",
  "ghostty.itIsNotOneOf": "Het is geen waarde van Ghostty.",
  "ghostty.itAsksFirstAsV":
    "Het vraagt het eerst, zoals ⌘V doet, en niet zolang een programma de muis gebruikt.",
  "ghostty.aRightClickOpensThe": "Een rechterklik opent in Tervin het menu van het paneel, of plakt.",
  "ghostty.itIsNotAnOpacity": "Het is geen dekking.",
  "ghostty.dimmedByTheMostTervin": "Gedimd met {dim}%, het meeste dat Tervin toestaat.",
  "ghostty.itIsNotASize": "Het is geen grootte.",
  "ghostty.itIsNotANumber": "Het is geen aantal regels.",
  "ghostty.itIsNotAContrast": "Het is geen contrastverhouding.",
  "ghostty.itIsNotANumber2": "Het is geen aantal punten, of twee.",
  "ghostty.theLeftAndTheRight": "links en rechts",
  "ghostty.theTopAndTheBottom": "boven en onder",
  "ghostty.usedAsForBothTervin": "Gebruikt als {space} voor beide: Tervin heeft één getal voor {sides}.",
  "ghostty.tervinDrawsABlockA": "Tervin tekent een blok, een streep of een onderstreping.",
  "ghostty.itIsNotTrueOr": "Het is niet true of false.",
  "ghostty.line": "{config}, regel {line}",
  "ghostty.thisLine": "Deze regel",
  "ghostty.notUsed": "Niet gebruikt: {problem}.",
  "ghostty.tervinHasNoSettingFor": "Tervin heeft er geen instelling voor.",
  "ghostty.tervinsPaletteHoldsTheColours": "Het palet van Tervin bevat de kleuren 0 tot en met 15.",
  "ghostty.itHoldsACharacterA": "Het bevat een teken dat niet in de naam van een lettertype kan.",
  "ghostty.ghosttyUsesItOnlyWith":
    "Ghostty gebruikt het alleen met een font-family, en die is niet ingesteld.",
  "ghostty.theLineSetsTheWeight": "De regel {key} stelt het gewicht in.",
  "ghostty.tervinTakesTheBackgroundThe":
    "Tervin neemt de achtergrond, de tekst, de cursor en de kleuren 0 tot en met 15 uit een thema.",
  "ghostty.tervinStopsAtTheFirst": "Tervin stopt bij de eerste tab, waar Ghostty doorgaat naar de laatste.",
  "ghostty.tervinStopsAtTheLast": "Tervin stopt bij de laatste tab, waar Ghostty doorgaat naar de eerste.",
  "ghostty.tervinHasNoKeyTables":
    "Tervin heeft geen toetstabellen, waarin een toets iets anders betekent tot je de tabel verlaat.",
  "ghostty.thatActionTakesNoParameter": "Die actie neemt geen parameter.",
  "ghostty.itDoesNotSayBy": "Er staat niet bij hoeveel.",
  "ghostty.itWouldSendSomethingTo":
    "Het zou iets naar de terminal sturen, en zo'n toets neemt Tervin niet uit een bestand over.",
  "ghostty.withFewerTabsTervinSays": "Met minder tabs zegt Tervin dat, waar Ghostty naar de laatste gaat.",
  "ghostty.tervinsStepIs1": "De stap van Tervin is 1.",
  "ghostty.tervinsStepIsItsOwn": "Tervin heeft een eigen stap.",
  "ghostty.tervinsQuickTerminalHasA":
    "De quick terminal van Tervin heeft een eigen toets voor het hele systeem, in Instellingen, Toetsenbord.",
  "ghostty.copyIsMacossOwnC": "Kopiëren is in Tervin de ⌘C van macOS zelf.",
  "ghostty.tervinHasNoActionFor": "Tervin heeft er geen actie voor.",
  "ghostty.itAsksForTheKey":
    "Het vraagt de toets terug als er niets gebeurt, wat Tervin alleen doet bij het sluiten, verplaatsen en openen van een tab of paneel op nummer.",
  "ghostty.itClearsTheLinesAbove":
    "Het wist de regels erboven, en dat is gedaan. De eigen toetsen van Tervin blijven; Instellingen, Toetsenbord verandert ze.",
  "ghostty.theKeyItAddsAn": "De toets waaraan het een actie toevoegt wordt niet gebruikt.",
  "ghostty.tervinCannotGoOnIn": "Tervin kan niet verdergaan in een venster dat het net geopend heeft.",
  "ghostty.aChainLineAddsAn":
    "Een regel met chain voegt er een actie aan toe die Tervin niet heeft, en de helft ervan is niet wat je configuratie zegt.",
  "ghostty.itActsOnThePane": "Het werkt op het paneel dat op dat moment het toetsenbord heeft.",
  "ghostty.aKeyHeldSystemWide": "Een toets voor het hele systeem stel je in bij Instellingen, Toetsenbord.",
  "ghostty.tervinSendsAKeysAction": "Tervin stuurt de actie van een toets naar één paneel.",
  "ghostty.tervinDoesNotBothAct": "Tervin handelt niet op een toets én geeft hem door.",
  "ghostty.tervinsOwnKeysStaySettings":
    "De eigen toetsen van Tervin blijven; Instellingen, Toetsenbord verandert ze.",
  "ghostty.tervinCannotNameThatKey": "Tervin kan die toets niet benoemen.",
  "ghostty.escapeLetsGoOfA": "Escape laat in Tervin een reeks toetsen los.",
  "ghostty.tervinHasNoActionThat": "Tervin heeft geen actie die niets doet.",
  "ghostty.youChoseTheKeyFor": "Je koos in Tervin zelf de toets voor {label}.",
  "ghostty.youGaveToInTervin": "Je gaf {keys} in Tervin aan {label}.",
  "ghostty.yourGhosttyConfigCouldNot": "Je Ghostty-configuratie kon niet gelezen worden: {e}",
  "ghostty.tervinIsUsingYourGhostty":
    "Tervin gebruikt je Ghostty-configuratie. Instellingen, Weergave zegt wat eruit is overgenomen en zet het uit.",
  "ghostty.tervinCanUseYourGhostty":
    "Tervin kan je Ghostty-configuratie gebruiken: het lettertype, het thema, de cursor, de scrollback en de toetsen. Zet het aan in Instellingen, Weergave.",

  // lib/hostinstall.ts
  "hostinstall.installOnMuse": "{plugin} installeren op Muse",
  "hostinstall.installOn": "{plugin} installeren op {host}",
  "hostinstall.activateOnMuse": "{plugin} activeren op Muse",

  // lib/keymap.ts
  "keymap.newPane": "Nieuw paneel",
  "keymap.splitRight": "Naar rechts splitsen",
  "keymap.splitDown": "Naar beneden splitsen",
  "keymap.closePane": "Paneel sluiten",
  "keymap.focusNextPane": "Focus op volgend paneel",
  "keymap.focusPreviousPane": "Focus op vorig paneel",
  "keymap.focusPaneLeft": "Focus op paneel links",
  "keymap.focusPaneRight": "Focus op paneel rechts",
  "keymap.focusPaneUp": "Focus op paneel boven",
  "keymap.focusPaneDown": "Focus op paneel onder",
  "keymap.moveDividerLeft": "Scheiding naar links verplaatsen",
  "keymap.moveDividerRight": "Scheiding naar rechts verplaatsen",
  "keymap.moveDividerUp": "Scheiding omhoog verplaatsen",
  "keymap.moveDividerDown": "Scheiding omlaag verplaatsen",
  "keymap.undoLayoutChange": "Wijziging van de indeling ongedaan maken",
  "keymap.redoLayoutChange": "Wijziging van de indeling opnieuw doen",
  "keymap.evenOutPanes": "Panelen even groot maken",
  "keymap.focusWaitingPane": "Focus op wachtend paneel",
  "keymap.swapPaneWithNext": "Paneel wisselen met het volgende",
  "keymap.movePaneLeft": "Paneel naar links verplaatsen",
  "keymap.movePaneRight": "Paneel naar rechts verplaatsen",
  "keymap.movePaneUp": "Paneel omhoog verplaatsen",
  "keymap.movePaneDown": "Paneel omlaag verplaatsen",
  "keymap.duplicatePane": "Paneel dupliceren",
  "keymap.reopenClosedTabOrPane": "Gesloten tab of paneel heropenen",
  "keymap.detachPaneToNewTab": "Paneel losmaken naar een nieuwe tab",
  "keymap.floatPaneOrPutBack": "Paneel laten zweven of terugzetten",
  "keymap.dockPaneLeft": "Paneel links vastzetten",
  "keymap.dockPaneRight": "Paneel rechts vastzetten",
  "keymap.dockPaneBottom": "Paneel onderaan vastzetten",
  "keymap.focusFloatingOrDocked": "Focus op zwevend of vastgezet",
  "keymap.newSpace": "Nieuwe ruimte",
  "keymap.nextSpace": "Volgende ruimte",
  "keymap.previousSpace": "Vorige ruimte",
  "keymap.newTabInThisSplit": "Nieuwe tab in deze splitsing",
  "keymap.joinAnotherSplitsTabs": "Bij de tabs van een andere splitsing voegen",
  "keymap.leaveThisSplitsTabs": "De tabs van deze splitsing verlaten",
  "keymap.movePaneToNewWindow": "Paneel naar nieuw venster verplaatsen",
  "keymap.moveTabToNewWindow": "Tab naar nieuw venster verplaatsen",
  "keymap.newTab": "Nieuwe tab",
  "keymap.newTabInAGit": "Nieuwe tab in een Git-worktree",
  "keymap.newTerminal": "Nieuwe terminal",
  "keymap.newWindow": "Nieuw venster",
  "keymap.closeTab": "Tab sluiten",
  "keymap.nextTab": "Volgende tab",
  "keymap.previousTab": "Vorige tab",
  "keymap.cycleTabs": "Door de tabs lopen",
  "keymap.cycleTabsBackwards": "Terug door de tabs lopen",
  "keymap.moveTabEarlier": "Tab naar voren verplaatsen",
  "keymap.moveTabLater": "Tab naar achteren verplaatsen",
  "keymap.commandPalette": "Opdrachtenpalet",
  "keymap.palettePreviousChord": "Palet, vorige toetscombinatie",
  "keymap.findInTerminal": "Zoeken in de terminal",
  "keymap.searchEverywhere": "Overal zoeken",
  "keymap.savedCommands": "Opgeslagen opdrachten",
  "keymap.jumpToADirectory": "Naar een map springen",
  "keymap.commandHistory": "Opdrachtgeschiedenis",
  "keymap.describeACommand": "Een opdracht beschrijven",
  "keymap.dictateOrStop": "Dicteren of stoppen",
  "keymap.pasteHistory": "Plakgeschiedenis",
  "keymap.findNext": "Volgende zoeken",
  "keymap.findPrevious": "Vorige zoeken",
  "keymap.keyboardReference": "Toetsenoverzicht",
  "keymap.closeOverlay": "Venster sluiten",
  "keymap.pinTheAgentsPanel": "Het zijpaneel Agents vastzetten",
  "keymap.toggleFileExplorer": "Bestandsverkenner in- of uitklappen",
  "keymap.hideOrShowTabStrip": "Tabstrook verbergen of tonen",
  "keymap.settings": "Instellingen",
  "keymap.terminalSurface": "Terminal openen",
  "keymap.boardSurface": "Board openen",
  "keymap.agentsSurface": "Agents openen",
  "keymap.reviewSurface": "Review openen",
  "keymap.historySurface": "Geschiedenis openen",
  "keymap.graphSurface": "Graph openen",
  "keymap.usageSurface": "Gebruik openen",
  "keymap.diagnosticsSurface": "Diagnose openen",
  "keymap.settingsSurface": "Instellingen openen",
  "keymap.connections": "Verbindingen",
  "keymap.newThread": "Nieuwe Thread",
  "keymap.switchAgentProfile": "Van agentprofiel wisselen",
  "keymap.interruptTheCurrentTurn": "De huidige beurt onderbreken",
  "keymap.denyThisPanesRequest": "Het verzoek van dit paneel weigeren",
  "keymap.interruptFromComposer": "Onderbreken vanuit het invoerveld",
  "keymap.cycleAgentMode": "Volgende agentmodus",
  "keymap.sendToAgent": "Naar de agent sturen",
  "keymap.routeToAgentOrTerminal": "Naar agent of terminal sturen",
  "keymap.selectAll": "Alles selecteren",
  "keymap.clearTerminal": "Terminal wissen",
  "keymap.copyWithLinesJoined": "Kopiëren met regels samengevoegd",
  "keymap.showACoveredValue": "Een afgedekte waarde tonen",
  "keymap.toggleMouseReporting": "Muismeldingen aan of uit",
  "keymap.increaseFontSize": "Lettertype groter",
  "keymap.decreaseFontSize": "Lettertype kleiner",
  "keymap.resetFontSize": "Lettergrootte herstellen",
  "keymap.completeThisCommand": "Deze opdracht aanvullen",
  "keymap.broadcastInputToThisTab": "Invoer naar deze hele tab uitzenden",
  "keymap.viModeScrollback": "Scrollback met vi-toetsen",
  "keymap.hintLinksPathsAndHashes": "Hints bij links, paden en hashes",
  "keymap.takeSuggestedWord": "Voorgesteld woord overnemen",
  "keymap.ignoreThisSuggestion": "Dit voorstel negeren",
  "keymap.previousBlock": "Vorig Block",
  "keymap.nextBlock": "Volgend Block",
  "keymap.previousBookmark": "Vorige bladwijzer",
  "keymap.nextBookmark": "Volgende bladwijzer",
  "keymap.aSpaceAtEitherEnd":
    "Een spatie aan het begin of einde zou in het label niet te zien zijn. Schrijf \\x20 waar je daar een spatie bedoelt, zodat de rij toont wat hij stuurt.",
  "keymap.xNeedsTwoHexDigits": "\\x heeft twee hexcijfers nodig, zoals in \\x1b.",
  "keymap.xIsPastTheOne":
    "\\x{hex} valt buiten het bereik van één byte dat deze reeks dekt (00–7F). Schrijf voor een codepunt daarboven \\uXXXX, of het teken zelf.",
  "keymap.uNeedsFourHexDigits": "\\u heeft vier hexcijfers nodig, zoals in \\u00e9.",
  "keymap.uIsHalfOfA":
    "\\u{hex} is de helft van een surrogaatpaar, dat geen enkele UTF-8-reeks alleen kan dragen. Schrijf het teken zelf.",
  "keymap.theTextEndsInA": "De tekst eindigt op een losse backslash. Schrijf \\\\ voor een letterlijke.",
  "keymap.isNotAnEscapeThis":
    "\\{next} is geen reeks die dit veld leest. De hele lijst: \\\\, \\r, \n, \\t, \\xHH en \\uXXXX.",
  "keymap.goToATabBy": "Naar een tab gaan op positie",
  "keymap.goToTab": "Ga naar tab {arg}",
  "keymap.sendTextToThePane": "Tekst naar het paneel sturen",
  "keymap.theTextAsItWill":
    "De tekst zoals ze verstuurd wordt, met elke byte zichtbaar: gewone tekens plus \\\\, \\r, \n, \\t, \\xHH (00-7F) en \\uXXXX. Er wordt niets aan toegevoegd, dus een toets die Return moet indrukken eindigt op \\r.",
  "keymap.then": "dan {label}",
  "keymap.movesToTheStartOf": "gaat naar het begin van de regel",
  "keymap.interruptsTheRunningCommand": "onderbreekt de lopende opdracht",
  "keymap.signalsEndOfFile": "meldt het einde van het bestand",
  "keymap.movesToTheEndOf": "gaat naar het einde van de regel",
  "keymap.killsToTheEndOf": "wist tot het einde van de regel",
  "keymap.searchesHistoryBackwards": "zoekt terug in de geschiedenis",
  "keymap.killsTheLine": "wist de regel",
  "keymap.deletesTheWordBeforeThe": "verwijdert het woord voor de cursor",
  "keymap.suspendsTheRunningCommand": "zet de lopende opdracht stil",
  "keymap.anOverlayIsAField": "zo'n venster is een veld met een lijst eronder",
  "keymap.theComposerIsABox": "het invoerveld is waar je een prompt typt",
  "keymap.aChordWithNoModifier":
    "Een toets zonder extra toets erbij is gewoon typen, en {field}: de toets zou deze actie beantwoorden in plaats van het veld te bereiken. {advice}",
  "keymap.aBindingHereWouldTake":
    "{named} Een toewijzing hier zou de toets bij de terminal weghalen. {advice}",
  "keymap.aChordWithNoModifier2":
    "Een toets zonder extra toets erbij is gewoon typen, en de terminal zou de toets nooit krijgen. {advice}",
  "keymap.ctrlAtAShellPrompt":
    "Ctrl-{chord} {taken} bij een shell-prompt. Hier toewijzen haalt dat bij de terminal weg.",
  "keymap.isNotAValidChord": "“{keys}” is geen geldige toetscombinatie of reeks ervan.",

  // lib/layouts.ts
  "layouts.theTerminalProfileIsNo":
    "Het terminalprofiel {profileId} staat niet meer in terminals.toml, dus {titles} in “{name}” openen zonder thema en lettertype daarvan. Wat ze uitvoeren verandert niet: de opdracht, map en omgeving zijn bij de configuratie bewaard.",
  "layouts.and": "{quoted} en {quoted2}",
  "layouts.aControlCharacterWhichA": "een besturingsteken, dat een regeleditor als toets leest",
  "layouts.aBidirectionalFormattingCharacterWhich":
    "een opmaakteken voor schrijfrichting, dat de volgorde verandert waarin de opdracht getekend wordt",
  "layouts.aLineOrParagraphSeparator":
    "een regel- of alineascheiding, die een weergave als regeleinde kan tekenen",
  "layouts.aLoneSurrogateHalfOf": "een los surrogaat, een half teken, dat als U+FFFD getypt zou worden",
  "layouts.notTypedItHoldsThe":
    "Niet getypt: er staat {named} in. Het paneel opent zonder dat er iets getypt is.",
  "layouts.tab": "Tab {index},",
  "layouts.theRepositoryRoot": "de hoofdmap van de repository",
  "layouts.thisLayoutIsNotValid": "Deze indeling is geen geldige JSON, dus er opent niets uit.",
  "layouts.thisLayoutDoesNotName":
    "Deze indeling noemt geen versie die deze build leest, dus er opent niets uit.",
  "layouts.thisLayoutsSoNothingIn": "Deze indeling is niet te gebruiken: {problem}. Er opent niets uit.",
  "layouts.thisLayoutHasNoList": "Deze indeling heeft geen lijst met panelen, dus er opent niets uit.",
  "layouts.thisLayoutDefinesMoreThan":
    "Deze indeling definieert meer dan {mAXCOMMITTEDPANES} panelen ({n}), dus er opent niets uit: het overzicht noemt elk paneel, en zo'n lange lijst leest niemand.",
  "layouts.paneOfThisLayoutHas": "Paneel {index} van deze indeling heeft geen id, dus er opent niets uit.",
  "layouts.thisLayoutDefinesThePane": "Deze indeling definieert het paneel",
  "layouts.moreThanOnceSoNothing":
    "meer dan eens, dus er opent niets uit: het overzicht kon niet zeggen welke definitie zou openen.",
  "layouts.thisLayoutHasNoList2": "Deze indeling heeft geen lijst met tabs, dus er opent niets uit.",
  "layouts.tabOfThisLayoutHas":
    "Tab {index} van deze indeling heeft geen leesbare boom, dus er opent niets uit.",
  "layouts.thisLayoutsTreesHoldMore":
    "De bomen van deze indeling hebben meer dan {mAXCOMMITTEDNODES} knopen, dus er opent niets uit.",
  "layouts.tabSTreeIsNested":
    "De boom van tab {index} is meer dan {mAXCOMMITTEDDEPTH} niveaus diep, dus er opent niets uit deze indeling.",
  "layouts.thisTabHoldsNoOther": "Deze tab heeft geen ander paneel en wordt dus niet geopend.",
  "layouts.which": ", die",
  "layouts.aPaneOpensInOne": ". Een paneel opent in maar één tab, dus het opent daar.{notOpened}",
  "layouts.whichThisLayoutDoesNot":
    ", dat deze indeling niet definieert, dus dat deel van de boom is weggelaten.{notOpened}",
  "layouts.holdsNoPaneSoIt": "heeft geen paneel en wordt dus niet geopend.",
  "layouts.opensInAnotherWindowNumber": "opent in een ander venster, nummer {number} van deze indeling.",
  "layouts.putsPanesBehindOneAnother":
    "zet panelen achter elkaar in één splitsing, dus niet elk paneel hier is bij het openen te zien.",
  "layouts.hasASplitWhoseWritten":
    "heeft een splitsing waarvan de opgeschreven delen niet één positief getal per deel zijn, dus die splitsing krijgt gelijke delen.",
  "layouts.hasATitleHoldingA":
    "heeft een titel met een codepunt dat hier als reeks getekend is, dus hij opent met de titel Shell.",
  "layouts.thePane": "Het paneel",
  "layouts.isDefinedAndNoTab": "is gedefinieerd en geen tab noemt het, dus het opent niet.",
  "layouts.andItsCommandIsTyped": ", en de opdracht ervan wordt daar getypt.",
  "layouts.climbsOutOfTheRepository": "leidt buiten de repository, dus dit paneel opent in {place},",
  "layouts.thisPaneOpensAt": "Dit paneel opent in {place},",
  "layouts.itsNameOrTitleHolds":
    "De naam of titel bevat een codepunt dat hier als reeks getekend is, dus het opent met de naam Shell in plaats van dat mee te nemen naar de kop en de tabstrook.",
  "layouts.noTabInThisLayout":
    "Geen tab in deze indeling heeft een paneel dat kan openen, dus er opent niets.",

  // lib/linediff.ts
  "linediff.theseTwoDifferOverLines":
    "Deze twee verschillen over {n} regels aan de ene kant en {n2} aan de andere, en dat is meer dan Tervin naast elkaar legt. Beide versies staan hieronder, niet uitgelijnd. Er is in geen van beide iets geschreven.",

  // lib/links.ts
  "links.open": "{what} openen",
  "links.composeTo": "Bericht schrijven aan {what}",
  "links.openAtLine": "{what} openen op regel {what2}",
  "links.openAt": "{what} openen op {what2}:{what3}",
  "links.openAtLine2": "{path} openen op regel {what}",
  "links.openHttpLocalhost": "http://localhost:{port} openen",
  "links.searchFor": "Zoeken naar {what}",
  "links.openIssue": "Issue {what} openen",
  "links.showCommit": "Commit {text} tonen",
  "links.commitHash": "commithash",
  "links.emailAddress": "e-mailadres",
  "links.issueReference": "verwijzing naar een issue",
  "links.stackFrame": "stackframe",
  "links.thisPasteContainsLinesWithout":
    "Deze plaktekst heeft {lines} regels. Zonder bracketed paste voert de shell elke regel uit zodra hij aankomt.",
  "links.thisPasteIsCharacters": "Deze plaktekst is {length} tekens lang.",

  // lib/markdown.ts
  "markdown.thisLinkHasNoDestination": "Deze link heeft geen bestemming.",
  "markdown.thisLinksDestinationContainsControl": "De bestemming van deze link bevat besturingstekens.",
  "markdown.thisLinkStartsWithAnd": "Deze link begint met // en noemt een host in plaats van een pad.",
  "markdown.isNotASchemeTervin": "{name}: is geen schema dat Tervin opent.",

  // lib/overlap.ts
  "overlap.youInYourProjectDirectory": "jij, in je projectmap",
  "overlap.anAgent": "een agent",
  "overlap.on": "{by} aan {taskKey}",
  "overlap.yourProjectDirectory": "Je projectmap",
  "overlap.anAgentsCopy": "De kopie van een agent",
  "overlap.on2": "{who} met {runtimeName}",
  "overlap.yourProjectDirectory2": "je projectmap",
  "overlap.theCopyOfTheRepo": "de kopie van de repo waarin {checkout} werkt",
  "overlap.filesAlsoChangedBy": "{n, plural, one {# bestand} other {# bestanden}} ook gewijzigd door {who}",

  // lib/panes.ts
  "panes.sideBySide": "naast elkaar",
  "panes.stacked": "onder elkaar",
  "panes.grid": "raster",
  "panes.columnsThatScroll": "kolommen die schuiven",
  "panes.mainAndStack": "hoofdpaneel en stapel",

  // lib/pasteboard.ts

  // lib/placement.ts
  "placement.tervinStartedThisThreadIn":
    "Tervin startte deze Thread in {path}, en de runtime meldt dat hij in {reportedCwd} werkt.",
  "placement.thoseDisagreeSoTervinDoes":
    "Die spreken elkaar tegen, dus Tervin zegt niet in welke bestanden de bewerkingen terechtkomen.",
  "placement.notWhereItStarted": "niet waar hij begon",
  "placement.editingTheProjectDirectoryDirectly":
    "Bewerkt de projectmap rechtstreeks. Een andere Thread die dezelfde bestanden bewerkt geeft conflicten.",
  "placement.sharedTree": "gedeelde boom",
  "placement.tervinCutThisThreadA":
    "Tervin maakte voor deze Thread een worktree op {branch}, en de runtime meldt dat hij in {reportedCwd} werkt.",
  "placement.thoseDisagreeSoTervinDoes2":
    "Die spreken elkaar tegen, dus Tervin beweert niet dat de bewerkingen van deze Thread gescheiden zijn van je eigen boom.",
  "placement.notInItsWorktree": "niet in zijn worktree",
  "placement.workingInItsOwnWorktree":
    "Werkt in een eigen worktree op {branch}. Wijzigingen die niet gecommit zijn blijven bewaard als deze Thread stopt.",
  "placement.itWasCheckedOutAt":
    "Hij is uitgecheckt op HEAD, dus werk dat je niet gecommit hebt zit er niet in.",

  // lib/renderer.ts
  "renderer.rendererPinnedToInSettings": "Renderer in de instellingen vastgezet op {forced}.",
  "renderer.thePreviousRunStoppedResponding":
    "De vorige keer reageerde Tervin niet meer met de renderer {attempted}, dus Tervin is overgestapt op {next}. Instellingen → Weergave kan een renderer vastzetten.",

  // lib/reviewvoice.ts
  "reviewvoice.reviewVoiceWasStoppedAfter":
    "review-voice is na {stoppedAfterSecs} s gestopt; of het zijn opslag veranderde is niet bekend.",
  "reviewvoice.reviewVoiceWasEndedBy": "review-voice is door een signaal beëindigd.",
  "reviewvoice.reviewVoiceExited": "review-voice stopte met exit {exit}.",

  // lib/runrecord.ts
  "runrecord.neverRunFromTervin": "Nooit vanuit Tervin uitgevoerd",
  "runrecord.atStepOf": "bij stap {what} van {steps}",
  "runrecord.refusedBeforeAnythingWasSubmitted": "Geweigerd voordat er iets was ingediend",
  "runrecord.failedExit": "Mislukt{where}, exit {exitCode} · {took}",
  "runrecord.stoppedWaiting": "Gestopt met wachten{where} · {took}",
  "runrecord.refusedSeveralCommandLines": "Geweigerd{where}: meer dan één opdrachtregel",
  "runrecord.paneStoppedReporting": "Paneel meldde niets meer{where} · {took}",

  // lib/scrollback.ts
  "scrollback.scrollbackViMode": "Scrollback met vi-toetsen",
  "scrollback.lineOf": "regel {line} van {total}",
  "scrollback.selectingLines": "regels worden geselecteerd",
  "scrollback.pending": "{pending} afwachtend",

  // lib/session.ts
  "session.tabsSplitsEachPanesDirectory":
    "Tabs, splitsingen, de map van elk paneel en de recente uitvoer komen bij het starten terug.",
  "session.recentOutputIsSavedUnencrypted":
    "Recente uitvoer wordt onversleuteld bewaard, elke 30 seconden zolang een paneel iets afdrukt, in dezelfde lokale database als Blocks, en verdwijnt na dezelfde bewaartermijn. Dit uitzetten verwijdert haar en zegt of dat lukte.",
  "session.aPaneWhoseSessionThe":
    "Een paneel waarvan de daemon de sessie nog heeft, komt lopend terug, onder een regel die zegt dat de sessie erboven leeft; een paneel dat hij niet kan teruggeven start een nieuwe shell onder de oude uitvoer, onder de regel die zegt dat er erboven niets loopt. Elk paneel zegt welk van de twee het is.",
  "session.theProcessesDoNotThey":
    "De processen niet; die stopten met de app, dus elk paneel start een nieuwe shell onder de oude uitvoer, en zegt dat.",

  // lib/severity.ts
  "severity.refused": "Geweigerd",
  "severity.error": "Fout",
  "severity.warning": "Waarschuwing",

  // lib/steprunner.ts
  "steprunner.tervinDidNotSayWhich":
    "Tervin zei niet voor welke map over deze stap beslist is. Start hem opnieuw.",
  "steprunner.theStepsAfterItWere":
    "{n, plural, one {De # stap erna is} other {De # stappen erna zijn}} niet ingediend.",
  "steprunner.stepsRanAndEachOne":
    "{name}: {n, plural, one {# stap is uitgevoerd en is geslaagd} other {# stappen zijn uitgevoerd en alle zijn geslaagd}}.",
  "steprunner.wasNotStarted": "{name} is niet gestart. {reason}",
  "steprunner.stoppedBeforeNothingWasSubmitted":
    "{name} stopte voor {where}: {reason} Er is niets voor ingediend.{rest}",
  "steprunner.stoppedAt": "{name} stopte bij {where}: {describeFailure}{rest}",
  "steprunner.stoppedWaitingAtNoBlock":
    "{name} stopte met wachten bij {where}: er kwam geen Block voor binnen {n, plural, one {# minuut} other {# minuten}}. Het loopt misschien nog in het paneel. Er is niets beëindigd, en verder niets ingediend.{rest}",
  "steprunner.stoppedAtFinishedInThis":
    "{name} stopte bij {where}: `{command}` eindigde in dit paneel en de run had dat niet ingediend, dus wat het paneel doet is niet meer deze reeks.{rest}",
  "steprunner.stoppedBeforeItIsCommand":
    "{name} stopte voor {where}: het zijn {n, plural, one {# opdrachtregel} other {# opdrachtregels}}, en het programma in dit paneel heeft bracketed paste niet aangezet, dus ze zouden aankomen als {n, plural, one {# aparte opdracht} other {# aparte opdrachten}} in plaats van als één stap. Er is niets voor ingediend.{rest}",
  "steprunner.stoppedAt2": "{name} stopte bij {where}: {reason}{rest}",
  "steprunner.wasCancelledAtNothingAfter":
    "{name} is bij {where} geannuleerd. Er is daarna niets ingediend; wat al in het paneel liep, loopt nog.{rest}",
  "steprunner.exit": "{status} · exit {exitCode}",
  "steprunner.beingChecked": "wordt gecontroleerd",
  "steprunner.waitingForPermission": "wacht op toestemming",
  "steprunner.waitingItsTurn": "wacht op zijn beurt",
  "steprunner.notSubmitted": "niet ingediend",
  "steprunner.theSequence": "de reeks",
  "steprunner.stepOf": "stap {what} van {n}, `{command}`",
  "steprunner.waitingForPermissionFor": "wacht op toestemming voor",
  "steprunner.finishedAt": "eindigde bij",
  "steprunner.itFailed": "hij is mislukt.",
  "steprunner.itExited": "hij stopte met exit {exitCode}.",
  "steprunner.itWasInterrupted": "hij is onderbroken.",
  "steprunner.tervinCouldNotTellWhether": "Tervin kon niet zeggen of hij slaagde, dus de reeks stopte daar.",
  "steprunner.thisPaneHasNoShell":
    "In dit paneel draait geen shell, dus er is niets om een reeks aan te geven.",
  "steprunner.aSequenceStopsOnThe":
    "Een reeks stopt bij de eerste stap die niet slaagt, en dit paneel kan niet melden wat een stap deed. {reason}",
  "steprunner.containsTheControlCharacterWhich":
    "{which} bevat het besturingsteken {control}, waar een terminal op handelt als op een toets in plaats van het als tekst te typen, dus het zou niet aankomen als de ene opdracht die er staat.",
  "steprunner.containsWhichIsNotDrawn":
    "{which} bevat {unseen}, en dat wordt niet als zichzelf getekend waar de stap genoemd is, dus wat er liep zou niet de getoonde regel zijn.",
  "steprunner.isCommandLinesAndTervin":
    "{which} is {n, plural, one {# opdrachtregel} other {# opdrachtregels}}, en Tervin dient een stap als één regel in: de regeleinden zouden elk een Return zijn, of als toetsen gelezen worden door een editor die Tervin niet kan zien. Voer hem zelf uit, of splits hem in stappen.",
  "steprunner.isBlankSoItsReturn":
    "{which} is leeg, dus de Return zou uitvoeren wat er bij de prompt getypt staat.",
  "steprunner.thisSequenceHasNoSteps": "Deze reeks heeft geen stappen.",
  "steprunner.stepOf2": "Stap {what} van {n}",
  "steprunner.tervinHasNoWayTo": "Tervin kan niet meer in dit paneel schrijven.",
  "steprunner.theSequenceEndedBeforeThis": "De reeks “{name}” eindigde voordat dit beantwoord was.",
  "steprunner.tervinRulesCouldNotBe": "Tervin Rules kon niet naar deze stap gevraagd worden: {reason}",
  "steprunner.thePermissionRequestWasDenied": "Het verzoek om toestemming is geweigerd.",
  "steprunner.thisStepWasEditedTimes":
    "Deze stap is {mAXEDITSPERSTEP} keer bewerkt zonder goedgekeurd te worden.",
  "steprunner.theEditedCommand": "De bewerkte opdracht",
  "steprunner.thePermissionRequestCameBack":
    "Het verzoek om toestemming kwam terug als “{result}”, en dat is geen antwoord waar deze build iets mee kan.",

  // lib/store.ts
  "store.terminalFirst": "Terminal voorop",
  "store.terminalInspectorClosed": "Terminal, inspector dicht",
  "store.missionControl": "Controlekamer",
  "store.agentsNoInspectorBesideIt": "Agents, geen inspector ernaast",
  "store.reviewDesk": "Reviewtafel",
  "store.reviewInspectorOpen": "Review, inspector open",
  "store.debugBench": "Werkbank",
  "store.diagnosticsInspectorOpen": "Diagnose, inspector open",
  "store.panesInTabs": "panelen in {tabs} tabs",
  "store.broadcast": "Uitzending · {total} {panes}",
  "store.oneShellHasExited": "één shell is gestopt",
  "store.shellsHaveExited": "{exited} shells zijn gestopt",
  "store.oneHasNoSessionYet": "één heeft nog geen sessie",
  "store.haveNoSessionYet": "{starting} hebben nog geen sessie",
  "store.oneHasLostItsSupervisor": "één is zijn supervisor kwijt",
  "store.haveLostTheirSupervisor": "{lost} zijn hun supervisor kwijt",
  "store.broadcastOf": "Uitzending · {reachable} van {total} {panes}; {why}",
  "store.broadcastIsOnWhatYou":
    "Uitzenden staat aan: wat je typt in een paneel dat meedoet, gaat naar elk paneel dat meedoet tegelijk. Er zit geen gate voor, en geplakte tekst die je één keer bevestigt gaat naar allemaal. Nieuwe panelen doen niet mee; zet het uit en weer aan om ze op te nemen.",
  "store.broadcastIsHoldingAPane":
    "Uitzenden wacht: een paneel dat meedoet leest invoer zonder die te tonen (een vraag om een wachtwoord), dus niets wat je typt bereikt de andere. Het gaat verder als die vraag beantwoord is.",
  "store.aShell": "een shell",
  "store.n1PaneRunningAnAgent": "1 paneel waarin een agent draait is weggelaten: {agents}.",
  "store.panesRunningAnAgentWere": "{n} panelen waarin een agent draait zijn weggelaten: {agents}.",
  "store.n1PaneOnTheAlternate": "1 paneel op het alternatieve scherm is weggelaten: {fullScreen}.",
  "store.panesOnTheAlternateScreen": "{n} panelen op het alternatieve scherm zijn weggelaten: {fullScreen}.",
  "store.thisMachine": "deze machine",
  "store.theWindowIsTooNarrow":
    "Het venster is te smal om de inspector naast de terminal te zetten zonder de terminal onder 80 kolommen te brengen. Maak het venster breder en de inspector komt terug als hij open was.",
  "store.theAgentsSurfaceIsThe":
    "Agents ís de Thread, dus de inspector heeft ernaast niets toe te voegen. Bij elk ander onderdeel opent hij wel.",
  "store.sWorktreeIsNotOn":
    "De worktree van {title}, {worktree}, staat niet meer op schijf, dus daar is geen terminal geopend. {reason}",
  "store.nothingToDetachThisPane": "Niets om los te maken: dit paneel is het enige in zijn tab.",
  "store.broadcastNeedsASecondPane":
    "Uitzenden heeft een tweede paneel in deze tab nodig: het geldt voor de panelen die open zijn als je het aanzet, en panelen die je later opent doen niet mee.",
  "store.broadcastWasNotSwitchedOn":
    "Uitzenden is niet aangezet: er zijn minstens twee panelen nodig die niet worden weggelaten, en deze tab heeft er {n}. {leftOut}",
  "store.whatYouTypeInThis": "Wat je in dit paneel typt bereikt alleen dit paneel.",
  "store.focusOneAndChooseIn": "Ga naar een ervan en kies “{add}” in het palet om het toe te voegen.",
  "store.moreWereAlsoRefused": "Nog {n} werden ook geweigerd.",
  "store.customPalettesLoadedRefused":
    "{n, plural, one {# eigen palet} other {# eigen paletten}} geladen. Geweigerd: {first}.{more}",
  "store.moreWereAlsoBroughtForward": "Nog {n} werden ook meegenomen.",
  "store.theStoredWindowThemeIs":
    "Het bewaarde vensterthema {jSON} heeft deze build niet, dus het venster is donker. Kies een thema in Instellingen → Weergave.",
  "store.theStoredTerminalPaletteIs":
    "Het bewaarde terminalpalet {jSON} is hier niet geïnstalleerd, dus panelen worden in {findPalette} getekend. Kies er een in Instellingen → Weergave om het te vervangen.",
  "store.tervinCouldNotReadWhat":
    "Tervin kon niet lezen welk werk het deze sessie op de achtergrond deed, dus het overzicht noemt er niets van. {reason}",
  "store.aProgramOnAskedTo":
    "Een programma op {where} vroeg om {bytes} bytes naar het klembord te schrijven. Schrijven naar het klembord staat op Weigeren, dus er is niets geschreven.",
  "store.aProgramOnWroteTo":
    "Een programma op {where} schreef naar het klembord. Je staat deze host altijd toe; Instellingen → Tervin Rules maakt dat ongedaan.",
  "store.aProgramOnAskedTo2":
    "Een programma op {where} vroeg om {bytes} bytes naar het klembord te schrijven. Je staat deze host toe, maar het systeem weigerde het, dus het klembord is niet veranderd. Het venster moet de focus hebben om te kunnen schrijven.",
  "store.theClipboardWriteFromWas":
    "Schrijven naar het klembord vanaf {host} was toegestaan, maar het systeem weigerde het, dus het klembord is niet veranderd. Een webview kan er niet naar schrijven zolang het venster geen focus heeft.",
  "store.thereIsNoTerminalProfile": "Er is geen terminalprofiel met de naam {id}.",
  "store.couldNotBeRead": "{name} kon niet gelezen worden: {reason}",
  "store.isStoredAsALaunch":
    "{name} is bewaard als startconfiguratie en is dat niet meer. Vergeet hem en bewaar de opstelling opnieuw.",
  "store.aLaunchConfigurationNeedsA": "Een startconfiguratie heeft een naam nodig.",
  "store.thereIsNothingHereThat":
    "Er is hier niets dat heropend kan worden, dus er valt niets te bewaren. Een paneel waarin een agent draait is niet te herstarten; de Thread ervan staat in Geschiedenis.",
  "store.describesNoPaneThatCan":
    "“{name}” beschrijft geen paneel dat geopend kan worden, dus er is niets geopend.",
  "store.tervinCouldNotReadIts":
    "Tervin kon de openstaande verzoeken om toestemming niet lezen, dus een verzoek dat wacht staat misschien niet op het scherm, en een verzoek dat elders beantwoord is misschien nog wel. {reason}",
  "store.backTo": "Terug naar {title}",
  "store.thePane": "het paneel",
  "store.backTo2": "Terug naar {panes}",
  "store.theSessionEndedBeforeA":
    "De sessie eindigde voordat een vastgehouden prompt verstuurd kon worden. Hij is bewaard boven het berichtveld: “{summarise}”",
  "store.theSessionEndedBeforeHeld":
    "De sessie eindigde voordat {n} vastgehouden prompts verstuurd konden worden. Ze zijn bewaard boven het berichtveld.",
  "store.sendingAHeldPromptFailed": "Een vastgehouden prompt versturen mislukte: {unsent} (“{summarise}”)",
  "store.hasNoWindowsToAttach": "“{session}” heeft geen vensters om te koppelen, dus er is niets geopend.",
  "store.aTmuxSession": "een tmux-sessie",
  "store.tmuxAddedAWindowTo":
    "tmux voegde een venster toe aan {session}, dat hier niet getoond wordt. Koppel los en weer aan om het als tab te zien.",
  "store.tmuxControlModeEnded": "tmux control mode beëindigd",
  "store.controlModeToEnded": "Control mode naar {session} is beëindigd. {ended}",
  "store.files": "{n, plural, one {# bestand} other {# bestanden}}",
  "store.commands": "{n, plural, one {# opdracht} other {# opdrachten}}",
  "store.openProjectDirectoryInThe": "Open “Projectmap” in het opdrachtenpalet om hem te lezen.",
  "store.itsTriggersAreAlreadyMatching":
    "{n, plural, one {De # trigger erin let al op de uitvoer van dit project, wat niets uitvoert; wat inschakelen daar dekt zijn de opdrachten die hij uitvoert en de Threads die hij start.} other {De # triggers erin letten al op de uitvoer van dit project, wat niets uitvoert; wat inschakelen daar dekt zijn de opdrachten die ze uitvoeren en de Threads die ze starten.}}",
  "store.itsPolicyYamlHas1":
    "De policy.yaml erin heeft 1 regel die weigert of vraagt, en die wacht niet tot deze map ingeschakeld is. Instellingen, Goedkeuringen zegt of hij van kracht is.",
  "store.itsPolicyYamlHasRules":
    "De policy.yaml erin heeft {restricting} regels die weigeren of vragen, en die wachten niet tot deze map ingeschakeld is. Instellingen, Goedkeuringen zegt welke van kracht zijn.",
  "store.theRestOfTheDirectory":
    "{rules} De rest van de map is niet ingeschakeld tot hij opnieuw gelezen is.",
  "store.nothingFromItIsEnabled": "Niets eruit is ingeschakeld tot het opnieuw gelezen is.",
  "store.hasACommittedTervinDirectory":
    "{projectRoot} heeft een gecommitte map .tervin/ die veranderd is sinds je hem inschakelde: {files}, {commands}. {off}{matching} {read}",
  "store.theRestOfTheDirectory2":
    "{rules} De rest van de map is niet ingeschakeld, en er is niets uitgevoerd.",
  "store.nothingInItIsEnabled": "Niets erin is ingeschakeld, en er is niets uitgevoerd.",
  "store.hasACommittedTervinDirectory2":
    "{projectRoot} heeft een gecommitte map .tervin/: {files}, {commands}. {off}{matching} {read}",
  "store.theProjectRootIsNow":
    "De hoofdmap van het project is nu {root}; {kept}, en de wissel geldt voor de volgende Thread die start.",
  "store.aFew": "een paar",

  // lib/tasklist.ts
  "tasklist.inProgress": "bezig",
  "tasklist.toDo": "te doen",
  "tasklist.withNoStateGiven": "zonder opgegeven staat",

  // lib/templates.ts
  "templates.opensinIsNeitherFolderNor": "`opensIn` is niet `folder` en niet `worktree`",
  "templates.questionsIsNotAList": "`questions` is geen lijst van hooguit {mAXQUESTIONS}",
  "templates.question": "vraag {index} {why}",
  "templates.isNotAQuestion": "is geen vraag",
  "templates.hasNoUsableName": "heeft geen bruikbare `name`",
  "templates.hasTheNameOfAn": "heeft de naam van een eerdere",
  "templates.hasAKindTervinDoes": "heeft een `kind` dat Tervin niet kent",
  "templates.hasAChoicesCommandWhich":
    "heeft een `choices_command`, en dat kan de vraag van een indeling niet hebben",
  "templates.hasAThatIsNot": "heeft een `{key}` dat geen gewone tekst is",
  "templates.hasChoicesThatAreNot": "heeft `choices` die geen lijst van gewone tekst zijn",
  "templates.didNotSayWhatIt": "{silent} zei niet wat het bevat.",
  "templates.aLayoutHoldsAtMost":
    "Een indeling bevat hooguit {mAXLAYOUTWINDOWS} vensters, dus ze is niet bewaard.",
  "templates.thisLayoutsSoItWas": "Deze indeling is niet te gebruiken: {problem}. Ze is niet bewaard.",

  // lib/terminalimage.ts
  "terminalimage.thePictureIsDamagedAnd": "De afbeelding is beschadigd en kan niet getekend worden.",
  "terminalimage.thisWindowCouldNotDraw": "Dit venster kon de afbeelding niet tekenen.",

  // lib/threadstate.ts
  "threadstate.tervinCanSeeWhatThis":
    "Tervin kan zien wat deze Thread doet maar kan hem niet tegenhouden, dus dit is een verslag en geen gate.",
  "threadstate.scfsGatesDecideThisRun":
    "De gates van SCF beslissen over deze run. Beantwoord er een in SCF, of vanaf Board, SCF, Goedkeuringen; stuur hem bij in SCF.",
  "threadstate.structured": "Gestructureerd",
  "threadstate.enhancedCli": "Uitgebreide CLI",
  "threadstate.genericTerminal": "Gewone terminal",
  "threadstate.answers": "Antwoorden",
  "threadstate.cannotAct": "kan niet handelen",

  // lib/toastverbs.ts
  "toastverbs.view": "Bekijken",
  "toastverbs.review": "Review",
  "toastverbs.terminal": "Terminal",
  "toastverbs.auditLog": "Auditlog",
  "toastverbs.refusedRecordedInTheAudit": "Geweigerd. Vastgelegd in het auditlog.",
  "toastverbs.verdictRequestedOn": "Oordeel gevraagd over {title}",

  // lib/triggers.ts
  "triggers.notEnabled": "niet ingeschakeld",
  "triggers.projectDirectoryShowsWhatIs": "Projectmap toont wat erin zit en wat inschakelen dekt.",
  "triggers.enabledForFilesThatHave": "ingeschakeld voor bestanden die sindsdien veranderd zijn",
  "triggers.enabledButForOtherFiles":
    "ingeschakeld, maar voor andere bestanden dan waaruit deze trigger gelezen is",
  "triggers.tervinLoadsTheEnabledOnes": "Tervin laadt de ingeschakelde vanzelf binnen een paar seconden.",
  "triggers.runACommand2": "een opdracht uit te voeren",
  "triggers.runCommands": "{run} opdrachten uit te voeren",
  "triggers.startAThread": "een Thread te starten",
  "triggers.startThreads": "{startThread} Threads te starten",
  "triggers.triggerMatchedAndItComes":
    "Trigger “{triggerName}” had een treffer, en hij komt uit de map .tervin/ van dit project, die {because} is. Hij vroeg om {asked}. Tervin deed dat niet.",
  "triggers.noOtherTriggerRunsA":
    "Geen andere trigger voert in dat paneel in zijn plaats een opdracht uit tot de opdracht met de treffer klaar is.",
  "triggers.triggerMatchedAgainWhileIt":
    "Trigger “{triggerName}” had weer een treffer terwijl hij nog wachtte tot de opdracht met de treffer klaar was, dus `{first}` is niet twee keer ingediend. Er wordt één opdracht uitgevoerd voor de opdracht met de treffer, niet één voor elke regel ervan.",
  "triggers.triggerMatchedAgainWhileThe":
    "Trigger “{triggerName}” had weer een treffer terwijl de vorige opdracht van hem nog liep, dus `{first}` is geen tweede keer uitgevoerd.",
  "triggers.triggerMatchedAgainWithinSeconds":
    "Trigger “{triggerName}” had binnen {round} seconden na zijn eigen run weer een treffer, dus `{first}` is niet opnieuw uitgevoerd. Dit voorkomt dat een trigger afgaat op de uitvoer van de opdracht die hij uitvoerde.",
  "triggers.triggerMatchedInAPane":
    "Trigger “{triggerName}” had een treffer in een paneel dat niet meer open is, dus `{first}` is niet uitgevoerd.",
  "triggers.triggerMatchedAndThatPane":
    "Trigger “{triggerName}” had een treffer, en dat paneel blijft gereserveerd voor een trigger uit de .tervin/ van dit project waarvan de opdracht is ingehouden, tot de opdracht met de treffer klaar is, dus `{first}` is niet in zijn plaats ingediend.",
  "triggers.triggerMatchedAndTervinIs":
    "Trigger “{triggerName}” had een treffer, en Tervin voert bij de prompt van dat paneel al iets uit, dus `{first}` is niet ingediend.",
  "triggers.triggerMatchedAndThePane":
    "Trigger “{triggerName}” had een treffer, en het paneel ervan meldde geen grens tussen opdrachten: een paneel binnen `ssh`, of een waarvan de shell geen integratie van Tervin heeft. Tervin kan niet zeggen of dat paneel bij een prompt staat, dus `{first}` is er niet in getypt.",
  "triggers.triggerWaitedMinutesAndDid":
    "Trigger “{triggerName}” wachtte {round} minuten en zag de opdracht met de treffer geen prompt bereiken, dus `{first}` is niet ingediend. Tervin typt de opdracht van een trigger bij een prompt en nergens anders.",
  "triggers.triggerCouldNotWatchFor":
    "Trigger “{triggerName}” kon niet volgen of de opdracht met de treffer klaar was, dus `{first}` is niet ingediend: {reason}",
  "triggers.triggerMatchedInAPane2":
    "Trigger “{triggerName}” had een treffer in een paneel dat gesloten werd voordat de opdracht ervan klaar was, dus `{first}` is niet uitgevoerd.",
  "triggers.triggerWaitedForTheCommand":
    "Trigger “{triggerName}” wachtte tot de opdracht met de treffer klaar was, en toen voerde Tervin bij de prompt van dat paneel iets anders uit, dus `{first}` is niet ingediend.",
  "triggers.triggerCouldNotBeRun":
    "Trigger “{triggerName}” kon niet uitgevoerd worden: {reason} Of `{first}` het paneel bereikte is niet bekend.",
  "triggers.triggerAsksToStartA":
    "Trigger “{triggerName}” vraagt om een Thread te starten en vraagt niet om de gevonden uitvoer bij te voegen, dus er is niets gestart en niets verliet deze machine. Die actie voegt de uitvoer bij van de opdracht met de treffer, en doet dat alleen voor een trigger die dat zegt.",
  "triggers.triggerAsksToStartA2":
    "Trigger “{triggerName}” vraagt om een Thread te starten met de uitvoer van de gevonden opdracht erbij, en het paneel ervan meldde geen grens tussen opdrachten: een paneel binnen `ssh`, of een waarvan de shell geen integratie van Tervin heeft. Er is geen opgeslagen uitvoer om bij te voegen, dus er is geen Thread gestart.",
  "triggers.triggerMatchedAgainWhileIt2":
    "Trigger “{triggerName}” had weer een treffer terwijl hij al wachtte tot de opdracht met de treffer klaar was. Voor die opdracht wordt één Thread gestart, niet één voor elke gevonden regel.",
  "triggers.triggerStartedAThreadLess":
    "Trigger “{triggerName}” startte minder dan {round} seconden geleden een Thread, dus hij startte er voor deze opdracht geen nieuwe. Dit voorkomt dat een lus van mislukkende opdrachten voor elke opdracht een agent wordt.",
  "triggers.triggerWaitedMinutesAndDid2":
    "Trigger “{triggerName}” wachtte {round} minuten en zag de opdracht met de treffer niet eindigen, dus er is geen Thread gestart en niets verstuurd.",
  "triggers.triggerCouldNotWatchFor2":
    "Trigger “{triggerName}” kon niet volgen of de opdracht met de treffer klaar was, dus er is geen Thread gestart: {reason}",
  "triggers.triggerCouldNotReadThe":
    "Trigger “{triggerName}” kon de uitvoer van `{command}` niet lezen, dus er is geen Thread gestart: {reason}",
  "triggers.triggerStartedAThreadWith":
    "Trigger “{triggerName}” startte een Thread met de uitvoer van `{command}` als bijlage.",
  "triggers.triggerCouldNotStartA":
    "Trigger “{triggerName}” kon geen Thread starten voor `{command}`: {reason}",
  "triggers.triggerHasMatchedLinesThe": "Trigger “{name}” vond {n} regels. De laatste: {line}",
  "triggers.markTheMatchedLine": "de gevonden regel markeren",
  "triggers.saySoInTheNotice2": "het in de strook met meldingen zeggen",
  "triggers.noteTheMatchOnThe2": "de treffer als notitie op het Block zetten",
  "triggers.runACommand3": "een opdracht uitvoeren",
  "triggers.startAThread2": "een Thread starten",
  "triggers.notPerformed": "{highlight} (niet uitgevoerd)",
  "triggers.withTheOutputAttached": "{startThread} met de uitvoer als bijlage",
  "triggers.notStartedNoOutputAttached": "{startThread} (niet gestart: geen uitvoer als bijlage)",
  "triggers.nothingThisTriggerMatchesIn": "niets: deze trigger vindt in stilte",
  "triggers.whenOutputMatches": "als uitvoer past bij /{pattern}/ · {trigger}",
  "triggers.anUnnamedTrigger": "een trigger zonder naam",
  "triggers.waiting": "wacht",
  "triggers.aCommandThisTriggerAsked":
    "Een opdracht die deze trigger wilde uitvoeren wacht op een beslissing. Er wordt niets ingediend tot die er is, en een trigger kan haar niet zelf nemen.",
  "triggers.off": "uit",
  "triggers.theCommittedFileSwitchedThis": "Het gecommitte bestand zette deze trigger uit.",
  "triggers.notRunning": "loopt niet",
  "triggers.inForce": "van kracht",
  "triggers.commandsItRuns":
    "{n, plural, one {# opdracht die hij uitvoert} other {# opdrachten die hij uitvoert}}",
  "triggers.threadsItStarts": "{n, plural, one {# Thread die hij start} other {# Threads die hij start}}",
  "triggers.withheldThisProjectsTervinIs":
    "Ingehouden: {held}. De .tervin/ van dit project is goedgekeurd, en deze trigger is uit andere bestanden gelezen dan de goedgekeurde, die Tervin vanzelf binnen een paar seconden laadt. Het patroon let nu op uitvoer, wat niets uitvoert.",
  "triggers.offUntilThisProjectsTervin":
    "Uit tot de .tervin/ van dit project is goedgekeurd{again}: {held}. Het patroon let nu op uitvoer, wat niets uitvoert.",

  // lib/viewport.ts
  "viewport.linesBelow": "{n, plural, one {# regel} other {# regels}} hieronder",

  // shell/DictationMark.tsx
  "dictationMark.esc": "esc",

  // shell/Sidebar.tsx
  "sidebar.tervin": "Tervin",

  // shell/ToastHost.tsx
  "toastHost.notices": "Meldingen",
  "toastHost.dismiss": "Wegklikken",

  // surfaces/agents/AgentsSurface.tsx
  "agents.answerTo": "Antwoord op: {question}",
  "agents.howThisWasSettled": "Hoe dit is opgelost",
  "agents.resolve": "Oplossen",
  "agents.nothingIsWaitingOnYou": "Niets wacht op jou.",
  "agents.readingTheThreadsThisProject": "De Threads die dit project heeft gehad worden gelezen.",
  "agents.theThreadsThisProjectHas":
    "De Threads die dit project heeft gehad konden niet gelezen worden, dus deze lege lijst zegt niets over hun aantal.",
  "agents.noAgentThreadsYet": "Nog geen Threads van agents.",

  // surfaces/agents/Previews.tsx
  "previews.previews": "Voorbeelden",
  "previews.isDrivingThisPage": "{name} bestuurt deze pagina",
  "previews.noAgentIsDrivingThis": "Geen agent bestuurt deze pagina",
  "previews.lastAction": "Laatste actie: {last}",
  "previews.stopDrivingAndCloseThis": "Stoppen met besturen en dit voorbeeld sluiten",
  "previews.stop": "Stoppen",
  "previews.letAnAgentDrive": "Een agent laten besturen",

  // surfaces/agents/useAgents.ts
  "agents.you": "Jij",
  "agents.observed": "{label} · waargenomen",
  "agents.approved": "Goedgekeurd.",
  "agents.startAgentAbove": "Agent starten hierboven",
  "agents.startsOne": "start er een.",
  "agents.historyUnderMoreInThe": "Geschiedenis, onder Meer in de zijbalk,",
  "agents.holdsThemUnderDecisions": "heeft ze onder Beslissingen.",
  "agents.agents": "Agents",

  // surfaces/agents/usePhases.ts
  "phases.circuitBreaker": "{state}, circuit-breaker",
  "phases.sinceCircuitBreaker": "{state} sinds {day}{at}, circuit-breaker",
  "phases.circuitBreakerSessionOpenCb": "circuit-breaker-sessie open; `cb` kon niet gevraagd worden",

  // surfaces/board/BoardSurface.tsx
  "board.board": "Board",
  "board.newTask": "Nieuwe Task",
  "board.theBoardCouldNotBe": "Het Board kon niet gelezen worden",
  "board.readTheBoardAgain": "Het Board opnieuw lezen",
  "board.nothingOnTheBoardYet": "Er staat nog niets op het Board.",
  "board.openSpecs": "Specs openen",
  "board.aTaskIsOnePiece":
    "Een Task is één stuk uitbesteed werk: een Spec die iemand schreef, een Role, en een branch waarop het loopt. Specs zijn de bestanden onder .tervin/specs/ in dit project, en die van spec-kit onder specs/. Een plan goedkeuren of een tasks.md importeren onder Specs zet de Tasks ervan hier, en Nieuwe Task hierboven maakt er een.",
  "board.deleteThisTask": "Deze Task verwijderen?",
  "board.goesWithItsTransitionsIts":
    "{key} verdwijnt, met de verplaatsingen, de oordelen en een openstaand verzoek aan een gate. De rijen ervan in het Ledger zijn verzegeld en blijven. Niets hiervan is ongedaan te maken.",
  "board.goesWithItsAcceptanceCriteria":
    "{key} verdwijnt, met de {criteria} acceptatiecriteria, de verplaatsingen, de oordelen en een openstaand verzoek aan een gate. De rijen ervan in het Ledger zijn verzegeld en blijven. Niets hiervan is ongedaan te maken.",
  "board.archiveKeepsTheCardAnd":
    "Archiveren houdt de kaart en alles wat ze vastlegde, en haalt haar van het Board.",
  "board.keepIt": "Behouden",
  "board.delete": "Verwijderen",

  // surfaces/board/NewTask.tsx
  "newTask.theOpenProjectHasNot":
    "Het open project is nog niet gelezen, dus er is geen Board om dit op te zetten.",
  "newTask.filed": "{key} is aangemaakt.",
  "newTask.newTask": "Nieuwe Task",
  "newTask.anAgentLaunchedOnIt":
    "Een agent die hierop start krijgt de titel en de criteria. Onder een Spec die niemand heeft goedgekeurd wacht hij in de backlog tot iemand dat doet.",
  "newTask.title": "Titel",
  "newTask.spec": "Spec",
  "newTask.noSpec": "Geen Spec",
  "newTask.role": "Role",
  "newTask.noRole": "Geen Role",
  "newTask.acceptanceCriteriaOneOnEach": "Acceptatiecriteria, één per regel",
  "newTask.notesFromTheBlock": "Notities uit het Block",
  "newTask.ranInKeptOnThe":
    "Liep in {cwd}. Bewaard op de Task. Een start stuurt ze niet naar de agent; een Grill, een Orbit-run en het concept van de pull request nemen ze mee.",
  "newTask.cancel": "Annuleren",
  "newTask.filing": "Aanmaken…",
  "newTask.fileTask": "Task aanmaken",

  // surfaces/board/SendBack.tsx
  "sendBack.sendBack": "{key} terugsturen",
  "sendBack.itsAgentIsSentThis":
    "De agent ervan krijgt deze notitie. Is de agent weg, dan wacht de Task op een andere, die haar bij de start krijgt.",
  "sendBack.note": "Notitie",
  "sendBack.cancel": "Annuleren",
  "sendBack.sendBack2": "Terugsturen",

  // surfaces/board/lanes.ts
  "lanes.lane": "Lane {lane}",
  "lanes.port": "Poort {port}",
  "lanes.tervinHasNoRecordThat": "Tervin heeft niet vastgelegd dat de agent ervan gestart is.",
  "lanes.pickedByYou": "{title} door jou gekozen",
  "lanes.ofLanesStillWorking": "{working} van {n} lanes nog bezig",
  "lanes.lanesNotAllObservedIn": "{n} lanes, niet alle in dit venster waargenomen",
  "lanes.noLaneIsStillWorking": "Er is geen lane meer bezig. Kies er een in Review",

  // surfaces/board/useBoard.ts
  "board.backlog2": "Backlog",
  "board.held": "Vastgehouden",
  "board.blocked": "Geblokkeerd",
  "board.aVerdictIsPendingAnswer":
    "Er staat een oordeel open. Geef het in de oordeelbalk van Review voordat je deze kaart verplaatst.",
  "board.portIsAlsoRecordedOn": "Poort {port} is ook vastgelegd op {key}",
  "board.portIsMentionedListeningIn": "Poort {port} wordt als luisterend genoemd in Block {id} van {key}",
  "board.theProjectMovedWhileThat":
    "Het project wisselde terwijl dat menu open was, dus er is niets met die kaart gedaan.",
  "board.theProjectMovedDuringThat":
    "Het project wisselde tijdens dat slepen, dus er is niets met die kaart gedaan.",
  "board.openVerdictBar": "Oordeelbalk openen",
  "board.startAgentRun": "Agent-run starten",
  "board.startArenaRun": "Arena-run starten",
  "board.moveToInProgress": "Naar Bezig verplaatsen",
  "board.runChecks": "Controles uitvoeren",
  "board.duplicate": "Dupliceren",
  "board.archive": "Archiveren",
  "board.isArchivedEverythingItRecorded": "{key} is gearchiveerd. Alles wat er vastgelegd is blijft bewaard.",
  "board.delete2": "Verwijderen",
  "board.filedACopyOf": "{key} is aangemaakt, een kopie van {key2}.",
  "board.filedACopyOfWith":
    "{key} is aangemaakt, een kopie van {key2} met de {n} acceptatiecriteria, waarvan nog geen gehaald.",
  "board.hasMovedOnSinceIts": "{key} is verder gegaan sinds de controles stopten. Er is niets verstuurd.",
  "board.isSentBack": "{key} is teruggestuurd.",
  "board.clarifying": "Verduidelijken",
  "board.ofCriteriaMet": "{met} van {n} criteria gehaald",
  "board.openQuestionsOn": "{n, plural, one {# open vraag} other {# open vragen}} over {spec}",
  "board.onGithub": "#{number} {entry} op GitHub",
  "board.port": "Poort {port}",
  "board.on": "op {alias}",
  "board.noAgentIsOnThis": "Er is hier geen agent met deze Task bezig; een klik selecteert haar.",
  "board.clickToOpenItsThread": "Klik om de Thread ervan in de Terminal te openen.",
  "board.aVerdictIsPendingAnswer2":
    "Er staat een oordeel open. Geef het in de oordeelbalk van Review voordat je deze Task archiveert.",
  "board.resolveOpenQuestionsInThis": "Beantwoord eerst de open vragen in deze Spec",
  "board.noReasonWasRecorded": "er is geen reden vastgelegd",
  "board.noDestinationColumnIsAvailable": "Er is nu geen kolom beschikbaar om naartoe te gaan.",
  "board.youCanDropThisCard": "Je kunt deze kaart laten vallen in: {availableColumns}.",
  "board.cannotDropInto": "Kan niet in {column} neerzetten: {reason}{punctuation}",
  "board.startedWithAProblem": "gestart, met een probleem",
  "board.didNotStart": "niet gestart",
  "board.lane": "Lane {lane} {what}: {said}",
  "board.arenaLaunchedLanesOn": "Arena gestart: {n, plural, one {# lane} other {# lanes}} op {title}",
  "board.agentLaunchedOn": "Agent gestart: {agent} op {title}",
  "board.agentLaunchedOn2": "Agent gestart op {title}",
  "board.andItsCriteriaAreGone": "{key} en de criteria ervan zijn weg. De rijen in het Ledger niet.",

  // surfaces/diagnostics/useDebug.ts
  "debug.opensInReview": "opent in Review",
  "debug.noRoute": "geen route",
  "debug.noPathReported": "geen pad gemeld",
  "debug.numbers": "getallen",
  "debug.noLogLinesYet": "Nog geen logregels.",
  "debug.newThreadInTheCommand": "Nieuwe Thread in het opdrachtenpalet",
  "debug.startsAThreadWhoseEvents": "start een Thread waarvan de gebeurtenissen hier worden vastgelegd.",
  "debug.noLineMatchesThisFilter": "Geen regel past bij dit filter.",
  "debug.severityAndSourceMatchExactly":
    "Ernst en bron moeten precies kloppen; de tekst wordt overal in de regel gezocht.",
  "debug.all": "Alles",
  "debug.noCommandInThisList": "Geen opdracht in deze lijst meldde een fout of waarschuwing.",
  "debug.terminalInTheCommandPalette": "Terminal in het opdrachtenpalet",
  "debug.isWhereACommandRuns": "is waar een opdracht loopt; wat haar uitvoer noemt verschijnt hier.",
  "debug.tervinCouldNotReadThe":
    "Tervin kon de recente opdrachten niet lezen en kan dus niet zeggen wat ze meldden.",
  "debug.terminal": "Terminal",
  "debug.commandsInThisListReported":
    "{n, plural, one {# opdracht in deze lijst meldde een fout of waarschuwing en Tervin kon haar niet teruglezen.} other {# opdrachten in deze lijst meldden een fout of waarschuwing en Tervin kon ze niet teruglezen.}}",
  "debug.leavingThisSurfaceAndReturning": "Hier weggaan en terugkomen vraagt het opnieuw.",
  "debug.theLastLinesThisWindow":
    "De laatste {mAXLOGLINES} regels die dit venster zag, in het geheugen bewaard; de gebeurtenissen staan op schijf.",
  "debug.rawKept": "ruw bewaard",
  "debug.time": "Tijd",
  "debug.event": "Gebeurtenis",
  "debug.severity": "Ernst",
  "debug.message": "Bericht",
  "debug.payload": "Inhoud",
  "debug.theProgramsOwnNumberTervin": "het eigen getal van het programma; Tervin tekent er geen balk van",
  "debug.diagnostics": "Diagnose",
  "debug.path": "Pad",
  "debug.source": "Bron",
  "debug.route": "Route",
  "debug.readingCommands": "{n, plural, one {# opdracht wordt} other {# opdrachten worden}} gelezen…",

  // surfaces/graph/AgentGraph.tsx
  "agentGraph.live": "Live",

  // surfaces/graph/GraphSurface.tsx
  "graph.graph": "Graph",

  // surfaces/graph/codemap.ts
  "codemap.codexReportsChangesNotReads": "Codex meldt wijzigingen, geen leesacties",
  "codemap.thread": "Thread",
  "codemap.threads": "Threads",

  // surfaces/graph/fleet.ts
  "fleet.started": "gestart",
  "fleet.stillOpen": "nog open",
  "fleet.ran": "liep",
  "fleet.noVerdictYet": "nog geen oordeel",
  "fleet.deferred": "uitgesteld",
  "fleet.handoff": "overdracht",
  "fleet.spec": "SPEC {specById}",

  // surfaces/history/HistorySurface.tsx
  "history.noBlocksMatchThisFilter": "Geen Blocks passen bij dit filter.",
  "history.clearFilters": "Filters wissen",
  "history.clearTheSearchBoxAbove":
    "Maak het zoekveld hierboven leeg of zet de knoppen ernaast uit; elk daarvan kan deze lijst leeg houden.",
  "history.noBlocksYet": "Nog geen Blocks.",
  "history.newTabInTheCommand": "Nieuwe tab in het opdrachtenpalet",
  "history.opensAShellAndEach":
    "opent een shell, en elke opdracht die je daarin uitvoert wordt een Block. Dat vraagt shell-integratie: Instellingen → Shell-integratie toont de ene regel die ze toevoegt.",
  "history.nothingToSummariseYetOnce":
    "Nog niets samen te vatten. Zodra er opdrachten gelopen hebben telt dit ze, hoeveel er mislukten, hoeveel uitvoer bewaard is, en de vijf langzaamste. Ze verschijnen in de lijst hiernaast, die zegt hoe je aan de eerste komt.",

  // surfaces/history/PromptsAbout.tsx
  "promptsAbout.aboutPromptHistory": "Over promptgeschiedenis",
  "promptsAbout.aShellRecordsWhatYou": "Een shell legt vast wat je typte. Geen agent legt vast wat je",
  "promptsAbout.asked": "vroeg",
  "promptsAbout.inAFormYouCan": "op een manier waarin je kunt zoeken.",
  "promptsAbout.everyThreadsPromptsAndReplies":
    "De prompts en antwoorden van elke Thread blijven hier bewaard en zijn op tekst te doorzoeken, van welke agent ze ook kwamen. Redeneringen zijn weggelaten: ze zijn lang, verschillen per model, en zouden wat jij schreef bedelven onder het denken van een model erover.",
  "promptsAbout.retention": "Bewaartermijn",
  "promptsAbout.commands": "Opdrachten",
  "promptsAbout.andTheOutputRecordedIn":
    ", en de uitvoer in hun Blocks, blijven bewaard. Ze zijn klein en blijven jaren nuttig.",
  "promptsAbout.prompts": "Prompts",
  "promptsAbout.withTheRestOfThe":
    ", met de rest van de agentgeschiedenis, bewaarde uitvoer van panelen en het auditlog, verlopen na een termijn, standaard dertig dagen, omdat een verslag groot is en snel zijn nut verliest. Je stelt dat onder aan de lijst in.",

  // surfaces/ledger/LedgerSurface.tsx
  "ledger.noRowsInTheLedger": "Geen rijen in het Ledger.",

  // surfaces/ledger/useLedger.ts
  "ledger.you": "Jij",
  "ledger.notKnown": "Niet bekend",
  "ledger.exit": "exit {exitCode}",
  "ledger.endedNoExitStatus": "geëindigd, geen exitstatus",
  "ledger.failedNoExitStatus": "mislukt, geen exitstatus",
  "ledger.stoppedPartway": "halverwege gestopt",
  "ledger.noResultReported": "geen resultaat gemeld",
  "ledger.stoppedBeforeItRan": "gestopt voordat het liep",
  "ledger.anEndingThisBuildCannot": "een einde dat deze build niet kan lezen",
  "ledger.tervin": "Tervin",
  "ledger.all": "Alles",
  "ledger.agents": "Agents",
  "ledger.notYou": "Niet jij",
  "ledger.couldntStop": "Kon niet stoppen",
  "ledger.stopped": "Gestopt",
  "ledger.failed": "Mislukt",
  "ledger.newTabInTheCommand": "Nieuwe tab in het opdrachtenpalet",
  "ledger.opensAShellCommandsAnd":
    "opent een shell; opdrachten en weigeringen verschijnen hier zodra ze klaar zijn.",
  "ledger.oneCommandOrOneAgent": "Eén opdracht of één beurt van een agent; elke rij verzegelt de vorige.",
  "ledger.tamperEvidentNotSignedAnything":
    "Aan te zien als ermee geknoeid is, niet ondertekend. Alles wat in deze database kan schrijven kan ook elke rij erin opnieuw verzegelen.",
  "ledger.who": "Wie",
  "ledger.whatTheyRan": "Wat er is uitgevoerd",
  "ledger.when": "Wanneer",
  "ledger.duration": "Duur",
  "ledger.whatHappened": "Wat er gebeurde",
  "ledger.gate": "Gate",
  "ledger.ledgerRuns": "Runs in het Ledger",
  "ledger.itsOwnCopyOfThe": ", een eigen kopie van de repo",
  "ledger.in": "{intent}\nin {cwd}{run}",

  // surfaces/review/GitViews.tsx
  "gitViews.backToChanges": "Terug naar wijzigingen",
  "gitViews.pullRequest": "Pull request",
  "gitViews.refresh": "Verversen",
  "gitViews.commitGraph": "Commitgrafiek",
  "gitViews.blame": "Blame",
  "gitViews.stashes": "Stashes",
  "gitViews.rebase": "Rebase",
  "gitViews.commitAndPush": "Committen en pushen",
  "gitViews.compare": "Vergelijken",
  "gitViews.checkpoints": "Checkpoints",

  // surfaces/review/ReviewSurface.tsx
  "review.review": "Review",
  "review.commitAndPush": "Committen en pushen",
  "review.compare": "Vergelijken",
  "review.pullRequest": "Pull request",

  // surfaces/review/VerdictBar.tsx
  "verdictBar.pullRequest": "Pull request",
  "verdictBar.checks": "Controles",
  "verdictBar.reviewThreads": "Reviewgesprekken",
  "verdictBar.draftPullRequest": "Concept van de pull request",
  "verdictBar.createPullRequest": "Pull request aanmaken",
  "verdictBar.mergeRunsThisAndTervin": "Mergen voert dit uit, en Tervin kan het niet ongedaan maken:",
  "verdictBar.mergePullRequest": "Pull request mergen",
  "verdictBar.reading": "Lezen",
  "verdictBar.hide": "Verbergen",
  "verdictBar.show": "Tonen",
  "verdictBar.whatCommitted": "{busy} wat {title} committe",
  "verdictBar.nothingIsCommittedOnThis": "Op deze lane is niets gecommit.",
  "verdictBar.notText": "Geen tekst.",
  "verdictBar.pick": "{title} kiezen",
  "verdictBar.taskVerdict": "Oordeel over de Task",
  "verdictBar.recordingTheVerdict": "Het oordeel wordt vastgelegd",
  "verdictBar.readingPendingVerdicts": "Openstaande oordelen worden gelezen",
  "verdictBar.refreshVerdicts": "Oordelen verversen",
  "verdictBar.readingPendingVerdicts2": "Openstaande oordelen worden gelezen.",
  "verdictBar.noTaskIsAwaitingA":
    "Geen Task wacht op een oordeel. Verplaats op het Board een kaart van Bezig naar Review en goedkeuring.",
  "verdictBar.verdictNote": "Notitie bij het oordeel",
  "verdictBar.requiredForSendBackAnd":
    "Nodig voor Terugsturen en Afwijzen. Terugsturen stuurt deze notitie, met de opmerkingen bij de wijzigingenset, als volgende prompt.",

  // surfaces/review/lineedit.ts
  "lineedit.line": "Regel {first}",
  "lineedit.linesTo": "Regels {first} tot en met {last}",

  // surfaces/review/useBranchPull.ts
  "branchPull.readingThisBranchAndGithub": "Deze branch wordt gelezen, en GitHub via gh.",
  "branchPull.draft": ", concept",
  "branchPull.thisBranchHasAPull": "Deze branch heeft een pull request: {state}{existing}, naar {base}.",
  "branchPull.repository": "Repository",
  "branchPull.from": "Van",
  "branchPull.atAsThisCloneLast": "{from} op {head}, zoals deze kloon het laatst op origin zag",
  "branchPull.into": "Naar",
  "branchPull.holds": "Bevat",
  "branchPull.thisCloneHasNotSeen":
    "Deze kloon heeft {into} niet op origin gezien en kan dus niet zeggen welke commits.",
  "branchPull.thatDoesNotHave": "{count} die {into} niet heeft",
  "branchPull.olderOnesToo": "nog {n} oudere ook.",
  "branchPull.onHereAreNotOn":
    "{commits} op {from} hier {n, plural, one {staat} other {staan}} niet op origin en {n, plural, one {zit} other {zitten}} hier dus niet in.{push}",
  "branchPull.openingThePullRequest": "De pull request wordt geopend",
  "branchPull.createPullRequest": "Pull request aanmaken",
  "branchPull.ghDidNotSayWhich": "gh zei niet welke pull request het opende.",
  "branchPull.opened": "{url} is geopend.{made}",

  // surfaces/review/useBreaker.ts
  "breaker.showTheSessionOf": "De sessie van {title} tonen",
  "breaker.theSessionInWhichHas": "De sessie in {root}, waar niets staat dat nog gecommit moet worden.",
  "breaker.backToTheCheckoutOn": "Terug naar de checkout op het scherm",
  "breaker.circuitBreaker": "circuit-breaker, {state}: {words}.",
  "breaker.observedInBlock": "waargenomen in Block {seen}",
  "breaker.recordedByCircuitBreakerAs": "door circuit-breaker vastgelegd als van een persoon",
  "breaker.reportedByTheAgent": "gemeld door de agent",
  "breaker.circuitBreakersSessionCouldNot":
    "De sessie van circuit-breaker kon niet gelezen worden: {problem}",
  "breaker.aCircuitBreakerSessionIs":
    "Hier staat een sessie van circuit-breaker open die niet gelezen kon worden: {reason}",
  "breaker.noCircuitBreakerSessionIn": "Geen sessie van circuit-breaker in deze worktree.",
  "breaker.aStateGitCouldNot": "een staat die git niet kon benoemen",
  "breaker.verificationAtTreeAt": "Controle op {measured}, boom op {treeNow}.",
  "breaker.noVerificationIsRecorded": "Er is geen controle vastgelegd.",
  "breaker.readAt": "Gelezen om {at}.",
  "breaker.staleVerificationAtTreeAt": "Verouderd: controle op {measured}, boom op {treeNow}.",
  "breaker.cbCheckStop": "cb check-stop: {words}.",
  "breaker.nothingNamed": "niets genoemds",
  "breaker.blames": "wijst naar {blames}",
  "breaker.cites": "haalt {cites} aan",
  "breaker.citesNothing": "haalt niets aan",
  "breaker.verdict": "oordeel {verdict}",
  "breaker.claimReportedByTheAgent":
    "bewering gemeld door de agent; bevestiging vastgelegd door circuit-breaker",
  "breaker.acknowledge": "{id} bevestigen",
  "breaker.for": "voor {hypothesis}",
  "breaker.notClassified": "niet ingedeeld",
  "breaker.exit": "{id}{hypothesis}: {command}; exit {exit}; {classification}",
  "breaker.noEvidenceGiven": "geen bewijs gegeven",
  "breaker.notRecorded": "niet vastgelegd",
  "breaker.interrupt": "Onderbreken",
  "breaker.end": "Beëindigen",
  "breaker.endClosesThisSessionAnd":
    "Beëindigen sluit deze sessie, en circuit-breaker houdt agents hier niet langer aan een fase.",

  // surfaces/review/useChanges.ts
  "changes.noAgentReportedChangingThis":
    "Geen agent meldde dat hij dit bestand wijzigde. Bewerkingen in de eigen kopie van de repo van een agent, of door een shell-opdracht, laten hier niets achter. Tervin raadt geen auteur.",
  "changes.authoredByInThread": "{uncommitted}. Geschreven door {runtimeName} in Thread {threadId}.",
  "changes.alsoChangedByInThread": "Ook gewijzigd door {runtimeName} in Thread {threadId}.",
  "changes.thisIsYourProjectDirectory":
    "Dit is je projectmap, geen kopie van de repo die een agent kreeg, dus geen Thread schreef dit om naar te sturen.",
  "changes.noThreadIsRecordedFor":
    "Bij deze wijzigingenset is geen Thread vastgelegd, dus er is niets om naar te sturen.",
  "changes.theThreadThatWroteThis": "De Thread die deze wijzigingenset schreef loopt niet in dit venster.",
  "changes.tervinObservesThisThreadIn":
    "Tervin neemt deze Thread waar in een paneel en kan er niet naartoe sturen.",
  "changes.ofWereNotSaved": "{what} van {path} {n, plural, one {is} other {zijn}} niet bewaard. {failed}",
  "changes.theDiffCouldNotBe": "De diff kon niet gelezen worden.",
  "changes.tryAgain": "Opnieuw proberen",
  "changes.readingChanges": "Wijzigingen worden gelezen.",
  "changes.yourProjectDirectory": "Je projectmap",
  "changes.theDiffHasNotAnswered": "de diff heeft nog niet geantwoord",
  "changes.noUncommittedChangesInYour": "Geen wijzigingen in je projectmap die nog gecommit moeten worden.",
  "changes.editingFilesFillsThisList": "bestanden bewerken vult deze lijst; Tervin commit nooit namens jou",
  "changes.sendBackCarriesCommentsFrom":
    "Terugsturen neemt {n, plural, one {# opmerking} other {# opmerkingen}} hieronder mee met de notitie, elk met de hunk erbij.",
  "changes.copiesOfTheRepoFrom":
    "{n, plural, one {# kopie van de repo uit een eerdere sessie staat nog op schijf, en Tervin leest die hier niet.} other {# kopieën van de repo uit een eerdere sessie staan nog op schijf, en Tervin leest die hier niet.}} Verwijder er een met git worktree remove.",
  "changes.changed": "· {uncommitted} gewijzigd",
  "changes.moreGitWorktreeListPrints": "nog {n}; git worktree list noemt ze allemaal.",
  "changes.showingTheOpenProjectThe":
    "Je ziet {project}, het open project. Het paneel in focus zit op {paneCwd}, daarbuiten. Open dat als project om het na te kijken.",
  "changes.allInYourProjectDirectory":
    "Alles in je projectmap, niet in een kopie van de repo die een agent bewerkt.",
  "changes.allInsideTheAgentsOwn": "Alles binnen de eigen kopie van de repo van de agent.",
  "changes.commitGraph": "Commitgrafiek",
  "changes.stashes": "Stashes",
  "changes.launchpad": "Launchpad",
  "changes.rebase": "Rebase",
  "changes.checkpoints": "Checkpoints",

  // surfaces/review/useComments.ts
  "comments.sentButCouldNotBe":
    "Verstuurd, maar {what} kon niet van de Task verwijderd worden en verschijnt opnieuw: {list}",
  "comments.sentCommentsToAt":
    "{n, plural, one {# opmerking} other {# opmerkingen}} naar {to} gestuurd om {at}.",
  "comments.theSendFailedTheComments": "Versturen mislukte: {reason} De opmerkingen zijn hier bewaard.",
  "comments.theCommentWasNotKept": "De opmerking is niet bewaard: {reason}",
  "comments.theCommentWasNotRemoved": "De opmerking is niet verwijderd: {reason}",
  "comments.sending": "Versturen",
  "comments.everyCommentHereWasWritten":
    "Elke opmerking hier is bij een eerdere diff geschreven. Neem er een op om haar te versturen.",
  "comments.readingTheCommentsKeptOn": "De opmerkingen op deze Task worden gelezen.",
  "comments.sendBackCarriesThemWith": "Terugsturen neemt ze mee met de notitie.",
  "comments.commentsAreKeptOnThe": "Opmerkingen blijven op de Task bewaard tot ze verstuurd zijn.{threadId}",
  "comments.theCommentsKeptOnThis": "De opmerkingen op deze Task konden niet gelezen worden: {unread}",
  "comments.commentsAreHeldInThis":
    "{typeof}Opmerkingen blijven in dit venster tot je Review verlaat of van project wisselt. Ze worden niet op de Task bewaard.",
  "comments.commentOn": "Opmerking bij {draft}",
  "comments.writtenAgainstAnEarlierDiff":
    "Geschreven bij een eerdere diff: de hunk waar ze bij stond is veranderd of weg. Wordt niet verstuurd tenzij je haar opneemt.",
  "comments.sendCommentsTo": "{n, plural, one {# opmerking} other {# opmerkingen}} naar {to} sturen",
  "comments.sendComments": "Opmerkingen versturen",

  // surfaces/review/useCommit.ts
  "commit.readingWhatIsStaged": "Er wordt gelezen wat er gestaged is.",
  "commit.nothingIsStagedAcceptA":
    "Er is niets gestaged. Accepteer een bestand of hunk onder Wijzigingen, of gebruik git add in een paneel: een bestand dat git nog niet volgt kan alleen daar worden toegevoegd.",
  "commit.on": ", op {branch}",
  "commit.onNoBranch": ", op geen branch",
  "commit.as": ", als {author}",
  "commit.thisIsWhatTheCommit":
    "Dit is wat de commit meeneemt{branch}{author}. Wijzigingen die niet gestaged zijn blijven zoals ze zijn.",
  "commit.noBranch": "geen branch",
  "commit.committing": "Committen…",
  "commit.commit": "Committen",
  "commit.gitIsRunningWithYour":
    "git is bezig, met je eigen hooks en ondertekening. Tervin stopt het na 10 minuten.",
  "commit.committedNothingWasPushed": "{commit} is gecommit. Er is niets gepusht.{made}",
  "commit.readingWhereThisBranchGoes": "Er wordt gelezen waar deze branch naartoe gaat.",
  "commit.isFetchedFromAnotherAddress":
    "{remote} wordt van een ander adres opgehaald dan waar dit naartoe gaat, dus deze kloon kan niet zeggen wat daar staat. {n, plural, one {# commit hier staat} other {# commits hier staan}} niet op het adres waar hij ophaalt.",
  "commit.thisCloneHasNotSeen":
    "Deze kloon heeft {branch} niet op {remote} gezien, dus de push maakt hem aan tenzij hij er inmiddels is. {count}",
  "commit.thisAddsToLastSeen": "Dit komt bij {to}, het laatst gezien op {known}. {count}",
  "commit.remote": "Remote",
  "commit.branch": "Branch",
  "commit.at": "{branch} op {head}",
  "commit.upstream": "Upstream",
  "commit.noneYetThePushSets": "nog geen; de push stelt hem in op {to}",
  "commit.whichThisDoesNotPush": "{upstream}, waar dit niet naartoe pusht",
  "commit.olderOnesGoToo": "{n} oudere gaan ook mee.",
  "commit.pushing": "Pushen…",
  "commit.pushTo": "Pushen naar {to}",
  "commit.gitIsRunningWithYour2": "git is bezig, met je eigen hooks. Tervin stopt het na 10 minuten.",
  "commit.pushedAtTo": "{branch} op {head} is naar {to} gepusht.{pushed}",
  "commit.chooseABranchOrType": "Kies een branch, of typ een branch, een tag of een commit.",
  "commit.readingWhatChangedSince": "Er wordt gelezen wat er sinds {against} veranderde.",
  "commit.noFileCommittedHereDiffers":
    "Geen bestand dat hier gecommit is verschilt van waar het {against} verliet.",
  "commit.whatWasCommittedHereSince":
    "Wat hier gecommit is sinds het {against} verliet, op {base}. Werk dat niet gecommit is zit er niet in.",

  // surfaces/review/useConflicts.ts
  "conflicts.andMore": "{list} en nog {n}",
  "conflicts.isMarkedResolved": "{path} is als opgelost gemarkeerd.",
  "conflicts.writtenStillHasSomethingTo": "Geschreven. {path} heeft nog iets om op te lossen.",
  "conflicts.takeAllOf": "Alles van {kind} nemen",
  "conflicts.deleteItAsDid": "Verwijderen, zoals {kind} deed",
  "conflicts.takesAllOfFrom": "neemt heel {path} van {kind}",
  "conflicts.deletes": "verwijdert {path}",
  "conflicts.thisTheOtherSidesChanges":
    "Dit {exists}. De wijzigingen van de andere kant, en alles wat erin al is opgelost, gaan verloren.",
  "conflicts.markResolvedAsItIs": "Als opgelost markeren zoals het is",
  "conflicts.thisTakesAsItIs": "Dit neemt {path} zoals het nu op schijf staat.",
  "conflicts.thisFileIsNotText": "Dit bestand is geen tekst en wordt dus als geheel opgelost.",
  "conflicts.blockOf": "Blok {block} van {n}",
  "conflicts.ours": "Van ons",
  "conflicts.bothStartedFrom": "Waar beide begonnen",
  "conflicts.theirs": "Van hen",
  "conflicts.takeOurs": "Die van ons nemen",
  "conflicts.takeTheirs": "Die van hen nemen",
  "conflicts.takeBoth": "Beide nemen",
  "conflicts.edit": "Bewerken",
  "conflicts.whatHoldsInPlaceOf": "Wat {path} krijgt in plaats van blok {block}",
  "conflicts.conflict": "Conflict",
  "conflicts.in": "{label} in {checkout}",
  "conflicts.noMergeOrRebaseIs":
    "Er is hier geen merge of rebase bezig, dus er valt niets voort te zetten: commit zoals altijd zodra elk bestand is opgelost.",
  "conflicts.tervinDoesNotFinishThis":
    "Tervin maakt deze niet af: zet hem voort of breek hem af met git in een paneel.",
  "conflicts.nothingIsLeftToResolve": "Er is niets meer op te lossen.",
  "conflicts.inARebaseOursIs":
    "Bij een rebase is ‘van ons’ waar de commits op worden gezet, en ‘van hen’ de commit die wordt overgezet.",
  "conflicts.oursIsWhatWasHere": "‘Van ons’ is wat hier was, en ‘van hen’ is wat binnenkwam.",
  "conflicts.continueThe": "De {word} voortzetten",
  "conflicts.gitGoesOnWithThe":
    "Git gaat verder met de {word} en commit wat hier is opgelost, met het bericht dat het klaarzette.",
  "conflicts.itThenRuns": "Daarna voert het uit: {runs}",
  "conflicts.theWentOn": "De {word} ging verder.",
  "conflicts.abortThe": "De {word} afbreken",
  "conflicts.thisPutsBackToBefore":
    "Dit zet {checkout} terug naar voor de {word}. Elke oplossing gaat verloren",
  "conflicts.andSoIsAnythingUncommitted": ", en ook alles in {lost} wat niet gecommit is.",
  "conflicts.theWasAborted": "De {word} is afgebroken.",
  "conflicts.whatYouTypedForWhich":
    "Wat je typte voor {path}, dat sindsdien veranderd is. Kopieer het om het te gebruiken.",
  "conflicts.conflictsCouldNotBeRead": "Conflicten konden niet gelezen worden: {problem}",
  "conflicts.readingConflicts": "Conflicten worden gelezen.",
  "conflicts.noConflictInAnyCheckout": "Geen conflict in een checkout die git kon lezen.",
  "conflicts.noConflictInAnyCheckout2": "Geen conflict in een checkout, en geen merge of rebase bezig.",
  "conflicts.notRead": "Niet gelezen: {checkout}. {why}",

  // surfaces/review/useFindings.ts
  "findings.theDiffHasChangedSince": "De diff is veranderd sinds deze review.",
  "findings.on": "{at} op {date}",
  "findings.theReviewersCouldNotBe": "De reviewers konden niet gelezen worden: {reason}",
  "findings.theFindingsKeptOnThis": "De bevindingen op deze Task konden niet gelezen worden: {reason}",
  "findings.itDidNotRun": "Het liep niet: {reason}",
  "findings.theProcessEndedOnSignal": "Het proces eindigde op signaal {signal}.",
  "findings.theProcessHadAlreadyExited":
    "Het proces was al gestopt met {code}; iets wat het startte loopt misschien nog.",
  "findings.theProcessWasNotSeen": "Het einde van het proces is niet gezien; het loopt misschien nog.",
  "findings.stoppedNothingItPrintedWas": "Gestopt. Niets van wat het afdrukte is gelezen. {a}",
  "findings.itsOutputPassed1Mib": "De uitvoer kwam boven 1 MiB, dus Tervin stopte het en las niets. {a}",
  "findings.itsOutputCouldNotBe":
    "De uitvoer kon niet gelezen worden, dus Tervin stopte het en las niets. {a}",
  "findings.endedBySignalNoFinding": "Beëindigd door signaal {signal}. Er wordt geen bevinding uit gehaald.",
  "findings.exitNoFindingIsDrawn": "exit {code}. Uit gedeeltelijke uitvoer wordt geen bevinding gehaald.",
  "findings.itClosedItsInputAfter":
    "Het sloot zijn invoer nadat er {bytes} van {textEncoder} bytes naar geschreven waren, dus er wordt geen bevinding uit gehaald.",
  "findings.itsLastErrorOutput": "De laatste foutuitvoer: {stderrTail}",
  "findings.itsFindingsAreKeptOn":
    "De bevindingen staan op de Task die deze wijzigingenset had toen het liep, en die heeft hem niet meer.",
  "findings.notTheFindingsShape": "Niet de vorm van bevindingen: {reason}",
  "findings.thatWasNotRecorded": "Dat is niet vastgelegd: {reason}",
  "findings.shortenedByTervin": "Ingekort door Tervin: {cut}.",
  "findings.listedUnderItsFileTervin":
    "Staat onder het bestand: Tervin kon het niet in de wijzigingen van deze Task plaatsen toen de sidecar het noemde.",
  "findings.readItsOwnDiffSo":
    "{reviewer} las een eigen diff, dus dit is niet geplaatst in de diff die hier getekend is.",
  "findings.orItsHunkIsOver": ", of de hunk is groter dan 64 KiB",
  "findings.listedUnderItsFileThat":
    "Staat onder het bestand: die regel zit niet in de diff die is nagekeken{held}.",
  "findings.theHunkItIsOn": "De hunk waar het op staat is sinds de review veranderd.",
  "findings.candidateTheReviewersClaimNot": "Kandidaat: de bewering van de reviewer, niet nagegaan",
  "findings.verifiedObservedInBlock": "Nagegaan: waargenomen in Block {judgedBy},",
  "findings.anUnrecordedTime": "een niet vastgelegd tijdstip",
  "findings.at": "{judgedBy} om {judgedAt}",
  "findings.perItRead": "Volgens {reviewer} las het {head}.",
  "findings.moreFindingsWereNotDrawn": "Nog {n} bevindingen zijn niet getekend.",
  "findings.reviewWith": "Review met {name}",
  "findings.wasNotRead": "{file} is niet gelezen: {problem}",
  "findings.sendsThisDiffFilesTo":
    "Stuurt deze diff ({n, plural, one {# bestand} other {# bestanden}}) naar {program}. Dat programma kan hem verder sturen.",
  "findings.theProjectDirectory": "de projectmap",
  "findings.theChangeAgainstHeadStaged":
    "De wijziging ten opzichte van HEAD, gestaged en niet gestaged samen, precies zoals ze verstuurd wordt:",
  "findings.itIsHandedTheseArguments":
    "Het krijgt deze argumenten, deze diff op de standaardinvoer, de map hierboven, je HOME en PATH=/usr/bin:/bin:/usr/sbin:/sbin. Het draait als jij, kan je bestanden lezen en zelf het netwerk op, en heeft geen tijdslimiet. Stoppen beëindigt het proces dat Tervin startte, niet een dat dat zelf op de achtergrond start.",
  "findings.perRun": "volgens {name}, run {id}",
  "findings.stopping": "Stopt",
  "findings.runningFor": "Loopt al {elapsed}",
  "findings.perRun2": "volgens {reviewer}, run {id}",

  // surfaces/review/useGitHistory.ts
  "gitHistory.noTervinRecordForThis": "Tervin heeft bij deze commit niets vastgelegd",
  "gitHistory.whoseRoleIsNow": ", waarvan de Role nu {roleName} is",
  "gitHistory.byPerTheCommitMessage": "{taskKey}{role}, door {runtimeId}, volgens het commitbericht",
  "gitHistory.latestRunOf": "Laatste Run van {taskKey}",
  "gitHistory.theHistoryCouldNotBe": "De geschiedenis kon niet gelezen worden: {problem}",
  "gitHistory.readingTheHistory": "De geschiedenis wordt gelezen.",
  "gitHistory.thereIsNoCommitHere": "Hier is nog geen commit.",
  "gitHistory.theNewestCommitsGitLog": "De nieuwste {n} commits. git log heeft de rest.",
  "gitHistory.isAtOlderThanThese": "{checkout} staat op {sha}, ouder dan deze.",
  "gitHistory.nameAFileByIts": "Noem een bestand met zijn pad in de repository.",
  "gitHistory.reading": "{path} wordt gelezen.",
  "gitHistory.isNotText": "{path} is geen tekst.",
  "gitHistory.isEmpty": "{path} is leeg.",
  "gitHistory.onlyItsFirst5000": "Alleen de eerste 5.000 regels worden gelezen.",
  "gitHistory.asLastCommittedHereA":
    "{path} zoals het hier het laatst gecommit is; een regel die sindsdien veranderde is niet gemarkeerd.{found}",

  // surfaces/review/useOverlap.ts
  "overlap.whoseSessionCanContinue": "waarvan de sessie verder kan",
  "overlap.notObservedRunningInThis": "in dit venster niet als lopend waargenomen",
  "overlap.overlapCouldNotBeRead": "Overlap kon niet gelezen worden: {problem}",
  "overlap.readingWhichFilesChanged": "Er wordt gelezen welke bestanden veranderd zijn.",
  "overlap.noFileIsChangedIn": "Geen bestand is in meer dan één actieve checkout veranderd.",
  "overlap.noFileIsChangedIn2":
    "Geen bestand is veranderd in meer dan één van de checkouts die git om {at} kon lezen.",
  "overlap.changedInMoreThanOne":
    "Veranderd in meer dan één actieve checkout, volgens git om {at}. Wie het laatst mergt, moet de eerste erin verwerken.",
  "overlap.notRead": "Niet gelezen: {checkout}. {why}",
  "overlap.andBy": "; en door",
  "overlap.changedBy": "Gewijzigd door {changedIn}.",
  "overlap.open": "{taskKey} openen",

  // surfaces/review/usePullRequest.ts
  "pullRequest.githubMergedPullRequestThe":
    "{key}: GitHub heeft pull request #{number} gemerged. De worktree en de branch blijven bewaard.",
  "pullRequest.sendsToGithubCom": "Gaat naar github.com {repo}.",
  "pullRequest.originIsAPathOn": "origin is een pad op deze machine, {path}, geen host.",
  "pullRequest.originIsWhichIsNot": "origin is {url}, en dat is niet github.com.",
  "pullRequest.thisRepositoryHasNoOrigin": "Deze repository heeft geen remote origin.",
  "pullRequest.took": ", duurde {ms}",
  "pullRequest.startedBeforeThisRead": ", begon {ms} voordat dit gelezen werd",
  "pullRequest.aDeletedAccount": "een verwijderd account",
  "pullRequest.opened": "{url} is geopend.",
  "pullRequest.githubTookTheMergeAnd":
    "GitHub nam de merge aan en meldt haar nog niet als gemerged. Verversen leest het opnieuw.",
  "pullRequest.noThreadIsRecordedFor":
    "Bij deze Task is geen Thread vastgelegd, dus er is niets om naar te sturen.",
  "pullRequest.thisTasksThreadIsNot": "De Thread van deze Task loopt niet in dit venster.",
  "pullRequest.tervinObservesThisThreadIn":
    "Tervin neemt deze Thread waar in een paneel en kan er niet naartoe sturen.",
  "pullRequest.sending": "Versturen",
  "pullRequest.anotherActionIsRunning": "Er loopt al een andere actie",
  "pullRequest.tickAFailedCheckOr": "Vink een mislukte controle of een reviewgesprek aan om te versturen",
  "pullRequest.readingTheLog": "Het log wordt gelezen",
  "pullRequest.sentItemsToTheAgent":
    "{n, plural, one {# onderdeel} other {# onderdelen}} naar de agent gestuurd om {at}.",
  "pullRequest.openingThePullRequest": "De pull request wordt geopend",
  "pullRequest.merging": "Mergen",
  "pullRequest.recordingTheVerdict": "Het oordeel wordt vastgelegd",
  "pullRequest.readingThePullRequest": "De pull request wordt gelezen",
  "pullRequest.originWasAtWhenThis":
    "origin/{branch} stond op {pushedHead} toen deze kloon het het laatst zag, en de branch hier staat op {localHead}.",
  "pullRequest.thisCloneHasNotSeen": "Deze kloon heeft {branch} niet op origin gezien.",
  "pullRequest.pushItUnderCommitAnd":
    "{view} Push hem onder Committen en pushen, in de kopie van de repo van deze Task, of met git push -u origin {branch}.",
  "pullRequest.thePullRequestCouldNot": "De pull request kon niet gelezen worden",
  "pullRequest.theBranchIsOnOrigin":
    "De branch staat op origin, en of er een open pull request bij hoort kon niet gelezen worden",
  "pullRequest.theTasksBranchCouldNot": "De branch van de Task kon niet gelezen worden",
  "pullRequest.theBranchThePullRequest":
    "De branch waar de pull request in gemerged wordt kon niet gelezen worden",
  "pullRequest.pullRequestIsOpenApprove":
    "Pull request #{number} is open. Goedkeuren legt het oordeel vast op commit {short} en laat de branch met rust; Mergen staat hieronder, zodra die commit is goedgekeurd.",
  "pullRequest.uncommittedChangesInTheWorktree":
    "Wijzigingen in de worktree die niet gecommit zijn horen niet bij die commit. Afwijzen en Terugsturen laten de pull request op GitHub open.",
  "pullRequest.githubMergedPullRequestApprove":
    "GitHub heeft pull request #{number} gemerged. Goedkeuren markeert de Task als Klaar en merget hier niets; de worktree en de branch blijven bewaard.",
  "pullRequest.theBranchHereIsAt":
    "De branch hier staat op {localHead}, en dat is niet {head}, de commit die GitHub gemerged heeft.",
  "pullRequest.refreshPullRequest": "Pull request verversen",
  "pullRequest.readThroughGhAt": "Gelezen via gh om {at}.",
  "pullRequest.whenItLastAnsweredPull": "Bij het laatste antwoord was pull request #{number} {state}: {url}",
  "pullRequest.draft": ", concept",
  "pullRequest.intoAt": "{state}{draft}, naar {base}, op {head}. {url}",
  "pullRequest.githubReportsNoChecks": "GitHub meldt geen controles.",
  "pullRequest.send": "{check} versturen",
  "pullRequest.readingTheLog2": "Het log wordt gelezen.",
  "pullRequest.itsNameAndLinkAre": "{missing} De naam en de link ervan worden verstuurd.",
  "pullRequest.moreReviewThreadsWereNot": "Nog {threadsUnread} reviewgesprekken zijn niet gelezen.",
  "pullRequest.githubReportsNoReviewThreads": "GitHub meldt geen reviewgesprekken.",
  "pullRequest.noAuthor": "Geen auteur",
  "pullRequest.on": "{said} bij {t}, {t2}",
  "pullRequest.moreCommentsWereNotRead": "Nog {commentsUnread} opmerkingen zijn niet gelezen.",
  "pullRequest.sendTheThreadOn": "Het gesprek bij {t} versturen",
  "pullRequest.sendTickedToTheAgent": "Aangevinkte naar de agent sturen",
  "pullRequest.composingTheDraft": "Het concept wordt opgesteld",
  "pullRequest.runsThisWithTheTitle": "Voert dit uit, met de titel en tekst hierboven:",
  "pullRequest.draftThePullRequestTo":
    "Maak een concept van de pull request om het te lezen voordat je hem aanmaakt.",
  "pullRequest.mergeIsNotOffered": "Mergen wordt niet aangeboden. {reason}",

  // surfaces/review/useReach.ts
  "reach.anUnnamedCommit": "een commit zonder naam",
  "reach.dependentsAreNeitherChangedNor":
    "{n, plural, one {# afhankelijke is niet gewijzigd en niet getest} other {# afhankelijken zijn niet gewijzigd en niet getest}}, van de {total} van {m, plural, one {het ene gewijzigde symbool} other {de # gewijzigde symbolen}}, volgens Proofmesh bij momentopname {snapshot} ({commit}).",
  "reach.askingProofmesh": "Proofmesh wordt gevraagd…",
  "reach.checkWhatThisChangeReaches": "Nagaan wat deze wijziging bereikt (Proofmesh)",
  "reach.proofmeshCouldNotAnswer": "Proofmesh kon niet antwoorden: {problem}",
  "reach.commits": "Commits {base}..{head}.",
  "reach.uncommittedWorkHereIsNot":
    "Werk hier dat niet gecommit is valt erbuiten: Proofmesh leest commits, dus het wordt nagegaan zodra de agent commit.",
  "reach.whichChangedNeitherChangedNor":
    "{name} {relation} {onName} ({onPath}:{onLine}), dat veranderd is; niet gewijzigd en niet getest. Grond: {basis}.",
  "reach.moreNotListed": "nog {n} niet genoemd.",
  "reach.proofmeshFoundNoTestThat": "Proofmesh vond geen test die deze wijziging bereikt.",
  "reach.testsThatReachThisChange": "Tests die deze wijziging bereiken, volgens Proofmesh: {tests}.",
  "reach.theListMayMissTests": "De lijst kan tests missen: {testsIncomplete}",

  // surfaces/review/useReviewVoice.ts
  "reviewVoice.noSheetAndNothingWas": "Geen overzicht, en er is niets verstuurd: {reason}",
  "reviewVoice.itDidNotRun": "Het liep niet: {reason}",
  "reviewVoice.tervinHasNoAnswerAbout":
    "Tervin heeft geen antwoord over deze review, en ze heeft misschien gelopen: {reason}",
  "reviewVoice.stopDidNotReachThe": "Stoppen bereikte de review niet.",
  "reviewVoice.inReviewVoicesStore": "{stdout} In de opslag van review-voice.",
  "reviewVoice.reviewVoiceGaveNoAccount": "review-voice gaf geen verslag van run {runId}. {out}",
  "reviewVoice.readingTheCommits": "De commits worden gelezen…",
  "reviewVoice.reviewCommitsWithReviewVoice": "Commits nakijken met Review Voice",
  "reviewVoice.reviewAgainstWithReviewVoice": "{head} tegen {base} nakijken met review-voice {version}",
  "reviewVoice.withTheConfigurationIn": "met de configuratie in {claudeConfigDir}",
  "reviewVoice.sendsTheDiffOfThe":
    "Stuurt de diff van de commits van {mergeBase} tot {head} ({length}) naar Claude, via Claude Code op {claude}{sheet}. Het wordt in rekening gebracht bij het account waarmee dat is ingelogd, en dat heeft Tervin niet nagegaan.",
  "reviewVoice.itsAgentsMayReadAny":
    "De agents ervan mogen elk bestand van die commit lezen en alles wat review-voice in de map van de review zet: de gewijzigde bestanden zoals ze ervoor waren, de laatste tien commits op elk, wie de commits schreef, de rapporten over de wijziging, en de configuratie bij de basiscommit, met namen van reviewers en opdrachten. Wat ze lezen gaat ook naar Claude.",
  "reviewVoice.excerptsOfPastReviewsFrom":
    "Stukken uit eerdere reviews uit {store} kunnen meegaan: die van jou, en die van anderen of uit andere repositories die review-voice daar heeft gesynchroniseerd. De review wordt daar vastgelegd, onder {repository}.",
  "reviewVoice.uncommittedChangesAreNotReviewed":
    "Wijzigingen die niet gecommit zijn worden niet nagekeken. Er wordt niets op GitHub geplaatst, en de eigen opdrachten van de repository worden niet uitgevoerd. De agents ervan draaien onder de grenzen van review-voice, niet onder Tervin Rules.",
  "reviewVoice.reviewVoiceLeftOutA": "review-voice liet een document met afspraken weg: {line}",
  "reviewVoice.reviewingAgainst": "{head} tegen {base} wordt nagekeken, {floor}:{seconds}",
  "reviewVoice.reviewVoiceOnAgainst": "review-voice {version} op {short} tegen {base}",
  "reviewVoice.reviewVoiceLeftNoDiff":
    "review-voice liet geen diff achter om met die van het overzicht te vergelijken.",
  "reviewVoice.theDiffReviewVoiceTook": "De diff die review-voice nam is niet die van het overzicht.",
  "reviewVoice.heldBack": "Achtergehouden, {verdict}: {reason}",
  "reviewVoice.runInReviewVoicesStore": "Run {runId} in de opslag van review-voice.",
  "reviewVoice.thereIsNoReportTo": "Er is geen rapport om te tekenen. {out}",
  "reviewVoice.stoppedAfterSSoThese": "Gestopt na {stoppedAfterSecs} s, dus dit is geen volledige review.",
  "reviewVoice.onASignal": "op een signaal",
  "reviewVoice.reviewVoiceExitedSoThis":
    "review-voice stopte met exit {exit}, dus dit is geen voltooide review. {stderr}",
  "reviewVoice.reviewVoiceRaisedNoFinding": "review-voice noemde geen bevinding",
  "reviewVoice.raised": "{n} genoemd",
  "reviewVoice.heldBack2": ", {n} achtergehouden",

  // surfaces/review/useRewrite.ts
  "rewrite.yourProjectDirectory": "Je projectmap",
  "rewrite.readingTheStashes": "De stashes worden gelezen.",
  "rewrite.thereIsNoStashIn": "Er is geen stash in deze repository.",
  "rewrite.stashesBelongToTheWhole":
    "Stashes horen bij de hele repository, in welke checkout ze ook gemaakt zijn.",
  "rewrite.apply": "Toepassen",
  "rewrite.appliedToAndKept": "Toegepast op {where}, en bewaard.",
  "rewrite.pop": "Pop",
  "rewrite.appliedToAndTakenOff":
    "Toegepast op {where}, en van de lijst gehaald. git stash store {sha} zet haar terug.",
  "rewrite.drop": "Laten vallen",
  "rewrite.thisTakesOffTheList": "Dit haalt “{subject}” van de lijst zonder haar toe te passen.",
  "rewrite.droppedUntilGitCleansUp": "Weggehaald. Tot git opruimt zet git stash store {sha} haar terug.",
  "rewrite.pick": "Pick",
  "rewrite.squash": "Squash",
  "rewrite.reword": "Reword",
  "rewrite.drop2": "Drop",
  "rewrite.chooseWhoseCopyOfThe": "Kies wiens kopie van de repo je op je projectmap wilt rebasen.",
  "rewrite.readingTheCommits": "De commits worden gelezen.",
  "rewrite.commitsOfOldestFirstOnto":
    "{n, plural, one {# commit} other {# commits}} van {branch}, oudste eerst, op {target}, waar je projectmap staat.",
  "rewrite.thisCopyOfTheRepo":
    "Deze kopie van de repo, of je projectmap, is veranderd sinds deze commits gelezen zijn. Ververs om ze opnieuw te lezen.",
  "rewrite.runTheRebase": "De rebase uitvoeren",
  "rewrite.andLeavesOut": "en laat {dropped} weg",
  "rewrite.tervinStoresEachNewMessage":
    "Tervin bewaart elk nieuw bericht eerst in git; de opdracht noemt het bij zijn id.",
  "rewrite.thisRewritesRunItWhen":
    "Dit herschrijft {branch}{dropped}. Voer het uit als er geen agent in deze kopie van de repo werkt. git branch <name> {headSha} brengt terug wat het verving.{steps}",
  "rewrite.theRebaseStoppedPartwaySettle":
    "De rebase stopte halverwege. Los het op onder Conflicten. {stopped}",
  "rewrite.theRebaseStoppedPartway": "De rebase stopte halverwege.",
  "rewrite.rebasedGitBranchNameBrings": "Gerebased. git branch <name> {before} brengt terug wat het verving.",
  "rewrite.chooseWhoseCopyOfThe2": "Kies van wiens kopie van de repo je de checkpoints wilt zien.",
  "rewrite.readingTheCheckpoints": "De checkpoints worden gelezen.",
  "rewrite.noCheckpointYetOneIs":
    "Nog geen checkpoint. Er wordt er een gemaakt voordat een prompt naar de agent gaat, en na elke opdracht die hier klaar is.",
  "rewrite.takenBeforeEachPromptWent":
    "Gemaakt voordat elke prompt naar de agent ging en na elke opdracht die hier klaar was, nieuwste eerst. Bestanden die git negeert, en repositories die in deze gekloond zijn, zitten er niet in, en terugzetten laat ze met rust. Stop de agent voordat je terugzet.",
  "rewrite.restore": "Terugzetten",
  "rewrite.thisPutsTheFilesIn":
    "Dit zet de bestanden in deze kopie van de repo terug zoals ze hier waren. Commits blijven zoals ze zijn. Tervin maakt eerst een checkpoint van de bestanden zoals ze nu zijn, dus er gaat niets verloren.",
  "rewrite.restoredCheckpointHoldsTheFiles":
    "Teruggezet. Checkpoint {before} bevat de bestanden zoals ze waren, en dat terugzetten brengt ze terug.",

  // surfaces/review/useVerdict.ts
  "verdict.currentRole": "{roleName} (huidige Role)",
  "verdict.noRole": "Geen Role",
  "verdict.runtimeNotRecorded": "runtime niet vastgelegd",
  "verdict.runtimeLastRecorded": "{runtimeName} (laatst vastgelegde runtime)",
  "verdict.testsReportedInTheOutput":
    ", tests gemeld in de uitvoer van {testsCommand}: {passed} geslaagd, {failed} mislukt",
  "verdict.noTestRunObserved": ", geen testrun waargenomen",
  "verdict.on": "{role} op {runtime}{tests}",
  "verdict.itsChangeCouldNotBe": "De wijziging ervan kon niet gelezen worden",
  "verdict.changedSinceTheBase": "{files} gewijzigd sinds de basis",
  "verdict.outsideThisProjectsDirectoryWhich":
    "{outside} buiten de map van dit project, die een goedkeuring ook merget",
  "verdict.notCommittedWhichAnApproval": "{uncommitted} niet gecommit, die een goedkeuring niet merget",
  "verdict.testsReportedInTheOutput2":
    "Tests gemeld in de uitvoer van {testsCommand}: {passed} geslaagd, {failed} mislukt",
  "verdict.noTestRunObserved2": "Geen testrun waargenomen",
  "verdict.pendingVerdictsCouldNotBe": "{failure} Openstaande oordelen konden niet ververst worden: {reason}",
  "verdict.approve": "Goedkeuren",
  "verdict.approveAndMerge": "Goedkeuren en mergen",
  "verdict.pickedOnTheVerdictIs": "{title} gekozen op {key}. Het oordeel gaat over dat werk.",
  "verdict.recordingTheVerdict": "Het oordeel wordt vastgelegd",
  "verdict.waitingForGithub": "Wacht op GitHub",
  "verdict.readingPendingVerdicts": "Openstaande oordelen worden gelezen",
  "verdict.chooseTheTaskThisVerdict": "Kies de Task waar dit oordeel over gaat",
  "verdict.pickALaneFirst": "Kies eerst een lane",
  "verdict.thePickedLanesBranchCould": "De branch van de gekozen lane kon niet gelezen worden",
  "verdict.reconcileTheIncompleteLaunchBefore":
    "Handel eerst de onvolledige start af voordat je goedkeurt en merget",
  "verdict.writeANoteBeforeSend": "Schrijf een notitie voordat je terugstuurt of afwijst",
  "verdict.writeTheReasonForApproving": "Schrijf in de notitie waarom je tegen Unknot in goedkeurt",
  "verdict.approvedAtNothingIsMerged": "{key}: goedgekeurd op {head}. Er is niets gemerged.",
  "verdict.approvedGithubHadAlreadyMerged":
    "Goedgekeurd. GitHub had het al gemerged; de worktree en de branch blijven bewaard.",
  "verdict.approvedAndSquashMergedThe":
    "Goedgekeurd en met squash gemerged; de worktree en de branch zijn verwijderd.",
  "verdict.approvedNoWorktreeToDelete":
    "Goedgekeurd. Er was geen worktree te verwijderen en er is niet gemerged.",
  "verdict.rejectedAndCancelledAnyWorktree":
    "Afgewezen en geannuleerd; een worktree blijft bewaard tot het archiveren.",
  "verdict.sentBackToInProgress": "Teruggestuurd naar Bezig met de notitie als volgende prompt.",
  "verdict.sentBackToReadyFor":
    "Teruggestuurd naar Klaar voor agent met de notitie erbij. In dit venster is geen Thread om een prompt te geven.",
  "verdict.itsCardSaysWhatBecame": "Op de kaart staat wat er met de andere lanes gebeurde.",
  "verdict.pickTheLaneThisVerdict":
    "Kies de lane waar dit oordeel over gaat. Het werk ervan wordt dat van de Task, en er wordt één keer gekozen.",
  "verdict.rejectNeedsNoPickIt":
    "Afwijzen vraagt geen keuze: het stopt elke lane en bewaart de worktrees tot de Task gearchiveerd wordt.",
  "verdict.anyVerdictStopsTheOther":
    "Elk oordeel stopt de andere lanes. Goedkeuren verwijdert daarna hun worktrees waar alles gecommit is, en bewaart hun branches. Bestanden die git negeert gaan met een worktree mee.",
  "verdict.reconcileTheIncompleteLaunchBefore2":
    "Handel de onvolledige start af voordat je goedkeurt en merget; de branch of worktree ervan is niet vastgelegd.",
  "verdict.worktreeRejectKeepsItUntil":
    "Worktree: {worktree}. Afwijzen bewaart hem tot het archiveren; Goedkeuren en mergen verwijdert hem en de branch zodra de merge erin zit.",
  "verdict.noWorktreeToDeleteApprove":
    "Geen worktree te verwijderen. Goedkeuren legt het oordeel vast zonder te mergen.",
  "verdict.or": "{approveLabel} of",
  "verdict.aRunningThreadWasObserved":
    "Bij de laatste verversing is in dit venster een lopende Thread waargenomen. Terugsturen gaat dat opnieuw na voordat deze notitie verstuurd wordt; {github}Afwijzen vraagt hem te stoppen.",
  "verdict.noThreadToPromptWas":
    "Bij de laatste verversing is in dit venster geen Thread waargenomen om een prompt te geven. Terugsturen gaat dat opnieuw na en zet de notitie bij Klaar voor agent als er geen loopt.",
  "verdict.threadLivenessCoversThisWindow":
    "Of een Thread leeft geldt alleen voor dit venster; een Thread onder een daemon die dit venster nooit startte wordt hier niet waargenomen.",
  "verdict.squashIntoAsReviewLast": "Squash naar {landsOn}, zoals Review het laatst las",
  "verdict.squashIntoTheProjectsBranch":
    "Squash naar de branch van het project, die hier genoemd wordt zodra de wijziging van de Task gelezen is",
  "verdict.perProjectSquashMergeOr":
    "{landsOn}. Instellingen per project voor squash, merge of rebase zijn nog niet gebouwd.",
  "verdict.theCommitMessageUsesThe":
    "Het commitbericht gebruikt de sleutel van de Task, de titel en de beschikbare naamsvermelding; het hier bewerken is nog niet gebouwd.",
  "verdict.theLanesConvergedEveryOne":
    "De lanes kwamen op hetzelfde uit: elke lane die liep committe dezelfde inhoud",
  "verdict.taskAwaitingVerdict": "Task die op een oordeel wacht",
  "verdict.chooseATask": "Kies een Task",
  "verdict.tasksInReview": "Tasks in Review",
  "verdict.noGateWasRecordedFor": "Voor deze Task is geen gate vastgelegd",
  "verdict.sendBack": "Terugsturen",
  "verdict.reject": "Afwijzen",

  // surfaces/runs/RunsSurface.tsx
  "runs.theRunsCouldNotBe": "De runs konden niet gelezen worden",
  "runs.readRunsAgain": "Runs opnieuw lezen",
  "runs.noRunsMatchThisPage": "Geen runs passen bij deze pagina",
  "runs.showNewestRuns": "Nieuwste runs tonen",
  "runs.newTabInTheCommand": "Nieuwe tab in het opdrachtenpalet",
  "runs.opensAShellItsFinished": "opent een shell; de opdrachten die daarin klaar zijn verschijnen hier.",
  "runs.theTraceCouldNotBe": "De trace kon niet gelezen worden",
  "runs.readTraceAgain": "Trace opnieuw lezen",

  // surfaces/runs/useRunCheckpoints.ts
  "runCheckpoints.passed": "{passed} geslaagd",
  "runCheckpoints.failed": "{failed} mislukt",
  "runCheckpoints.theSameFilesAsThe": "Dezelfde bestanden als de uitgecheckte commit",
  "runCheckpoints.unchangedSinceTheCheckpointBefore": "Onveranderd sinds het vorige checkpoint",
  "runCheckpoints.sinceTheCheckpointBefore": "{changed} sinds het vorige checkpoint",
  "runCheckpoints.checkpointsOnRun": "Checkpoints op run_{thread}",
  "runCheckpoints.readingTheCheckpoints": "De checkpoints worden gelezen.",
  "runCheckpoints.noCheckpointsYetOneIs":
    "Nog geen checkpoints. Er wordt er een gemaakt na elke opdracht die klaar is in de kopie van de repo van deze Thread.",
  "runCheckpoints.tervinHoldsNoCheckpointOf":
    "Tervin heeft geen checkpoint van de opdrachten van deze Thread. Ze worden alleen gemaakt voor een agent met een eigen kopie van de repo, en verdwijnen als die kopie verwijderd wordt.",

  // surfaces/runs/useRuns.ts
  "runs.you": "Jij",
  "runs.sidecarTervinStarted": "{name} (sidecar die Tervin startte)",
  "runs.extensionsProgram": "{id} (programma van een extensie)",
  "runs.notKnown": "niet bekend",
  "runs.anActorThisBuildCannot": "een uitvoerder die deze build niet kan lezen",
  "runs.notObserved": "niet waargenomen",
  "runs.rowsCheckedEverySealAgreed": "{checked} rijen nagegaan; elk zegel klopte.",
  "runs.firstBrokenSealRowRun":
    "Eerste gebroken zegel: rij {atSeq}, Run {runId}; {checked} rijen nagegaan. {detail}",
  "runs.cannotReadRowRunRows": "Kan rij {atSeq}, Run {runId} niet lezen; {checked} rijen nagegaan. {detail}",
  "runs.theEndDoesNotMatch": "Het einde klopt niet: {detail}; {checked} rijen nagegaan.",
  "runs.sealCannotDecideAtRow":
    "Het zegel kan niet beslissen bij rij {atSeq}, Run {runId}; {checked} rijen nagegaan. {detail}",
  "runs.theTraceCouldNotBe2": "De trace kon niet gekopieerd worden: {reason}",
  "runs.theChainCouldNotBe": "De keten kon niet nagegaan worden: {reason}",
  "runs.runsRecordWhatHappenedThread":
    "Runs leggen vast wat er gebeurde; gebeurtenissen van een Thread tonen wat is waargenomen.",
  "runs.thisPageReachedItsLimit": "; deze pagina zit aan haar grens, dus er kunnen er meer zijn",
  "runs.rowsReadNewestFirst": "{n} rijen gelezen, nieuwste eerst{runs}.",
  "runs.traceCopiedAsMarkdown": "Trace gekopieerd als Markdown.",
  "runs.theClipboardRefusedTheTrace": "Het klembord weigerde de trace.",
  "runs.copiedAsAnUnsignedIn":
    "Gekopieerd als niet-ondertekende in-toto-verklaring. Dit is geen handtekening: wie het hele bestand kan herschrijven, kan de keten mee herschrijven.",
  "runs.theClipboardRefusedTheStatement": "Het klembord weigerde de verklaring.",

  // surfaces/settings/SettingsSurface.tsx
  "settings.typeACommandLineTo": "Typ eerst een opdrachtregel om te proberen.",

  // surfaces/settings/about.tsx
  "about.theAgentNativeTerminalWorkspace": "De terminalwerkplek gemaakt voor agents.",
  "about.version": "Versie {version}",
  "about.workspaceDatabaseBlocksEventsAnd":
    "De database van de werkplek, Blocks, gebeurtenissen en het auditlog staan lokaal.",
  "about.noTelemetryNoCloudSync": "Geen telemetrie. Geen cloudsynchronisatie. Geen account.",
  "about.tervinItselfReachesTheNetwork":
    "Tervin zelf gaat alleen het netwerk op op de plekken die SECURITY.md noemt, elk met wat er meegaat. Een agent die je draait is een apart programma en verbindt met zijn eigen aanbieder. Voor elke HTTP-MCP-server die je inschakelt geeft Tervin een geschikte ACP-agent de URL en headers, ook een bearer token. De agent verbindt met de server.",

  // surfaces/settings/agents.tsx
  "agents.tervinDidNotFindThe":
    "Tervin heeft {displayName} niet gevonden. De opmerking hieronder zegt hoe je het installeert.",
  "agents.tervinFoundReadyToStart":
    "Tervin vond {displayName} klaar om te starten. Zoeken voert geen beurt uit, dus dat bewijst niet dat het werkt.",
  "agents.tervinFoundAndItIs":
    "Tervin vond {displayName}, en het is niet klaar. De opmerking hieronder zegt waarom.",
  "agents.duplicateId": "dubbel id: {shadowedProfileNote}",
  "agents.sharedAccount": "gedeeld account",
  "agents.aVariableShownAs": "Een variabele die als",
  "agents.isReadFromTheEnvironment":
    "getoond wordt, komt uit de omgeving waarin Tervin gestart is; Tervin bewaart de waarde niet. Is ze daar niet gezet, dan start de Thread niet en zegt hij welke ontbreekt.",
  "agents.profilesLiveIn": "Profielen staan in",
  "agents.theTervinConfigDirectory": "de configuratiemap van Tervin",
  "agents.andAnEditThatDoes":
    ", en een bewerking die niet te lezen is wordt gemeld, terwijl de geladen profielen in gebruik blijven.",
  "agents.mcpServersForAcpAgents": "MCP-servers voor ACP-agents staan in",
  "agents.readByEachSessionAs": ", dat elke sessie leest als ze start.",
  "agents.addProfile": "Profiel toevoegen",
  "agents.lookingForInstalledAgents": "Er wordt naar geïnstalleerde agents gezocht…",
  "agents.tervinGates": "Gates van Tervin",
  "agents.observed2": "Waargenomen",
  "agents.theListsBelowAreThings":
    "De lijsten hieronder zijn dingen die gebeurd zijn, en een runtime zonder een van beide ontbreekt in plaats van als nul getoond te worden.",
  "agents.supportedWhereARuntimeSupports":
    "Ondersteund waar een runtime het ondersteunt, en nergens verplicht: Tervins eigen gate voor toestemming, plan en tool-gebeurtenissen gaan niet via MCP.",
  "agents.channelRelay": "Kanaaldoorgifte {level}: {channelRelay}",
  "agents.servers": "{n} servers",
  "agents.n1ToolInTheSession": "1 tool in de sessie",
  "agents.toolsInTheSession": "{tools} tools in de sessie",
  "agents.mcpServersForAcpAgents2": "MCP-servers voor ACP-agents worden ingesteld in",
  "agents.whichEachSessionReadsAs":
    ", dat elke sessie leest als ze start; een server verschijnt hierboven zodra een sessie hem gemeld heeft.",
  "agents.notSupported": "niet ondersteund",
  "agents.askingTheHostWhetherThe": "De host wordt gevraagd of de MCP-server aan staat…",
  "agents.add": "Voeg",
  "agents.asAnMcpServerIn":
    "als MCP-server toe in de configuratie van je agent. Niets luistert tot een agent het start: geen socket en geen poort, alleen de stdin en stdout van dat proces.",
  "agents.askingTheHostWhetherProject": "De host wordt gevraagd of projectnotities worden aangeboden…",
  "agents.askingTheHostWhetherPassages":
    "De host wordt gevraagd of passages uit projectbestanden worden aangeboden…",
  "agents.askingTheHostWhetherExternal": "De host wordt gevraagd of externe besturing aan staat…",
  "agents.noSocketIsBoundSo":
    "Er is geen socket gebonden, dus tervin ctl kan nergens mee verbinden. De twee AppleScript-opdrachten beantwoorden nog wel de programma's die de keuze hieronder toelaat. Zet dit uit om ze te sluiten, of uit en weer aan om de socket opnieuw te proberen.",
  "agents.messages": "{n} berichten",
  "agents.mostRecent": "Meest recent, {row}",
  "agents.hideMessage": "Bericht verbergen",
  "agents.showMessage": "Bericht tonen",
  "agents.noMessageBodyWasKept": "Er is geen inhoud van het bericht bewaard",
  "agents.partsOfThisMessageWere":
    "Delen van dit bericht zijn verwijderd voordat het bewaard werd. Wat volgt is niet volledig wat de runtime stuurde.",
  "agents.reading": "Lezen…",
  "agents.nothingIsStoredUnderThis":
    "Onder de verwijzing van deze gebeurtenis is niets bewaard. Ofwel de adapter bewaarde er geen inhoud bij, ofwel de bewaartermijn heeft die al verwijderd.",
  "agents.checking": "Nagaan…",
  "agents.add2": "Toevoegen",
  "agents.theEndpointIsBeingChecked": "Het eindpunt wordt nagegaan.",
  "agents.aNameAndAnAddress": "Er zijn een naam en een adres nodig.",
  "agents.theNameAndAddressAre": "De naam en het adres worden in agents.toml geschreven, met",
  "agents.addedIfYouLeaveIt":
    "erachter als je dat weglaat, zodat het eindpunt een herstart overleeft. Het derde veld is de naam van een omgevingsvariabele, geen sleutel: de waarde wordt gelezen uit de omgeving waarin Tervin gestart is en wordt nooit naar schijf geschreven. Is ze niet gezet, dan zegt de rij Lokaal onder Modelaanbieders dat en noemt haar.",
  "agents.added": "{displayName}{discovery} is toegevoegd.",
  "agents.adding": "Toevoegen…",
  "agents.theAgentIsBeingAdded": "De agent wordt toegevoegd.",
  "agents.aNameAndACommand": "Er zijn een naam en een opdracht nodig.",

  // surfaces/settings/appearance.tsx
  "appearance.block": "Blok",
  "appearance.underline": "Onderstreping",
  "appearance.bar": "Streep",
  "appearance.full16ColourTerminalPalettes":
    "Er worden {n} volledige terminalpaletten van 16 kleuren meegeleverd, plus wat je zelf schrijft. Het thema hierboven verandert ze niet.",
  "appearance.weakest1": "zwakste {ratio}:1",
  "appearance.newPalette": "Nieuw palet",
  "appearance.edit": "{name} bewerken",
  "appearance.toChangeAPaletteYou": "Pas een palet dat je zelf schreef eerst toe om het te veranderen.",
  "appearance.startsFromTheAppliedPalette":
    "Begint bij het toegepaste palet; importeer een paletbestand vanuit de editor.{appliedIsCustom}",
  "appearance.ifTheFourGlyphsAfter":
    "Verschijnen de vier tekens na de pijlen als vakjes, dan is het gekozen lettertype geen Nerd Font.",
  "appearance.sizePx": "Grootte · {fontSize}px",
  "appearance.lineHeight": "Regelhoogte · {lineHeight}",
  "appearance.dimInactivePanes": "Inactieve panelen dimmen · {inactivePaneDim}",
  "appearance.panesWithoutTheKeyboardFade":
    "Panelen zonder het toetsenbord vervagen naar de achtergrond van de terminal, tot hooguit {round}% zodat het teken van een bel op de rand zichtbaar blijft.",
  "appearance.scrollbackLines": "Scrollback · {scrollback} regels",
  "appearance.rowsEachPaneKeepsIn":
    "Rijen die elk paneel in het geheugen houdt zolang het bestaat. Zoeken in het paneel en Overal zoeken lezen ze allemaal.",
  "appearance.measuredByGraphemeCluster": "Gemeten per grafeemcluster",
  "appearance.measuredOneCharacterAtA": "Gemeten per teken",
  "appearance.drawsAFlagASkin":
    "Tekent een vlag, een huidskleur of een ZWJ-familie als één teken van twee cellen.",
  "appearance.commandColours": "Kleuren in opdrachten",
  "appearance.colourTheCommandAsYou": "De opdracht kleuren terwijl je typt",
  "appearance.inZshAndBashUnless":
    "In zsh en bash, tenzij je shell de regel al kleurt. In zsh krijgt een programma dat niet bestaat een gestippelde onderstreping; waar Tervin het niet kan zeggen wordt niets getekend. Er wordt niets naar de shell gestuurd.",
  "appearance.onForInterfaceText": "Aan voor tekst van de interface",
  "appearance.off": "Uit",
  "appearance.onInTheTerminalGrid": "Aan in het terminalraster",
  "appearance.offInTheTerminalGrid": "Uit in het terminalraster",
  "appearance.joinsAndTheLikeIn":
    "Voegt => != en dergelijke samen in panelen, waar het lettertype ze als één teken tekent.",
  "appearance.reopeningTheLastSession": "De laatste sessie heropenen",
  "appearance.startingWithOneEmptyPane": "Beginnen met één leeg paneel",
  "appearance.inMemoryOnlyNeverOn":
    "Alleen in het geheugen, nooit op schijf, hooguit {pASTEHISTORYCAP} items en geleegd zodra je dit uitzet. Niet de geschiedenis van het klembord van het systeem: die kan Tervin niet lezen.",
  "appearance.keepingTheLast": "De laatste {pASTEHISTORYCAP} worden bewaard",
  "appearance.keepingNothing": "Er wordt niets bewaard",
  "appearance.motionFollowsSystemSettingsAccessibility":
    "Beweging volgt Systeeminstellingen → Toegankelijkheid → Beeldscherm → Verminder beweging. De eigen animatie van een programma in de terminal blijft: Tervin bewerkt de uitvoer ervan niet.",
  "appearance.tabs": "Tabs",
  "appearance.newTerminal": "Nieuwe terminal",
  "appearance.newTab": "Nieuwe tab",
  "appearance.newPane": "Nieuw paneel",
  "appearance.newWindow": "Nieuw venster",
  "appearance.fileExplorer": "Bestandsverkenner",
  "appearance.left": "links",
  "appearance.right": "rechts",
  "appearance.clickingAFileOpensIt": "Klikken op een bestand opent het in een paneel.",
  "appearance.copyPath": "Pad kopiëren",
  "appearance.besideTheNameTypesThe":
    "naast de naam typt het pad, met aanhalingstekens voor de shell, bij de prompt van het paneel in focus, zonder Return.",
  "appearance.theFallbackRecordHasBeen":
    "De notitie over de terugval is gewist, maar de renderer staat nog vast op {renderer}. Kies hieronder Automatisch om Tervin WebGL opnieuw te laten proberen.",
  "appearance.tryTheFastRendererAgain": "De snelle renderer opnieuw proberen",
  "appearance.use": "Gebruiken",
  "appearance.untilTheyHaveBeenOut": "tot ze een minuut uit beeld zijn geweest",
  "appearance.rendererPinnedToPanesOpened":
    "De renderer staat vast op {renderer}. Panelen die je vanaf nu opent gebruiken hem; panelen die al open zijn houden de renderer waarmee ze begonnen{mode}.",

  // surfaces/settings/boardrules.tsx
  "boardrules.tervinCouldNotReadThis":
    "Tervin kon de boardregels van dit project niet lezen, dus er staan er geen in de lijst. {unread}",
  "boardrules.noBoardRulesInThis": "Geen boardregels in dit project",
  "boardrules.addRule": "Regel toevoegen",
  "boardrules.chooseTheTwoStatusesBelow":
    "Kies hieronder de twee statussen; Regel toevoegen bewaart dat paar, ingeschakeld.",
  "boardrules.board": "board",
  "boardrules.whenATaskMovesInto": "Als een Task gaat naar",
  "boardrules.moveItTo": "verplaats hem naar",
  "boardrules.moveItTo2": "Verplaats hem naar",

  // surfaces/settings/checks.tsx
  "checks.checkName": "Controle {n}, naam",
  "checks.checkCommand": "Controle {n}, opdracht",
  "checks.runCheckEarlier": "Controle {n} eerder uitvoeren",
  "checks.runEarlier": "Eerder uitvoeren",
  "checks.removeCheck": "Controle {n} verwijderen",
  "checks.remove": "Verwijderen",
  "checks.addCheck": "Controle toevoegen",
  "checks.saveChecks": "Controles bewaren",

  // surfaces/settings/fromotherterminals.ts
  "fromotherterminals.on": "{name} op {keys}",

  // surfaces/settings/hostdisconnect.tsx
  "hostdisconnect.wait": "Wachten",
  "hostdisconnect.pauseTheRun": "De run pauzeren",
  "hostdisconnect.whileNoOneIsAttached": "Zolang niemand gekoppeld is aan een run op {alias}",
  "hostdisconnect.stopsTheAgentWithSigstop":
    "Stopt de agent met SIGSTOP als de laatste client loskoppelt en gaat verder bij het aankoppelen; een verzoek dat onderweg is kan verloren gaan. Een dichte klep telt pas als de host het merkt: na uren, misschien.",
  "hostdisconnect.tervinSetsNothingThereWhere":
    "Tervin stelt daar niets in: waar de CLI van de agent iets vraagt, wacht de prompt ervan in zijn paneel tot je weer aankoppelt. De eigen instellingen op de host, die Tervin niet leest, kunnen de agent laten handelen zonder te vragen.",
  "hostdisconnect.aStandingDenyOnlyPolicy":
    "Een vast beleid op de host dat alleen weigert is niet gebouwd: het vraagt een nagekeken ontwerp. Het zou een tweede beoordelaar van regels zijn op een machine waar Tervin geen zeggenschap over heeft.",

  // surfaces/settings/integrations.tsx
  "integrations.gaveNoAnswer": "gaf geen antwoord",

  // surfaces/settings/isolation.tsx
  "isolation.worktree": "Worktree",
  "isolation.container": "Container",
  "isolation.savingTheImagesIdIs": "Bewaren: het id van de image wordt uit docker gelezen.",
  "isolation.checkingShortContainersStartAnd":
    "Controleren: korte containers starten en worden verwijderd, binnen 75 seconden.",
  "isolation.noTerminalPaneIsOpen": "Er is geen terminalpaneel open om de buildregel in te typen.",
  "isolation.theFocusedPaneIsOn":
    "Het paneel in focus zit op een andere machine, en het bestand van dit project staat daar niet.",
  "isolation.thisProjectsPathHoldsA":
    "Het pad van dit project bevat een aanhalingsteken of een backslash, en daar gaan shells verschillend mee om, dus er wordt geen regel getypt.",
  "isolation.theFocusedPaneHasNo": "Het paneel in focus heeft geen shell om in te typen.",
  "isolation.readingDockerNoContainerIs": "docker wordt gelezen. Er wordt geen container gestart.",
  "isolation.defaultTier": "Standaardniveau",
  "isolation.containerImage": "Containerimage",
  "isolation.imageTag": "Tag van de image",
  "isolation.mounts": "Mounts",
  "isolation.dockerAndRunsc": "docker en runsc",
  "isolation.save": "Bewaren",
  "isolation.savedForThisProjectIn": "Voor dit project bewaard in isolation.toml.",
  "isolation.theOpenProjectIsNot": "Het open project is nog niet bekend, dus er is nergens om te bewaren.",
  "isolation.checkTheImage": "De image controleren",
  "isolation.runsTheChosenProfilesAgent":
    "Voert de agent van het gekozen profiel uit met --version, en daarna één container om waar te nemen, elk met de vlaggen van een echte start. Er wordt niets opgehaald.",
  "isolation.profileToCheck": "Profiel om te controleren",
  "isolation.selectAProfile": "Kies een profiel",
  "isolation.profiles": "Profielen",
  "isolation.selectAProfileToCheck": "Kies een profiel om de agent ervan in de image te controleren.",
  "isolation.check": "Controleren",
  "isolation.saveRecordsYourConsentTo":
    "Bewaren legt je toestemming vast voor precies de tekst hieronder, SHA-256 {digest}, en zet de image {tag} vast.",
  "isolation.thisProjectsOwnFileSha":
    "Het eigen bestand van dit project, SHA-256 {digest}. Lees het, bouw het, en gebruik het dan. Image bouwen typt de dockerregel in je terminal en drukt niet op Return.",
  "isolation.buildImage": "Image bouwen",
  "isolation.useThisFile": "Dit bestand gebruiken",
  "isolation.theTextOfTervinDockerfile": "De tekst van .tervin/Dockerfile",

  // surfaces/settings/keyboard.tsx
  "keyboard.commandsYouStoppedTervinSuggesting":
    "Opdrachten die Tervin van jou niet meer mag voorstellen, in elk project.",
  "keyboard.commandsNotSuggested": "Opdrachten die niet voorgesteld worden",
  "keyboard.suggestAgain": "{command} weer voorstellen",
  "keyboard.suggestAgain2": "Weer voorstellen",
  "keyboard.eitherOptionKeySendsMeta":
    "Beide Option-toetsen sturen Meta, dus ⌥B gaat in de shell een woord terug.",
  "keyboard.leftOptionSendsMetaRight":
    "De linker Option stuurt Meta; de rechter Option typt het teken dat je toetsenbordindeling daar zet.",
  "keyboard.rightOptionSendsMetaLeft":
    "De rechter Option stuurt Meta; de linker Option typt het teken dat je toetsenbordindeling daar zet.",
  "keyboard.optionTypesTheCharacterYour":
    "Option typt het teken dat je toetsenbordindeling daar zet; geen toets stuurt Meta.",
  "keyboard.pressTheChordForThe": "Druk de toetscombinatie voor de globale sneltoets. Escape annuleert.",
  "keyboard.pressTheChordForThe2": "Druk de toetscombinatie voor de snelle terminal. Escape annuleert.",
  "keyboard.isAlsoHereAChord":
    "{chord} is hier ook {shadowed}. Een toetscombinatie die het besturingssysteem vasthoudt komt bij Tervin binnen als de sneltoets waar je haar ook drukt, dus die koppeling beantwoordt haar niet meer.",
  "keyboard.theHostCouldNotBe": "Het kon niet aan de host gevraagd worden: {unreadable}",
  "keyboard.readingTheSetting": "De instelling wordt gelezen…",
  "keyboard.notSet": "Niet ingesteld",
  "keyboard.isStoredAndThisBuild":
    "{accelerator} is opgeslagen en deze build kan het niet lezen. Wis het, of neem een andere toetscombinatie op.",
  "keyboard.registeredWithTheSystem": "geregistreerd bij het systeem",
  "keyboard.notRegistered": "niet geregistreerd",
  "keyboard.cancel": "Annuleren",
  "keyboard.record": "Opnemen",
  "keyboard.clear": "Wissen",
  "keyboard.registeredMeansTheSystemTook":
    "Geregistreerd betekent dat het systeem de registratie aannam; het bewijst niet dat de toetscombinatie aankomt. Druk haar één keer vanuit een ander programma om het te weten.",
  "keyboard.collidesWithALoneChord":
    "{keys} botst met {rivals}: een losse toetscombinatie antwoordt voordat een reeks die ermee begint kan beginnen, dus een van de twee zou nooit afgaan. Er is niets opgeslagen. Neem andere toetsen op, of koppel de andere actie eerst aan iets anders.",
  "keyboard.isAlreadyTwoBindingsOn":
    "{keys} is al {rivals}. Twee koppelingen op dezelfde toetsen in één bereik worden beslist door de volgorde in de lijst, en die kun je niet zien, dus er is niets opgeslagen. Neem andere toetsen op, of koppel die actie eerst aan iets anders.",
  "keyboard.fallsThroughToTheProgram": "Valt door naar het programma als er niets voor te doen is.",
  "keyboard.isNotAnActionThis":
    "{action} is geen actie die deze build uitvoert, dus deze toetsen doen niets. De rij verwijderen verandert alleen wat er opgeslagen is.",
  "keyboard.remove": "Verwijderen",
  "keyboard.takesAnArgument": "Neemt een argument",
  "keyboard.stockActions": "Standaardacties",
  "keyboard.scope": "Bereik",
  "keyboard.twoChordSequence": "Reeks van twee toetscombinaties",
  "keyboard.fallThroughWhenThereIs": "Doorvallen als er niets te doen is",
  "keyboard.recordSequence": "Reeks opnemen",
  "keyboard.recordChord": "Toetscombinatie opnemen",
  "keyboard.addBinding": "Koppeling toevoegen",
  "keyboard.pendingPressTheSecondChord":
    "{firstChord} wacht. Druk de tweede toetscombinatie: het mag een losse toets zijn, die alleen gelezen wordt zolang de eerste is ingedrukt. Escape annuleert.",
  "keyboard.optionAsMeta": "Option als Meta",
  "keyboard.both": "Beide",
  "keyboard.left": "Links",
  "keyboard.right": "Rechts",
  "keyboard.neither": "Geen van beide",
  "keyboard.completions": "Aanvullingen",
  "keyboard.showCompletions": "Aanvullingen tonen",
  "keyboard.eOnly": "Alleen ⌘E",
  "keyboard.onTab": "Bij Tab",
  "keyboard.whileTyping": "Tijdens het typen",
  "keyboard.inlineSuggestions": "Suggesties in de regel",
  "keyboard.suggestFromThisProjectsHistory": "Suggesties uit de geschiedenis van dit project",
  "keyboard.drawsTheRestOfA":
    "Tekent de rest van een opdracht die in dit project liep, gedimd achter de cursor bij een prompt die de shell markeerde. Er wordt niets getypt tot je de toets drukt die haar overneemt, en niets uit een ander project wordt aangeboden.",
  "keyboard.acceptASuggestionWith": "Een suggestie overnemen met",
  "keyboard.end": "End",
  "keyboard.theKeyTypesTheSuggestion":
    "De toets typt de suggestie alleen zolang er een getekend is; anders bereikt hij de shell zoals altijd. De toetscombinaties die één woord overnemen en een suggestie stoppen staan hieronder bij In een terminalpaneel.",
  "keyboard.askYourShellWhenHistory": "Je shell vragen als de geschiedenis niets heeft",
  "keyboard.atAPauseTervinAsks":
    "Bij een pauze vraagt Tervin een shell die het in deze map start wat het woord aanvult, zonder netwerk. Je aanvulscripts lopen zonder toetsaanslag, en kunnen daar programma's uitvoeren. Nooit voor een andere machine.",
  "keyboard.needsTheSuggestionsAboveTo": "De suggesties hierboven moeten daarvoor aan staan.",
  "keyboard.notBound": "Niet gekoppeld",
  "keyboard.noDefault": "Geen standaard",
  "keyboard.default": "Standaard {keys}",
  "keyboard.pressTheChordForEscape": "Druk de toetscombinatie voor {label}. Escape annuleert.",
  "keyboard.isTwoActionsOnOne":
    "{keys} is {rivals}. Twee acties op één toetscombinatie in hetzelfde bereik worden beslist door de volgorde in de lijst, en die kun je niet zien, dus dit wordt niet opgeslagen tot je antwoordt.",
  "keyboard.recordADifferentChord": "Een andere toetscombinatie opnemen",
  "keyboard.areNowUnbound": "{names} {n, plural, one {is} other {zijn}} nu nergens aan gekoppeld.",
  "keyboard.takeIt": "Overnemen",
  "keyboard.reset": "Terugzetten",
  "keyboard.onlyTheRowsYouChange":
    "Alleen de rijen die je verandert worden opgeslagen; de rest volgt de standaard van Tervin. Een toetscombinatie die Tervin niet beantwoordt bereikt het programma in het paneel ongewijzigd.",
  "keyboard.resetEverything": "Alles terugzetten",
  "keyboard.keepThem": "Behouden",
  "keyboard.resetAllKeybindings": "Alle toetskoppelingen terugzetten",

  // surfaces/settings/macos.tsx
  "macos.built": "Gebouwd",
  "macos.partly": "Deels",
  "macos.absent": "Ontbreekt",
  "macos.tervinCouldNotReadWhat":
    "Tervin kon niet lezen hoe het met de macOS-integratie staat, dus hier staat niets in de lijst. Dit zegt niets over welke delen werken. {unread}",
  "macos.readingWhatThisBuildDoes": "Er wordt gelezen wat deze build op macOS doet…",
  "macos.openAppearance": "Weergave openen",
  "macos.requireAFingerprint": "Een vingerafdruk vragen",
  "macos.thisMacReportsItCannot": "deze Mac meldt dat hij niet om een vingerafdruk kan vragen",
  "macos.notifyMe": "Mij een melding geven",
  "macos.thisIsOnAndThis":
    "Dit staat aan en deze Mac kan het niet vragen, dus elke goedkeuring met risico High of Critical wordt geweigerd, niet bevestigd. Er is niets uitgevoerd en geen verzoek verloren gegaan. Zet dit uit om ze weer in het goedkeuringsvenster te beantwoorden.",

  // surfaces/settings/quickterminal.tsx
  "quickterminal.quickTerminalWindowOfThe":
    "Venster van de snelle terminal · {round}% van de {across} van het scherm",
  "quickterminal.inForceAtTheNext":
    "Geldt vanaf de volgende druk op zijn toets. Het bedekt de menubalk en het Dock niet.",
  "quickterminal.edgeOfTheScreenThe": "Rand van het scherm waar de snelle terminal opent",
  "quickterminal.top": "Boven",
  "quickterminal.bottom": "Onder",
  "quickterminal.left": "Links",
  "quickterminal.right": "Rechts",
  "quickterminal.screenTheQuickTerminalOpens": "Scherm waarop de snelle terminal opent",
  "quickterminal.screenWithThePointer": "Scherm met de aanwijzer",
  "quickterminal.mainScreen": "Hoofdscherm",
  "quickterminal.quickTerminalSize": "Grootte van de snelle terminal",
  "quickterminal.hideWhenYouGoTo": "Verbergen als je naar een ander venster gaat",
  "quickterminal.itStaysWhileAQuestion": "Hij blijft staan zolang er een eigen vraag open is.",
  "quickterminal.keepAboveOtherWindows": "Boven andere vensters houden",

  // surfaces/settings/reviewers.tsx
  "reviewers.readFromTervinNeverWrites":
    "Gelezen uit {file}. Tervin schrijft dit bestand nooit; bewerk het zelf.",
  "reviewers.itNamesNoReviewer": "Er staat geen reviewer in.",
  "reviewers.anMcpToolCalledBy": "een MCP-tool, aangeroepen door een Thread van Claude Code",

  // surfaces/settings/reviewvoice.tsx
  "reviewvoice.savingThePath": "Het pad wordt bewaard",
  "reviewvoice.savedNothingWasRun": "Bewaard. Er is niets uitgevoerd.",
  "reviewvoice.bundle": "Bundle",
  "reviewvoice.thePathToReviewVoice":
    "Het pad naar review-voice.mjs. Leeg gelaten draait Tervin de review-voice-plugin die een host als ingeschakeld noemt.",
  "reviewvoice.pathToReviewVoiceMjs": "Pad naar review-voice.mjs",
  "reviewvoice.save": "Bewaren",
  "reviewvoice.readingTheStore": "De opslag wordt gelezen",
  "reviewvoice.readReviewVoicesStore": "De opslag van review-voice lezen",
  "reviewvoice.proposingRules": "Regels worden voorgesteld",
  "reviewvoice.proposeRules": "Regels voorstellen",
  "reviewvoice.storedAsPendingV": "{scope}: bewaard als wachtende v{version}",
  "reviewvoice.notStored": "{scope}: {ruleId} niet bewaard:",
  "reviewvoice.reviewVoiceGaveNoReason": "review-voice gaf geen reden",
  "reviewvoice.reviewVoiceAt": "review-voice {version} op {path}",
  "reviewvoice.store": ", opslag {store}",
  "reviewvoice.reviewVoiceHasStoredNo": "review-voice heeft geen beleid bewaard.",
  "reviewvoice.approvedEarlierNotActive": "eerder goedgekeurd, niet actief",
  "reviewvoice.anotherRowReadsTheSame":
    "Een andere rij luidt hetzelfde, dus keur het goed met /review-voice:policy, op het id {policyId}.",
  "reviewvoice.approveV": "{p} v{version} goedkeuren",
  "reviewvoice.approving": "Goedkeuren…",
  "reviewvoice.approve": "Goedkeuren",
  "reviewvoice.reviewVoiceRecordedNoRules": "review-voice legde voor deze versie geen regels vast.",
  "reviewvoice.fromYouAgainstConfidenceEvents":
    "{ownerSignals} van jou, {contradictingSignals} ertegen, zekerheid {confidence}, gebeurtenissen {eventIds}",
  "reviewvoice.whatReviewVoiceAppliesA":
    "Wat review-voice toepast. Een onderdrukking houdt elke bevinding met haar regel-id onder haar glob achter, hoe ernstig ook:",

  // surfaces/settings/roles.tsx
  "roles.planner": "Planner",
  "roles.coder": "Coder",
  "roles.tester": "Tester",
  "roles.reviewer": "Reviewer",
  "roles.custom": "Eigen",
  "roles.singleAgent": "Eén agent",
  "roles.supervised": "Onder toezicht",
  "roles.skills": "Skills",
  "roles.notFound": "niet gevonden",
  "roles.remove": "{name} verwijderen",
  "roles.remove2": "Verwijderen",
  "roles.addASkill": "Een skill toevoegen",
  "roles.tervinCouldNotReadThis":
    "Tervin kon de Roles van dit project niet lezen, dus er staan er geen in de lijst. Dit zegt niets over welke Roles er zijn: de database van het board heeft ze. {unread}",
  "roles.noRolesAreDefinedIn": "In dit project zijn geen Roles gedefinieerd",
  "roles.newRole": "Nieuwe Role",
  "roles.aLaunchRecordsTheRole":
    "Een start legt de Role die je kiest vast op de Task, en elke Role is van dit project alleen.",
  "roles.noTile": "geen tegel",
  "roles.edit": "Bewerken",
  "roles.delete": "Verwijderen",
  "roles.delete2": "{name} verwijderen",
  "roles.cancel": "Annuleren",
  "roles.readingThisProjectsRoles": "De Roles van dit project worden gelezen…",
  "roles.keptInTheBoardsDatabase":
    "Per project bewaard in de database van het board. Een Role die geschreven is voordat Tervin ze per project hield, wordt overal aangeboden tot hij vanuit één project bewaard wordt.",
  "roles.thisRole": "deze Role",
  "roles.editing": "{form} bewerken",
  "roles.name": "Naam",
  "roles.tile": "Tegel",
  "roles.noTile2": "Geen tegel",
  "roles.thisRoleWasWrittenBefore":
    "Deze Role is geschreven voordat Tervin een vorm bewaarde, en houdt er geen tenzij je er een kiest. Eigen is de vorm voor een Role die de andere vier niet beschrijven.",
  "roles.theShapeIsTheDesigns":
    "De vorm komt uit het ontwerp. De accentkleur hieronder is de kleur waarin ze getekend wordt.",
  "roles.whatABlockHeaderAnd": "Wat de kop van een Block en de kaart van een Thread tekenen.",
  "roles.accentAHexColour": "Accent · een hexkleur, {eXAMPLEHEX}",
  "roles.theColourTheTileIs":
    "De kleur waarin de tegel getekend wordt, en een kleurstaal waar geen tegel is. Hex, omdat de tekening de waarde direct zet en een waarde die ze niet kan lezen er niet zou zijn. De host weigert die in plaats van er een te bewaren.",
  "roles.defaultMode": "Standaardmodus",
  "roles.whatThisRoleSuggestsA":
    "Wat deze Role voorstelt. Een start gebruikt de modus van de Task zelf, en meerdere agents onder toezicht hebben een plan-gate ervoor.",
  "roles.permissionLevel": "Toestemmingsniveau",
  "roles.fixedForAThreadWhen": "{rOLELEVELS} Ligt voor een Thread vast bij de start.",
  "roles.tools": "Tools",
  "roles.instructions": "Instructies",
  "roles.handoffRulesOnePerLine": "Overdrachtsregels · één per regel",
  "roles.rulesNotUnderstood": "{n, plural, one {# regel} other {# regels}} niet begrepen: {list}",
  "roles.keptAndNotEnforcedThe":
    "Bewaard en niet afgedwongen: het startvoorbeeld leest ze om te zeggen onder welk patroon een start loopt, en niets in deze build stelt een overdracht voor of start er een.",
  "roles.subagentPolicy": "Beleid voor subagents",
  "roles.none": "geen",
  "roles.saveRole": "Role bewaren",

  // surfaces/settings/routines.tsx
  "routines.noRoutinesInThisProject": "Geen routines in dit project",
  "routines.addRoutine": "Routine toevoegen",
  "routines.fillInTheFormBelow":
    "Vul het formulier hieronder in; Routine toevoegen bewaart haar uitgeschakeld.",
  "routines.schedule": "schema",
  "routines.saveChange": "Wijziging bewaren",

  // surfaces/settings/rules.tsx
  "rules.answeredIn": "beantwoord in {answeredIn}",
  "rules.askEachTime": "Elke keer vragen",
  "rules.denyAndSaySo": "Weigeren, en het zeggen",
  "rules.noHostIsAllowedWithout": "Geen host is toegestaan zonder te vragen. Vink bij een verzoek",
  "rules.alwaysAllow": "Altijd toestaan",
  "rules.onARequestAddsOne": "aan om er hier een toe te voegen.",
  "rules.writesWithoutAsking": "schrijft zonder te vragen",
  "rules.forget": "Vergeten",
  "rules.noOtherHostMayAsk": "Geen andere host mag vragen. Een geweigerd verzoek biedt",
  "rules.letThatHostAsk": "Die host laten vragen",
  "rules.whichAddsOneHere": ", wat er hier een toevoegt.",
  "rules.tervinCouldNotReadIts":
    "Tervin kon de regels van zijn beleid niet lezen, dus er staan er geen in de lijst. Dit zegt niets over welke regels van kracht zijn: de engine heeft een eigen kopie. {rules}",
  "rules.tervinCouldNotSaveThese":
    "Tervin kon deze niet in het auditlog bewaren, en deze lijst verdwijnt als Tervin stopt. Een goedkeuring die een persoon gaf bleef gelden; een toestemming waarnaar Tervin uit zichzelf gehandeld zou hebben is in plaats daarvan geweigerd. {set}",
  "rules.tervinCouldNotReadThe":
    "Tervin kon het auditlog niet lezen, dus dit toont er niets van. De regelengine schrijft de items en een mislukte leesactie laat ze niet verloren gaan. {audit}",
  "rules.readingTheAuditLog": "Het auditlog wordt gelezen…",
  "rules.noAuditEntryOneIs":
    "Geen item in het auditlog. Er wordt er een geschreven als een Thread vraagt om iets uit te voeren en als een regel daarover beslist, en verwijderd zodra het ouder is dan je instelling voor de geschiedenis.",

  // surfaces/settings/sidecars.tsx
  "sidecars.stop2": "{name} stoppen",
  "sidecars.start2": "{name} starten",
  "sidecars.logOf": "Log van {name}",

  // surfaces/settings/skills.tsx
  "skills.noSkillFoundTervinLooked":
    "Geen skill gevonden. Tervin keek in de mappen hieronder, dat zijn de mappen die elke host volgens zijn documentatie leest.",

  // surfaces/settings/stack.tsx
  "stack.partial": "Gedeeltelijk",

  // surfaces/settings/terminal.tsx
  "terminal.theHookIsBeingWritten": "de hook wordt geschreven",
  "terminal.notInstalled": "niet geïnstalleerd",
  "terminal.tervinWritesThisFileNothing":
    "Tervin schrijft dit bestand. Niets van jou wordt bewerkt: {proposedLine}",
  "terminal.removing": "Verwijderen…",
  "terminal.remove": "Verwijderen",
  "terminal.installing": "Installeren…",
  "terminal.install": "Installeren",
  "terminal.aDaemonHoldsThesePanes": "een daemon houdt deze panelen vast",
  "terminal.theDaemonIsUnreachable": "de daemon is niet bereikbaar",
  "terminal.thisWindowHoldsThePanes": "dit venster houdt de panelen vast",
  "terminal.daemon": "Daemon",
  "terminal.thisWindow": "Dit venster",
  "terminal.unreachable": "{socket}, niet bereikbaar: {lost}",
  "terminal.aliasesFunctions": "{object} aliassen · {env} functies",
  "terminal.theLoginShellIsAnswering": "de loginshell is aan het antwoorden",
  "terminal.readingYourShell": "Je shell wordt gelezen…",
  "terminal.reloadFromShell": "Opnieuw uit de shell laden",
  "terminal.tervinCouldNotReadYour":
    "Tervin kon je aliassen niet lezen, dus accounts van agents die met een alias zijn gedefinieerd zijn niet aangeboden. Dat is niet hetzelfde als er geen hebben.",
  "terminal.yourShellReportedNoAliases": "Je shell meldde geen aliassen.",
  "terminal.whenItIsOnOnly":
    "Als het aan staat: alleen het eerste woord van de regel, alleen met --help en geen ander argument, alleen als je shell niets te bieden had, nooit voor een pad als ./configure. Het krijgt één seconde en 128 KB elk van stdout en stderr, en stopt dan. Een antwoord van een programma zegt dat, en noemt het. Het menu van ⌘E leest hetzelfde antwoord voor wat elke optie op de regel doet.",
  "terminal.alreadyUsesTheIdWhich":
    "“{name}” gebruikt het id `{id}` al, en daarmee verwijzen een paneel en een bewaarde sessie naar een profiel. Geef deze een andere naam.",
  "terminal.readingTerminalsToml": "terminals.toml wordt gelezen…",
  "terminal.noDefaultNewPanesOpen": "Geen standaard: nieuwe panelen openen je loginshell.",
  "terminal.useForNewPanes": "{name} gebruiken voor nieuwe panelen",
  "terminal.open": "Openen",
  "terminal.edit": "Bewerken",
  "terminal.delete": "Verwijderen",
  "terminal.theme": "thema {themeId}",
  "terminal.palette": "Het palet",
  "terminal.isNotInstalledHereSo":
    "is hier niet geïnstalleerd, dus panelen van dit profiel gebruiken het palet van de werkplek.",
  "terminal.newProfile": "Nieuw profiel",
  "terminal.keptIn": "Bewaard in",
  "terminal.editsToThatFileAre":
    ". Bewerkingen van dat bestand worden opgepikt terwijl Tervin draait; een die niet te lezen is wordt gemeld en de al geladen profielen blijven in gebruik.",
  "terminal.editing": "{draft} bewerken",
  "terminal.newTerminalProfile": "Nieuw terminalprofiel",
  "terminal.name": "Naam",
  "terminal.program": "Programma",
  "terminal.argumentsOnePerLineSo": "Argumenten · één per regel, dus aanhalingstekens spelen geen rol",
  "terminal.directoryWhereThePaneStarts":
    "Map · waar het paneel begint, tenzij het ergens vandaan geopend is",
  "terminal.environmentNameValuePerLine":
    "Omgeving · NAME=waarde per regel, toegevoegd aan wat Tervin erfde. Niets hier verwijdert een variabele, en een lege waarde zet een lege.",
  "terminal.terminalPalette": "Terminalpalet",
  "terminal.palette2": "Palet",
  "terminal.drawnFor": "getekend voor {drawnFor}",
  "terminal.font": "Lettertype",
  "terminal.size": "Grootte",
  "terminal.notSaved": "Niet bewaard.",
  "terminal.saveProfile": "Profiel bewaren",
  "terminal.cancel": "Annuleren",
  "terminal.theWalkIsRunning": "de doorloop is bezig",

  // surfaces/settings/terminalimage.tsx
  "terminalimage.chooseAPicture": "Een afbeelding kiezen",
  "terminalimage.removeTheCopy": "De kopie verwijderen",

  // surfaces/settings/terminallook.tsx
  "terminallook.extraLight200": "Extra licht · 200",
  "terminallook.extraBold800": "Extra vet · 800",
  "terminallook.boldText": "vette tekst",
  "terminallook.letterSpacingScreenPx": "Letterafstand · {letterSpacing} schermpixels",
  "terminallook.smallestContrast": "Kleinste contrast · {minimumContrast}",
  "terminallook.spaceBesideTextPx": "Ruimte naast de tekst · {terminalPaddingX} px",
  "terminallook.spaceAboveAndBelowText": "Ruimte boven en onder de tekst · {terminalPaddingY} px",
  "terminallook.off": "Uit",
  "terminallook.middleClick": "Middelklik",
  "terminallook.rightClick": "Rechtsklik",

  // surfaces/settings/useProviders.ts

  // surfaces/settings/useSettings.ts
  "settings.terminalProfiles": "Terminalprofielen",
  "settings.triggers": "Triggers",
  "settings.agents": "Agents",
  "settings.bridge": "Bridge",
  "settings.roles": "Roles",
  "settings.boardRules": "Boardregels",
  "settings.routines": "Routines",
  "settings.checks": "Controles",
  "settings.reviewers": "Reviewers",
  "settings.reviewVoice": "Review Voice",
  "settings.keyboard": "Toetsenbord",
  "settings.shellIntegration": "Shell-integratie",
  "settings.hosts": "Hosts",
  "settings.sidecars": "Sidecars",
  "settings.extensions": "Extensies",
  "settings.ledger": "Ledger",
  "settings.about": "Over",
  "settings.anyUse": "{text} (elk gebruik)",
  "settings.overTheControlSocket": "{text} (over de besturingssocket)",
  "settings.theSystemSettingHasNot": "De systeeminstelling is nog niet gelezen.",
  "settings.theSystemIsCurrently": "Het systeem staat nu op {system}.",
  "settings.drawingWith": "Er wordt getekend met {renderer}.",
  "settings.panesAreDrawingWithA":
    "Panelen worden getekend met {inUse}. Een paneel valt vanzelf terug op de DOM-renderer als het zijn WebGL-context verliest.",
  "settings.aPreviousRunStoppedResponding":
    "Een vorige keer reageerde Tervin niet meer tijdens het gebruik van {renderer}, dus stapte het terug naar {renderer2} en is daar sindsdien gebleven.",
  "settings.aPreviousRunStoppedResponding2":
    "Een vorige keer reageerde Tervin niet meer, dus stapte het terug naar {renderer} en is daar sindsdien gebleven. Van welke renderer het terugstapte is niet vastgelegd.",
  "settings.asTheRulesSay": "Zoals de regels zeggen",
  "settings.yourRulesDecideAsThey": "Je regels beslissen, zoals voor een Thread zonder Role.",
  "settings.ask": "Vragen",
  "settings.youAreAskedEachTime":
    "Je wordt elke keer iets gevraagd over alles wat geen leesactie is. Wat je regels weigeren blijft geweigerd.",
  "settings.planOnly": "Alleen plannen",
  "settings.everyChangeIsDeniedSo":
    "Elke wijziging wordt geweigerd, dus de agent kan lezen en voorstellen. Je wordt gevraagd voordat hij iets ophaalt.",
  "settings.checkedWhereTheAgentAsks":
    "Gecontroleerd waar de agent Tervin vraagt voordat hij handelt: een aanroep hierbuiten wordt geweigerd voordat Tervin Rules gelezen worden. Wat een agent doet zonder te vragen wordt niet gecontroleerd, en dat verschilt per agent: het startvoorbeeld zegt hoe zijn agent ze aanhoudt. Staat een soort uit, dan wordt een aanroep die Tervin niet in een van deze kan indelen ook geweigerd, waaronder TodoWrite en ExitPlanMode van Claude Code.",
  "settings.backlog": "Backlog",
  "settings.ready": "Klaar om te starten",
  "settings.readyForAgent": "Klaar voor agent",
  "settings.inProgress": "Bezig",
  "settings.inReview": "In review",
  "settings.blocked": "Geblokkeerd",
  "settings.done": "Klaar",
  "settings.cancelled": "Geannuleerd",
  "settings.whenATaskMovesInto": "Als een Task naar {rule} gaat, verplaats hem naar {rule2}.",
  "settings.mon": "ma",
  "settings.tue": "di",
  "settings.wed": "wo",
  "settings.thu": "do",
  "settings.fri": "vr",
  "settings.sat": "za",
  "settings.sun": "zo",
  "settings.alwaysOnAcpAgentsAnd":
    "Altijd aan. ACP-agents en Codex lezen bestanden zonder Tervin te vragen, dus lezen uitzetten zou niet te handhaven zijn.",
  "settings.keptAsYouWroteIt":
    "Bewaard zoals je het schreef en door niets gelezen. De schakelaar voor subagents onder Tools beslist of de Thread van deze Role er een mag starten, waar de agent Tervin eerst vraagt.",
  "settings.aRoleNeedsAName": "Een Role heeft een naam nodig. Die biedt een startkeuze aan.",
  "settings.pickATileARole":
    "Kies een tegel. Een Role zonder tegel is hoe deze build er een vastlegt die geschreven is voordat er een vorm bewaard werd, en Eigen is de keuze voor een Role die de andere vier niet beschrijven.",
  "settings.isNotAnEnvironmentVariable": "`{text}` is geen omgevingsvariabele. Elke regel is NAME=waarde.",
  "settings.in": "in {cwd}",
  "settings.worktree": "Worktree",
  "settings.container": "Container",
  "settings.through": ", via {socket}",
  "settings.dockerFound": "docker gevonden: {value}{probe}.",
  "settings.nothingSavedForThisProject":
    "Voor dit project is niets bewaard: een start neemt het niveau van de Task zelf.",
  "settings.couldNotBeReadUntil":
    "{path} kon niet gelezen worden: {reason}. Tot het hersteld of verwijderd is, moet bij een start het niveau in het venster gekozen worden.",
  "settings.noId": "geen id",
  "settings.image": ", image {image} ({imageId})",
  "settings.worktreeTheOnlyTierA":
    "Worktree, het enige niveau dat een start kan gebruiken tot docker antwoordt. {saved}",
  "settings.noImageSetTervinShips": "Geen image ingesteld. Tervin levert er geen.",
  "settings.pinnedToWhenItWas":
    "{image}, vastgezet op {imageId} toen ze gekozen werd. Tervin haalt nooit een image op.",
  "settings.couldNotReadWhetherIt": "Kon niet lezen of ze een label heeft",
  "settings.labelled": "Heeft als label",
  "settings.notLabelled": "Heeft niet als label",
  "settings.withTheDigestOfThe":
    "{pinned} {word} de digest van de .tervin/Dockerfile waar je toestemming voor gaf.",
  "settings.willMountTheWorktreeRead":
    "Mount: de worktree, lezen en schrijven. Bewaarde mounts konden niet gelezen worden.",
  "settings.theWorktreeReadWrite": "de worktree, lezen en schrijven",
  "settings.willMount": "Mount: {worktree}.",
  "settings.nothingElseIsMountedThe": "Er wordt verder niets gemount, ook de git-map van de repository niet.",
  "settings.nothingElseIsMounted": "Er wordt verder niets gemount.",
  "settings.networkBridgeEgressOpen": "Netwerk: bridge, uitgaand verkeer open.",
  "settings.at": "{host} op {guest}",
  "settings.theContainerLaunchAtMounted": "De containerstart om {at} mountte: {mounts}.",
  "settings.everyCheckHeldAWrite":
    "elke controle hield stand (een schrijfactie binnen de mount, geen erbuiten, geen capabilities)",
  "settings.inObservedAt": "{tier}, {agent} in {imageId}, waargenomen om {at}: {saw}",

  // surfaces/specs/IssuesSheet.tsx
  "issuesSheet.filedIssues": "{n} issues aangemaakt",
  "issuesSheet.on": "{filed} op {repo}.",
  "issuesSheet.fileAsGithubIssues": "Als GitHub-issues aanmaken",
  "issuesSheet.readingGithubThroughGh": "GitHub wordt gelezen via gh.",
  "issuesSheet.nothingHereCanBeSent": "Niets hier kan verstuurd worden.",
  "issuesSheet.eachIssueBelowIsSent":
    "Elk issue hieronder wordt via jouw gh naar github.com/{repo} gestuurd, zoals het hier staat.",
  "issuesSheet.alreadyFiledOfIssuesRead":
    "{n} al aangemaakt, van {issuesRead} issues die op GitHub gelezen zijn.",
  "issuesSheet.notLabelsOnSoLeft": "Geen labels op {repo}, dus weggelaten: {labelsLeftOff}.",
  "issuesSheet.cancel": "Annuleren",
  "issuesSheet.sending": "Versturen…",
  "issuesSheet.issues": "{n} issues",
  "issuesSheet.createOn": "{drafts} aanmaken op {repo}",

  // surfaces/specs/SpecFiles.tsx
  "specFiles.specFiles": "specbestanden",
  "specFiles.files": "{n} bestanden",
  "specFiles.theSpecFilesCouldNot": "De specbestanden konden niet gelezen worden: {problem}",
  "specFiles.thisDirectoryHoldsMoreSpec":
    "Deze map bevat meer specbestanden dan Tervin toont, dus wat hierboven staat is een deel ervan.",
  "specFiles.noSpecsInThisProject": "Nog geen Specs in dit project.",
  "specFiles.aSpecIsACommitted":
    "een Spec is een gecommit bestand, dus het wordt geschreven waar de rest van de repository geschreven wordt en komt hier bij de volgende leesactie binnen",
  "specFiles.aSpecIsAMarkdown":
    "Een Spec is een markdownbestand met frontmatter boven vijf onderdelen: Requirements, Acceptance criteria, Open questions, Constraints en Decisions.",
  "specFiles.specsInThisProject": "Specs in dit project",
  "specFiles.ofCriteriaMet": "{criteriaMet} van {criteriaTotal} criteria gehaald",
  "specFiles.n1OpenQuestion": "1 open vraag",
  "specFiles.openQuestions": "{openQuestions} open vragen",
  "specFiles.noPlanYet": "nog geen plan",
  "specFiles.noTasksYet": "nog geen tasks",
  "specFiles.n1LineShownRaw": "1 regel onbewerkt getoond",
  "specFiles.linesShownRaw": "{unparsedLines} regels onbewerkt getoond",
  "specFiles.traceability": "Herleidbaarheid",
  "specFiles.questions": "vragen",
  "specFiles.addsEachAnswerUnderClarifications":
    "Voegt elk antwoord toe onder Clarifications in spec.md, en verandert er verder niets in.",
  "specFiles.save1AnswerToSpec": "1 antwoord in spec.md bewaren",
  "specFiles.saveAnswersToSpecMd": "{unsaved} antwoorden in spec.md bewaren",
  "specFiles.theFileAsItIs": "het bestand zoals het op schijf staat",
  "specFiles.checkTheFileAgain": "Het bestand opnieuw controleren",
  "specFiles.tasks": "{lines} tasks",
  "specFiles.onTheBoard": "{file}, {imported} op het Board.",
  "specFiles.lines": "{unreadable} regels",
  "specFiles.notImportedItStartsLike":
    "{file} niet geïmporteerd: begint als een task en kon niet gelezen worden.",
  "specFiles.filesATaskForEach":
    "Maakt een Task voor elke regel waar het Board er geen voor heeft. Een afgevinkte regel maakt niets, en er wordt niets gestart.",
  "specFiles.importTasksMd": "tasks.md importeren",
  "specFiles.writesXOnTheLines":
    "Schrijft [x] op de regels van tasks.md waarvan de Tasks op het Board klaar zijn, en verandert er verder niets in.",
  "specFiles.tickWhatIsDoneIn": "Afvinken wat klaar is in tasks.md",
  "specFiles.readsGithubThroughYourGh":
    "Leest GitHub via jouw gh en toont elk issue dat het zou aanmaken voordat er iets verstuurd wordt.",
  "specFiles.fileAsGithubIssues": "Als GitHub-issues aanmaken…",
  "specFiles.validation": "validatie",
  "specFiles.stopsApproval": "houdt goedkeuren tegen",
  "specFiles.worthKnowing": "goed om te weten",
  "specFiles.openQuestions2": "open vragen",
  "specFiles.shownRaw": "onbewerkt getoond",
  "specFiles.tervinCouldNotSayWhich":
    "Tervin kon niet zeggen bij welk deel van de Spec deze regels horen, dus het toont ze zoals ze geschreven zijn in plaats van ze weg te laten.",
  "specFiles.theFileAsItStands": "het bestand zoals het hier staat",
  "specFiles.nothingHasBeenChangedSo": "Er is niets veranderd, dus het bestand bevat al wat hierboven staat.",
  "specFiles.writes": "Schrijft {path}",
  "specFiles.saveToTheFile": "Naar het bestand bewaren",
  "specFiles.saving": "Bewaren…",
  "specFiles.approvesTheTextAboveBy":
    "Keurt de tekst hierboven goed, op de digest ervan, en zet elke Task die er al onder staat een stap verder",
  "specFiles.approving": "Goedkeuren…",
  "specFiles.approveThisSpec": "Deze Spec goedkeuren",
  "specFiles.readsTheFileAgainAnd":
    "Leest het bestand opnieuw en meldt wat de validatie nu vindt. Tervin houdt het niet in de gaten, dus een bewerking buiten dit venster valt pas op als je hierop drukt.",
  "specFiles.tasks2": "tasks {n}",
  "specFiles.thisSpecWasApprovedAnd":
    "Deze Spec is goedgekeurd, en het bestand is sindsdien veranderd. Wat hierboven staat is niet de tekst die iemand goedkeurde.",
  "specFiles.proposedTasks": "voorgestelde tasks",
  "specFiles.noCriteriaYet": "{name} · nog geen criteria",
  "specFiles.roleIsSetOnThe": "role wordt op de kaart gezet · nog geen criteria",
  "specFiles.roleFor": "Role voor \"{title}\"",
  "specFiles.noRole": "Geen Role",
  "specFiles.roles": "Roles",
  "specFiles.thisPlanHasAlreadyBeen":
    "Dit plan is al verwerkt. De Tasks ervan staan op het Board, en opnieuw goedkeuren zou niets toevoegen.",
  "specFiles.filesEveryStepOfThe": "Zet elke stap van het plan hieronder als Task onder deze Spec",
  "specFiles.planFiled": "Plan verwerkt",
  "specFiles.filing": "Verwerken",
  "specFiles.approveTaskList": "Takenlijst goedkeuren",
  "specFiles.theCardsThemselvesAreOn": "De kaarten zelf staan op het Board.",
  "specFiles.noTasksAreFiledUnder":
    "Er staan geen Tasks onder deze Spec. Het plan hieronder goedkeuren zet ze er: klaar voor een agent onder een goedgekeurde Spec, in Backlog onder een die niemand heeft goedgekeurd.",
  "specFiles.noTasksAreFiledUnder2":
    "Er staan geen Tasks onder deze Spec. Een voorgesteld plan goedkeuren zet ze er, en geen Thread op het scherm heeft er een voorgesteld.",
  "specFiles.decidedOn": "besloten bij {slug}",
  "specFiles.answeredHereAtStillOpen":
    "Hier beantwoord om {at}: {answer}. Nog open; Bewaren schrijft het in Clarifications van spec.md.",
  "specFiles.resolved": "Opgelost: {resolution}",
  "specFiles.thisQuestionIsInThe":
    "Deze vraag staat meer dan één keer in het bestand. Herschrijf er een in het bestand, en beantwoord haar dan.",
  "specFiles.resolutionFor": "Oplossing voor: {text}",
  "specFiles.howThisWasSettled": "Hoe dit is opgelost",
  "specFiles.aResolutionCannotBeBlank":
    "Een oplossing kan niet leeg zijn. Laat de vraag open in plaats van haar met niets te beantwoorden.",
  "specFiles.somethingElseOnThisSpec": "Er loopt nog iets anders bij deze Spec.",
  "specFiles.recordsTheAnswerInThe":
    "Legt het antwoord vast in het board. Het bestand wordt alleen door Bewaren geschreven.",
  "specFiles.resolve": "Oplossen",

  // surfaces/specs/SpecsSurface.tsx
  "specs.theRolesToolsRefusedIt": "de tools van de role {role} weigerden het",
  "specs.tervinRulesStoppedIt": "Tervin Rules hielden het tegen",
  "specs.aStandingTervinRuleStopped":
    "een vaste regel van Tervin hield het tegen, zonder dat iemand gevraagd is",
  "specs.theRuntimeStoppedItTervin": "de runtime hield het tegen; Tervin nam het alleen waar",
  "specs.whoStoppedItWasNot": "wie het tegenhield is niet vastgelegd",
  "specs.planFile": "Planbestand: {path}",
  "specs.specs": "specs",
  "specs.noThreadSelected": "Geen Thread gekozen.",
  "specs.theSurfaceSwitcherAbove": "De zijbalk hiernaast",
  "specs.opensAgentsWhereAThread": "opent Agents, waar een Thread start en zijn plan hier verschijnt.",
  "specs.thisThreadHasNotProposed": "Deze Thread heeft geen plan voorgesteld.",
  "specs.thisRuntimeSupportsPlanMode":
    "Deze runtime ondersteunt de planmodus, maar alleen een Thread die daarin",
  "specs.started": "gestart",
  "specs.inItProposesAPlan": "is stelt een plan voor.",
  "specs.newThreadOnTheAgents": "Nieuwe Thread op Agents",
  "specs.startsOneSet": "start er een; zet",
  "specs.startMode": "Startmodus: {label}",
  "specs.inTheComposerBeforeSending": "in het berichtveld voordat je hem verstuurt.",
  "specs.startsAThreadThatCan": "start een Thread die er direct een kan voorstellen; zet",
  "specs.thisRuntimeDoesNotReport": "Deze runtime meldt geen plannen",
  "specs.refused": "geweigerd",
  "specs.aRefusalTravelsInThe":
    "Een weigering gaat mee in de briefing als dit werk naar een andere runtime gaat.",
  "specs.theAgentWasToldAnd":
    "De agent is het verteld, en een weigering gaat mee in de briefing als dit werk naar een andere runtime gaat.",

  // surfaces/specs/useSpecs.ts
  "specs.specsAreTheFilesUnder":
    "Specs zijn de bestanden onder .tervin/specs in dit project, en die van spec-kit onder specs",
  "specs.tervinReadsThemAndWrites": "Tervin leest ze en schrijft er alleen een als je op Bewaren drukt",
  "specs.itsOwnCopyOfThe":
    "{branch} · een eigen kopie van de repo; je werk dat niet gecommit is zit er niet in",
  "specs.itEditsTheFilesThere": "{path}; hij bewerkt de bestanden daar direct",
  "specs.whereItsEditsLandWas": "waar de bewerkingen van deze Thread terechtkomen is niet vastgelegd",
  "specs.specs2": "Specs",
  "specs.noRequirementInThisFile":
    "Geen eis in dit bestand heeft een id. Schrijf `R1:` voor een eis en `(for: R1)` bij het criterium dat haar bewijst.",
  "specs.noCriterion": "geen criterium",
  "specs.task": "Task {taskKeys}",
  "specs.noTask": "geen Task",
  "specs.notWritten": "niet geschreven",
  "specs.open": "Open",
  "specs.saved": "{path} is bewaard",
  "specs.noSpecIsSelected": "Er is geen Spec gekozen.",
  "specs.theBoxHoldsAnEdit":
    "Het vak bevat een bewerking die niemand bewaard heeft. Goedkeuren noemt de tekst op schijf, dus bewaar haar eerst of zet het vak terug.",
  "specs.thisSpecsFileCouldNot":
    "Het bestand van deze Spec kon niet gelezen worden, dus er is geen tekst om goed te keuren.",
  "specs.approvedOneTaskUnderThis": "Goedgekeurd. Eén Task onder deze Spec is nu klaar voor een agent.",
  "specs.approvedTasksUnderThisSpec":
    "Goedgekeurd. {promoted} Tasks onder deze Spec zijn nu klaar voor een agent.",
  "specs.readyForAnAgent": "klaar voor een agent",
  "specs.inBacklogUntilThisSpec": "in Backlog tot deze Spec is goedgekeurd",
  "specs.thisPlanWasAlreadyFiled":
    "Dit plan was al verwerkt. De Tasks ervan staan op het Board. De Roles die op deze rijen gekozen zijn, zijn niet toegepast; verander Roles op het Board.",
  "specs.thisPlanWasAlreadyFiled2": "Dit plan was al verwerkt. De Tasks ervan staan op het Board.",
  "specs.oneTaskFiledUnderThis": "Eén Task onder deze Spec gezet, {where}.",
  "specs.tasksFiledUnderThisSpec": "{n} Tasks onder deze Spec gezet, {where}.",
  "specs.filedTasks": "{created} Tasks aangemaakt.",
  "specs.alreadyOnTheBoard": "{already} al op het Board.",
  "specs.ofThemChangedInThe":
    "{changed} daarvan sindsdien in het bestand veranderd, en gelaten zoals ze geïmporteerd zijn.",
  "specs.alreadyTickedInTheFile": "{doneInFile} al afgevinkt in het bestand.",
  "specs.lines": "{notImported} regels",
  "specs.notImported": "{did} niet geïmporteerd.",
  "specs.lines2": "{ticked} regels",
  "specs.tickedInTasksMd": "{ticked} afgevinkt in tasks.md.",
  "specs.answers": "{saved} antwoorden",
  "specs.savedIntoSpecMd": "{saved} bewaard in spec.md.",
  "specs.answeredHereAndOpenUntil": "Hier beantwoord, en open tot Bewaren het in spec.md schrijft.",
  "specs.questionResolved": "Vraag opgelost.",
  "specs.noReasonWasGiven": "er is geen reden gegeven",
  "specs.theSpecCouldNotBe": "{did} De Spec kon niet opnieuw gelezen worden: {why}",
  "specs.nothingIsOpen": "{did} Er staat niets open.",
  "specs.stillOpen": "{did} Nog {open} open.",
  "specs.decidedHereAt": "Hier besloten om {at}: {answer}",
  "specs.recordedByOrbitAs": "door orbit vastgelegd als {foreignId}",
  "specs.on": "bij {taskKey}",
  "specs.unblocks": "deblokkeert {unblocks}",
  "specs.theFileNoLongerAsks": "het bestand vraagt het niet meer",

  // surfaces/terminal/Composer.tsx
  "composer.turnInFlight": "beurt bezig",

  // surfaces/terminal/DefaultAgentChip.tsx
  "defaultAgentChip.sensitiveProfile": "gevoelig profiel",
  "defaultAgentChip.ordinaryProfile": "gewoon profiel",
  "defaultAgentChip.defaultAgentAndModelFor": "Standaardagent en -model voor een nieuwe start",
  "defaultAgentChip.noModelIsDrawnBy":
    "{title}\nEr wordt geen model getekend, volgens de opgave van de adapter: {refused}",
  "defaultAgentChip.noAgentProfile": "Geen agentprofiel",
  "defaultAgentChip.duplicateId": "dubbel id",
  "defaultAgentChip.selected": "gekozen",
  "defaultAgentChip.manage": "Beheren",

  // surfaces/terminal/Dock.tsx
  "dock.noAgentsRunning": "Er lopen geen agents.",
  "dock.newThreadInTheCommand": "Nieuwe Thread in het opdrachtenpalet",
  "dock.startsOne": "start er een.",

  // surfaces/terminal/Readouts.tsx
  "readouts.theModelThisSessionReports": "Het model dat deze sessie zegt te gebruiken: {model}",
  "readouts.reportedByThisSession": "Gemeld door deze sessie:\n{breakdown}",
  "readouts.tokens": "{tokens} tokens",
  "readouts.backgroundTasks": "{n} achtergrondtaken",
  "readouts.notInstalled": "{name} niet geïnstalleerd",
  "readouts.versionUnknown": "{name}, versie onbekend",
  "readouts.tervinsInterfaceDoesNotRecognise":
    "De interface van Tervin herkent niet wat de host over `{name}` zei en kan dus geen versie melden. De host stuurde: {jSON}",
  "readouts.tervinCouldNotAskThis":
    "Tervin kon deze machine niet vragen welke versies geïnstalleerd zijn: {reason}",
  "readouts.tervinCouldNotAskThis2": "Tervin kon deze machine niet naar haar belasting vragen: {reason}",
  "readouts.atLeast": "minstens",
  "readouts.tervinOf": "{label} {machine}, Tervin {share}{mine} van {machine2}",
  "readouts.ofThisMachinesProcessorsAre": "{machine} van de processors van deze machine is in gebruik.",
  "readouts.ofThisMachinesMemoryIs":
    "{machine} van het geheugen van deze machine is in gebruik: actief, vastgezet en gecomprimeerd.",
  "readouts.ofThatIsTheTervin":
    "{mine} van die {machine} komt van de {counted} die Tervin startte: de panelen van dit venster en wat daarin loopt. Het eigen venster van Tervin hoort daar niet bij.",
  "readouts.ofThatIsTheResident":
    "{mine} van die {machine} is het residente geheugen van de {counted} die Tervin startte. Resident geheugen telt een pagina in elk proces dat haar gebruikt, dus wat die processen delen is meer dan één keer geteld.",
  "readouts.nothingTervinStartedIsRunning":
    "Niets wat Tervin startte loopt, dus niets van dit cijfer is van Tervin.",
  "readouts.theContextInspector": "De contextinspecteur",
  "readouts.hideInspector": "inspecteur verbergen",
  "readouts.showInspector": "inspecteur tonen",

  // surfaces/terminal/TerminalSurface.tsx
  "terminal.noPanesOpen": "Er zijn geen panelen open.",
  "terminal.newTabInTheCommand": "Nieuwe tab in het opdrachtenpalet",
  "terminal.opensOne": "opent er een.",

  // surfaces/terminal/ThreadsColumn.tsx
  "threadsColumn.clear": "Wissen",
  "threadsColumn.readingTheThreadsThisProject": "De Threads die dit project heeft gehad worden gelezen.",
  "threadsColumn.theThreadsThisProjectHas":
    "De Threads die dit project heeft gehad konden niet gelezen worden, dus deze lege lijst zegt niets over hun aantal.",
  "threadsColumn.noAgentThreadsYet": "Nog geen Threads van agents.",
  "threadsColumn.noThreadMatches": "Geen Thread past bij {noMatchQuery}.",
  "threadsColumn.providerGated": "gate van de aanbieder",

  // surfaces/terminal/panefacts.ts
  "panefacts.projectDirectory": "Projectmap",
  "panefacts.theModeThisSessionReports": "De modus die deze sessie meldt.",
  "panefacts.detachedHead": "Losse HEAD.",
  "panefacts.noBranch": "geen branch",
  "panefacts.onBranch": "Op branch {branch}.",
  "panefacts.aheadOfTheUpstream": "{ahead} voor op de upstream.",
  "panefacts.behindIt": "{behind} erachter.",
  "panefacts.aIsInProgress": "Er is een {operationInProgress} bezig.",
  "panefacts.noDirectory": "Geen map",
  "panefacts.theProjectRoot": "{where}\nDe hoofdmap van het project.",
  "panefacts.outsideTheProjectRoot": "{where}\nBuiten de hoofdmap van het project {root}.",
  "panefacts.insideTheProjectRoot": "{where}\nBinnen de hoofdmap van het project {root}.",

  // surfaces/terminal/useComposer.ts
  "composer.typesThisAtTheFocused":
    "Typt dit bij de prompt van het paneel in focus. Er wordt geen Return meegestuurd; de toetskoppelingen van je shell gelden.",

  // surfaces/terminal/useTerminalSurface.ts
  "terminal.hideThreads": "Threads verbergen",
  "terminal.showThreads": "Threads tonen",
  "terminal.hideTheDock": "Het dock verbergen",
  "terminal.showTheDock": "Het dock tonen",

  // surfaces/terminal/useThreads.ts
  "threads.tokensReportedPerTurnPlotted":
    "Tokens die per beurt gemeld zijn, uitgezet tegen de tijd waarop elke melding binnenkwam. Een runtime meldt één keer per beurt, dus dit zijn alle metingen die er zijn en geen steekproef.",
  "threads.tokensReportedPerTurnOne":
    "Tokens die per beurt gemeld zijn, één punt per meting. De tijden waarop ze binnenkwamen konden niet gelezen worden, dus de afstand volgt de metingen en niet de klok.",
  "threads.observed": "{label} · waargenomen",
  "threads.newThreadInTheCommand": "Nieuwe Thread in het opdrachtenpalet",
  "threads.startsOne": "start er een.",
  "threads.threadsInThisProject": "{n, plural, one {# Thread} other {# Threads}} in dit project",
  "threads.newThread": "Nieuwe Thread",
  "threads.clearsTheComposersSelectionSo":
    "Heft de keuze in het berichtveld op, zodat de volgende prompt een Thread start.",

  // surfaces/usage/UsageSurface.tsx
  "usage.usage": "Gebruik",
  "usage.noAgentInThisWindow": "Geen agent in dit venster heeft tokens of kosten gemeld",
  "usage.newThreadInTheCommand": "Nieuwe Thread in het opdrachtenpalet",
  "usage.startsAThread": "start een Thread.",
  "usage.aRuntimeReportsUsageWhen":
    "Een runtime meldt gebruik als een beurt eindigt, en sommige doen dat nooit.",
  "usage.theLedgerCouldNotBe": "Het Ledger kon niet gelezen worden",
  "usage.readTheLedgerAgain": "Het Ledger opnieuw lezen",
  "usage.noRunsAreRecordedIn": "In het Ledger van deze machine zijn geen runs vastgelegd",
  "usage.newPaneInTheCommand": "Nieuw paneel in het opdrachtenpalet",
  "usage.opensAShellItsFinished": "opent een shell; de opdrachten die daarin klaar zijn, zijn runs.",

  // terminal/BlockHeader.tsx
  "blockHeader.beganBeforeTheScrollback": "begon voor de scrollback",
  "blockHeader.beganBeforeTheScrollbackThe": "begon voor de scrollback; de laatste rij staat hier",
  "blockHeader.beganBeforeTheScrollbackThe2": "begon voor de scrollback; de laatste {rows} rijen staan hier",
  "blockHeader.rowFillDroppedAtThe": "rijvulling weggelaten bij de grens van het venster",
  "blockHeader.rowFillStopsAtOf": "rijvulling stopt bij {filled} van {rows} rijen",

  // terminal/blockcards.ts
  "blockcards.tervinReceivedThisLineAt":
    "Tervin ontving deze regel om {text}. Dat is wanneer hij dit venster bereikte, niet wanneer het programma hem schreef.",
  "palette.kind.Waiting": "Wachtend",
  "palette.kind.Surface": "Onderdeel",
  "palette.kind.Tab": "Tab",
  "palette.kind.Layout": "Indeling",
  "palette.kind.Arrangement": "Opstelling",
  "palette.kind.Show": "Tonen",
  "palette.kind.Help": "Help",
  "palette.kind.Task": "Task",
  "palette.kind.Workflow": "Workflow",
  "palette.kind.Notebook": "Notebook",
  "palette.kind.Text": "Tekst",
  "palette.kind.Workspace": "Werkruimte",
  "palette.kind.Agents": "Agents",
  "palette.kind.Terminal profiles": "Terminalprofielen",
  "palette.kind.Panes": "Panelen",
  "palette.kind.History": "Geschiedenis",
  "palette.kind.Alias": "Alias",
  "palette.kind.Branch": "Branch",
  "palette.kind.Commit": "Commit",
  "palette.kind.Connection": "Verbinding",
  "palette.kind.SSH host": "SSH-host",
  "palette.kind.Keyboard": "Toetsenbord",
  "palette.kind.Folder": "Map",
  "palette.kind.File": "Bestand",
  "providers.pill.Not tested": "Niet getest",
  "providers.pill.Connected": "Verbonden",
  "providers.pill.Signed in": "Ingelogd",
  "providers.pill.Not reached": "Niet bereikt",
  "providers.pill.No key": "Geen sleutel",
  "providers.pill.Partial": "Gedeeltelijk",
  "providers.pill.Nothing answering": "Niets antwoordt",
  "board.itsSpec": "zijn Spec",
  "branchPull.pushThere": "Push vanuit de kopie van de repo die erop staat.",
  "comments.failed": "{n, plural, one {één opmerking} other {# opmerkingen}}",
  "settings.language": "Taal",
  "settings.language.system": "Zoals deze Mac",
  "settings.language.system.now": "Zoals deze Mac, nu {name}",
  "settings.language.why":
    "Verandert meteen; wat al gezegd is houdt zijn taal. Wat een programma of een agent zegt blijft zoals zij het zeiden. Fouten en meldingen die uit Tervins eigen engine komen, de macOS-meldingen en de menubalk blijven Engels.",
  "settings.language.failed":
    "De taal kon niet geladen worden, dus de interface houdt de taal die ze had. {reason}",
  "originals.unread": "Machinevertaling, nog niet door een spreker gelezen.",
  "originals.show": "Engels tonen",
  "originals.hide": "Engels verbergen",
  "originals.label": "Het Engels van wat hier staat",
};

export const READ: LanguageFile["READ"] = {};
