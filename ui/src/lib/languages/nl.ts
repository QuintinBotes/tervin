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
  "app.rail.label": "Status van de werkruimte",
  "app.resize.label": "Kolombreedte aanpassen",
  "app.profile.default": "Nieuwe Threads gebruiken dit profiel",
  "app.tabClose.label": "Het sluiten van een tab bevestigen",
  "app.tabClose.running":
    "{n, plural, one {Eén opdracht is in deze tab gestart en nog niet klaar:} other {# opdrachten zijn in deze tab gestart en nog niet klaar:}}",
  "app.tabClose.conversation":
    "{n, plural, one {Een paneel hier toont een gesprek.} other {# panelen hier tonen een gesprek.}} Er een sluiten stopt geen agent en verwijdert geen Thread.",
  "app.tabClose.endsInTmux":
    "tmux beëindigt wat erin loopt. Om het te laten lopen koppel je de sessie los onder Verbindingen.",
  "tmux.new": "Nieuwe sessie",
  "tmux.new.name": "Naam van een nieuwe tmux-sessie",
  "tmux.new.placeholder": "Naam, of laat leeg",
  "tmux.new.why":
    "Start een tmux-sessie op deze Mac, in de map van het paneel dat je gebruikt, en open haar als tabs. Ze loopt door als Tervin sluit.",
  "tmux.host": "tmux-sessies op {host}",
  "tmux.host.button": "tmux",
  "tmux.host.button.why": "Toon de tmux-sessies op deze host, om er een als tabs te openen.",
  "tmux.host.why":
    "Voert tmux list-sessions uit op {host} via ssh, één keer per druk. Er wordt daar niets gestart. In een sessie die je opent bewaart die tmux wat je typt een tijd in zijn berichtenlog, ook een wachtwoord.",
  "tmux.host.ask": "{host} vragen",
  "tmux.host.asking": "Vragen…",
  "tmux.host.none": "tmux op {host} heeft geen sessies.",
  "tmux.host.windows": "vensters: {n}",
  "tmux.host.attached": "aangekoppeld",
  "tmux.host.ours": "Door Tervin bewaard: open hem vanaf de kaart van de Task of de rij van de shell",
  "tmux.host.live": "{session} op {host}, als tabs openen",
  "tmux.host.lost": "Koppel opnieuw aan vanuit Verbindingen, met de tmux-knop naast de host.",
  "tmux.notTyped":
    "Tervin kan niet bevestigen dat wat je bij een verborgen prompt in {session} typte is aangekomen: {reason}. Het is niet opnieuw verstuurd, en wat je er direct na typte is niet verstuurd. Druk Control-U om de regel leeg te maken en typ het dan opnieuw.",
  "tmux.ended":
    "Tervin beëindigde niets in de sessie. Loopt ze nog in tmux, koppel dan opnieuw aan vanuit Verbindingen.",
  "place.tab": "tab {tab}, paneel {pane}",
  "place.tabAlone": "tab {tab}",
  "place.float": "zwevend paneel {pane} boven tab {tab}",
  "place.dock.left": "paneel {pane} links vastgezet",
  "place.dock.right": "paneel {pane} rechts vastgezet",
  "place.dock.bottom": "paneel {pane} onderaan vastgezet",
  "place.inSpace": "{place}, in de space “{space}”",
  "space.strip": "Spaces",
  "space.named": "Space {n}",
  "space.rename": "Naam van deze space",
  "space.waiting": "{n} wachtend",
  "space.help":
    "Dubbelklik om de naam te wijzigen. Laat hier een tab vallen om hem naar deze space te verplaatsen.",
  "innerTabs.label": "Tabs in deze splitsing",
  "innerTabs.columns": "Kolommen",
  "innerTabs.toWaiting": "Ga naar een paneel hier dat op jou wacht",
  "innerTabs.none": "Dit paneel heeft geen tabs naast zich in zijn splitsing.",
  "innerTabs.noNeighbour": "Er is geen andere splitsing in deze tab om bij te gaan.",
  "space.none": "Er is één space. Nieuwe space maakt er nog een.",
  "space.taken": "Er is al een space met de naam “{name}”.",
  "space.tmux": "tmux ordent deze tab, dus een paneel kan er niet uit. Verplaats de hele tab naar de space.",
  "aside.float": "Zwevend",
  "aside.dock": "Vastgezet",
  "aside.bar":
    "Sleep om het te verplaatsen. Aan de linker-, rechter- of onderrand zet het zich vast; boven de naam van een tab gaat het bij die tab.",
  "aside.toFloat": "Laten zweven",
  "aside.toDock": "Rechts vastzetten",
  "aside.back": "Terugzetten in de tab",
  "aside.resize": "De grootte van dit paneel aanpassen",
  "aside.onlyPane":
    "Dit is het enige paneel van zijn tab, dus er zou niets onder overblijven. Splits eerst de tab, of zet het paneel vast.",
  "aside.onlyTab":
    "Dit is de enige tab hier, dus er zou niets naast het vastgezette paneel overblijven. Open eerst een andere tab of splits deze.",
  "aside.noOther": "Hier zweeft geen paneel en is er geen vastgezet.",
  "app.notice.ctlSpaceRefused":
    "{actor} vroeg om {verb}, wat de space waar je naar kijkt veranderd zou hebben. Er is niets veranderd.",
  "palette.space.go": "Ga naar space: {name}",
  "palette.space.move": "Tab verplaatsen naar space: {name}",
  "palette.space.moveNew": "Tab naar een nieuwe space verplaatsen",
  "palette.space.rename": "Deze space hernoemen",
  "palette.space.prompt":
    "De space krijgt deze naam. Return hernoemt haar; Escape sluit zonder te hernoemen.",
  "palette.space.placeholder": "Nieuwe naam voor deze space",
  "layout.nothingToUndo":
    "Er is geen splitsing, verplaatsing, maatwijziging of sluiting meer om ongedaan te maken.",
  "layout.nothingToRedo": "Er is geen wijziging van de indeling om opnieuw te doen.",
  "layout.changedSince":
    "De panelen zijn sindsdien veranderd, dus die wijziging van de indeling is niet meer te doen en is weggelaten.",
  "layout.closeIsGone":
    "Dat sluiten is niet ongedaan te maken. Het proces is geëindigd, en wat een gesloten paneel toonde blijft één minuut bewaard, voor het laatst geslotene.",
  "tmux.arranges":
    "tmux ordent deze tab, en Tervin kan het daar niet om vragen. Splitsen, wisselen, zoomen, maat aanpassen, sluiten en verplaatsen naar een andere tab van de sessie werken hier.",
  "tmux.held": "{size}, bepaald door tmux",
  "tmux.held.why":
    "tmux houdt dit venster op {size}, omdat een andere client het toont of de optie window-size dat zegt. Tervin tekent het op die maat en maakt het voor niemand anders kleiner. Het vult de tab weer zodra tmux dat toelaat.",
  "tmux.held.divider":
    "De maat is niet veranderd. tmux houdt dit venster op {size}, omdat een andere client het toont of de optie window-size dat zegt.",
  "tmux.shared": "gedeelde maat",
  "tmux.shared.why":
    "Een andere client toont dit venster ook, en tmux maakt het daar niet groter dan het hier getekend is. Koppel de sessie hier los om het los te laten.",
  "tmux.unobserved":
    "tmux draait dit paneel, en al het andere dat eraan gekoppeld is kan daar een opdracht starten.",
  "app.tabClose.ends":
    "De tab sluiten beëindigt de shells erin. Een shell die tmux vasthoudt eindigt daar niet door.",
  "app.tabRename.help":
    "Return hernoemt, Escape annuleert. Een lege naam volgt weer de titel van het paneel zelf.",
  "app.tabGroup.help":
    "Return zet de tab in deze groep, Escape annuleert. Een lege naam haalt hem uit zijn groep.",
  "app.tabTitle.typed": "Deze naam is getypt, dus geen programma in de tab mag hem veranderen.",
  "app.tabPicked": "Geselecteerd",
  "app.tabPinned": "Vastgezet",
  "app.tabMuted": "gedempt",
  "app.tabMuted.some": "deels gedempt",
  "app.tabMuted.tab":
    "Deze tab is gedempt: geen macOS-banner, geluid of springend icoon. Wat op jou wacht wordt nog wel getoond.",
  "app.tabMuted.project":
    "Het project ervan is gedempt: geen macOS-banner, geluid of springend icoon. Wat op jou wacht wordt nog wel getoond.",
  "app.tabMuted.some.why":
    "Een paneel hier zit in een gedempt project: geen macOS-banner, geluid of springend icoon daarvan.",
  "app.folderColour": "Mapkleur: {colour} ({folder})",
  "app.notice.tabPulls": "De schakelaar is niet bewaard, dus hij blijft zoals hij was: {reason}",
  "app.notice.folderColour": "De kleur van de map is niet bewaard, dus er is niets veranderd: {reason}",
  "app.tabClose.confirm": "{n, plural, one {Tab sluiten} other {# tabs sluiten}}",
  "app.tabClose.unobserved":
    "Of er in {n, plural, one {deze tab} other {deze tabs}} nog iets loopt is niet waargenomen.",
  "sideTab.search": "Tabs zoeken",
  "sideTab.shown": "{shown} van {n} tabs",
  "sideTab.hiddenWaiting":
    "{n, plural, one {# tab die niet getoond wordt wacht op jou} other {# tabs die niet getoond worden wachten op jou}}",
  "sideTab.old": "oud",
  "sideTab.old.why": "Gelezen om {time}, en sindsdien niet: {reason}",
  "sideTab.readAt": "Gelezen om {time}.",
  "sideTab.unread": "git niet gelezen",
  "sideTab.detached": "losse HEAD",
  "sideTab.noBranch": "geen branch",
  "sideTab.clean": "geen wijzigingen",
  "sideTab.files": "{n, plural, one {# bestand gewijzigd} other {# bestanden gewijzigd}}",
  "review.filesChanged": "{n, plural, one {# bestand gewijzigd} other {# bestanden gewijzigd}}",
  "sideTab.lines": "{added} regels toegevoegd, {removed} verwijderd",
  "sideTab.linesNotCounted": "De regels zijn niet geteld.",
  "sideTab.moreAgents": "+{n}",
  "sideTab.pull.open": "open",
  "sideTab.pull.draft": "concept",
  "sideTab.pull.closed": "gesloten",
  "sideTab.pull.merged": "gemerged",
  "sideTab.pull.unread": "pull request niet gelezen",
  "sideTab.pull.old": "Niet opnieuw gelezen: {reason}",
  "settings.label.sideTabs": "Tabs opzij",
  "settings.sideTab.folder": "Map",
  "settings.sideTab.branch": "Branch",
  "settings.sideTab.changes": "Gewijzigde regels",
  "settings.sideTab.agent": "Agent",
  "settings.sideTab.pull": "Pull request",
  "settings.sideTab.pull.hint":
    "Deze verschijnen als Tabs links of rechts staat. Pull request vraagt github.com via je eigen gh, met de namen van de repository en de branch. Het staat uit tot je het aanzet.",
  "settings.changes.name.sideTabFolder": "Map in tabs opzij",
  "settings.changes.name.sideTabBranch": "Branch in tabs opzij",
  "settings.changes.name.sideTabChanges": "Gewijzigde regels in tabs opzij",
  "settings.changes.name.sideTabAgent": "Agent in tabs opzij",
  "tabMenu.pin": "Tab vastzetten",
  "tabMenu.unpin": "Tab losmaken",
  "tabMenu.pinSeveral": "{n} tabs vastzetten",
  "tabMenu.unpinSeveral": "{n} tabs losmaken",
  "tabMenu.mute": "Tab dempen",
  "tabMenu.unmute": "Tab niet meer dempen",
  "tabMenu.muteSeveral": "{n} tabs dempen",
  "tabMenu.unmuteSeveral": "{n} tabs niet meer dempen",
  "tabMenu.groupSeveral": "{n} tabs groeperen…",
  "tabMenu.closeSeveral": "{n} tabs sluiten",
  "tabMenu.closeOthers": "Andere tabs sluiten",
  "palette.tab.closeOthers": "Andere tabs sluiten",
  "tabMenu.folder": "Kleur voor {folder}…",
  "tabMenu.folderColour": "{folder}: {colour}",
  "tabMenu.folderNone": "{folder}: geen kleur",
  "settings.label.tabStripHidden": "De tabbalk verbergen",
  "settings.tabStripHidden.hint":
    "De zijbalk zegt dan hoeveel tabs er zijn en welke op jou wachten, en het menu ervan toont ze en haalt de balk terug.",
  "settings.label.tabCloseSide": "Sluitknop",
  "settings.tabCloseSide.left": "Links van de naam",
  "settings.tabCloseSide.right": "Rechts van de naam",
  "hiddenTabs.count": "{n, plural, one {# tab} other {# tabs}}",
  "hiddenTabs.waiting": "{n} wachten op jou",
  "hiddenTabs.ended": "{n} klaar of geëindigd",
  "hiddenTabs.broadcast": "Uitzenden staat aan",
  "hiddenTabs.tab.waiting": "wacht op jou",
  "pane.waiting": "wacht op jou",
  "graph.tool.held": "wacht op jou",
  "hiddenTabs.tab.running": "er loopt een opdracht",
  "hiddenTabs.tab.finished": "een opdracht is klaar ({status})",
  "hiddenTabs.tab.ended": "een paneel is afgesloten",
  "hiddenTabs.tab.broadcast": "uitzending bereikt {panes}",
  "hiddenTabs.new": "Nieuwe terminal",
  "hiddenTabs.show": "De tabbalk tonen",
  "app.tabBroadcast": "uitzending",
  "app.tabBroadcast.why": "Wat je typt in een paneel van de uitzending gaat ook naar {panes}",
  "broadcast.addPane": "Ook uitzenden naar {pane} in {at}, “{tab}”",
  "broadcast.addTab": "Ook uitzenden naar {at}, “{tab}”: {panes}",
  "broadcast.added.one":
    "{names} is aan de uitzending toegevoegd: wat je in een deelnemer typt bereikt dat paneel ook.",
  "broadcast.added.many":
    "{names} zijn aan de uitzending toegevoegd: wat je in een deelnemer typt bereikt ze ook.",
  "broadcast.leftOut.files":
    "{n, plural, one {1 paneel dat een bestand toont is weggelaten} other {# panelen die een bestand tonen zijn weggelaten}}: {names}.",
  "broadcast.leftOut.talks":
    "{n, plural, one {1 paneel dat een gesprek toont is weggelaten} other {# panelen die een gesprek tonen zijn weggelaten}}: {names}.",
  "broadcast.leftOut.pages":
    "{n, plural, one {1 paneel dat een webpagina toont is weggelaten} other {# panelen die een webpagina tonen zijn weggelaten}}: {names}.",
  "broadcast.leftOut.unseen":
    "{n, plural, one {1 paneel uit beeld is weggelaten} other {# panelen uit beeld zijn weggelaten}}: {names}.",
  "broadcast.otherTabs": "Zoek voor een paneel in een andere tab in het palet op “Ook uitzenden naar”.",
  "settings.label.tabCycle": "Ctrl+Tab",
  "settings.tabCycle.recent": "Laatst gebruikt",
  "settings.tabCycle.position": "Positie",
  "settings.tabCycle.recent.why":
    "Gaat naar de tab waar je hiervoor was. Houd Ctrl ingedrukt om verder terug te gaan; Shift keert om.",
  "settings.tabCycle.position.why": "Gaat naar de volgende tab in de balk. Shift keert om.",
  "app.tabBell": "Een paneel in deze tab liet de bel klinken of stuurde een melding",
  "app.tabThreadWaiting": "Een Thread in deze tab wacht op jou",
  "app.tabBellAndThread":
    "Een paneel in deze tab liet de bel klinken of stuurde een melding, en een Thread erin wacht op jou",
  "app.tabProgramBlocked": "Een programma in deze tab zegt dat het op invoer wacht",
  "app.tabPassword": "Een opdracht in deze tab vraagt om een wachtwoord",
  "app.notice.passwordAsked": "Een opdracht in {at} vraagt om een wachtwoord.",
  "pane.programWaiting": "een programma hier zegt dat het op invoer wacht",
  "pane.head.externalStatus": "gemeld door {actor}: {text}",
  "farshell.offer": "De opdrachten ervan als kaarten tonen",
  "farshell.title": "Tonen wat de shell hierin uitvoert als kaarten",
  "farshell.sends":
    "Tervin typt deze regel, helemaal zoals je hem ziet, en één Return in de shell hierbinnen",
  "farshell.changes":
    "Het verandert die shell tot hij eindigt, en maakt daar geen bestand aan. Het werkt in bash 5.1 of later en in zsh. De tweede helft koppelt daar een toets, die Tervin alleen drukt als je aanvullingen opent.",
  "farshell.history.bash": "bash krijgt te horen dat het de regel uit zijn geschiedenis moet laten.",
  "farshell.history.zsh":
    "zsh bewaart de regel in zijn geschiedenis, en kan die daar in het geschiedenisbestand zetten, tenzij HIST_IGNORE_SPACE is ingesteld.",
  "farshell.history.unknown":
    "bash krijgt te horen dat het de regel uit zijn geschiedenis moet laten. zsh bewaart hem, en kan hem daar in het geschiedenisbestand zetten, tenzij HIST_IGNORE_SPACE is ingesteld.",
  "farshell.word":
    "De kaarten tonen dan wat die shell meldt. Tervin kan dat niet nagaan, en voert daar geen stappen uit.",
  "farshell.send": "Deze regel versturen",
  "farshell.again": "Opnieuw proberen",
  "farshell.close": "Sluiten",
  "farshell.waiting": "Verstuurd. Er wordt tot {n} seconden gewacht tot de shell antwoordt.",
  "farshell.seeing": "kaarten van de shell hierin",
  "farshell.asking": "De shell binnen `{command}` wordt gevraagd…",
  "farshell.completes":
    "De shell binnen `{command}` bood deze aan, op zijn machine. Tervin kan ze niet nagaan. Vragen stuurde hem één toets en typte niets.",
  "farshell.none": "De shell binnen `{command}` bood niets aan voor deze regel.",
  "farshell.cut": "Er zijn er meer dan Tervin leest, dus er ontbreken er enkele.",
  "farshell.left":
    "{n, plural, one {# naam heeft aanhalingstekens nodig en staat} other {# namen hebben aanhalingstekens nodig en staan}} niet in de lijst. De eigen Tab van die shell kan ze typen.",
  "farshell.reports":
    "De kaarten in dit paneel zijn wat de shell binnen `{command}` meldt. Tervin kan dat niet nagaan.",
  "pane.zoomed": "ingezoomd, {n, plural, one {# ander paneel} other {# andere panelen}} verborgen",
  "program.status.idle": "in rust",
  "program.status.working": "bezig",
  "program.status.done": "klaar",
  "program.status.blocked": "geblokkeerd",
  "program.status.error": "fout",
  "program.reportedBy": "gemeld door het programma",
  "pane.agentPaused": "[=] door Tervin gepauzeerd",
  "pane.agentPaused.title":
    "Niemand gebruikte deze agent een tijd, dus Tervin pauzeerde hem. Hij gaat verder als je hier klikt of typt.",
  "app.keyHints.hide": "Verberg de toetshulp. Instellingen, onder Weergave, haalt haar terug.",
  "board.view.tasks": "Tasks",
  "board.view.specs": "Specs",
  "board.view.label": "Wat het Board toont",
  "board.handoff.tests": "Overdracht klaar: naar {role}, omdat de tests slaagden in Block {block} om {time}",
  "board.handoff.ended":
    "Overdracht klaar: naar {role}, omdat de laatste beurt van de Thread eindigde om {time}",
  "board.handoff.launch": "Overdracht starten",
  "launch.runsOn": "Draait op {runtime} {version} op {path}",
  "launch.handoff.title": "Deze Task overdragen",
  "launch.handoff.lanes":
    "Eén agent neemt de Task over. Bij twee of meer werkt elk in een eigen checkout vanuit hetzelfde pakket, en kies jij er een in Review.",
  "checks.title": "Controles, volgens de stack",
  "checks.run": "Ponytail uitvoeren",
  "checks.asking": "Claude wordt naar zijn plugins gevraagd",
  "checks.with": "{name} uitvoeren",
  "checks.running":
    "{name} loopt als Thread in deze checkout. De bevindingen komen hier binnen als hij eindigt.",
  "checks.notStarted": "De controle is niet gestart: {reason}",
  "checks.empty":
    "Bij deze wijzigingenset is geen bevinding van een controle bewaard. Voer er hierboven een uit.",
  "checks.sends":
    "Start Claude Code onder {profile}, met de eigen argumenten en het account van dat profiel, en stuurt het dit bericht. Aantal gewijzigde bestanden erin: {count}. Het is een betaalde agent-run.",
  "checks.held":
    "In {cwd}, gestart zonder de eigen tools van Claude Code om te bewerken, een opdracht uit te voeren of een andere agent te starten. Het kan bestanden lezen, en de tools van een MCP-server zijn niet weggelaten: Tervin Rules beslist daar alleen over zolang zijn hook er staat, wat de Thread zegt.",
  "checks.held.ponytail":
    "Ponytail is gevonden in de lijst met plugins die `claude` geeft; er is niet naar gezocht onder een profiel met eigen instellingen.",
  "checks.held.tool":
    "De agent krijgt te horen dat hij {tool} moet aanroepen, en die server kan de wijzigingenset verder sturen. Tervin roept hem niet aan en weet niet of dit profiel hem heeft. Een bevinding wordt alleen bewaard waar Tervin de tool zag antwoorden, en is de weergave van dat antwoord door de agent.",
  "checks.files": "Verstuurde bestanden",
  "checks.send": "Uitvoeren",
  "checks.cancel": "Annuleren",
  "clarify.ask": "Deze spec verduidelijken",
  "clarify.reading": "Er wordt gelezen wat de agent zou krijgen",
  "clarify.sends": "Stuurt het bericht hieronder naar {profile}, model {model}, en start het.",
  "clarify.profile": "Profiel",
  "clarify.sent": "Bericht dat naar de agent gaat",
  "clarify.send": "Versturen en starten",
  "clarify.cancel": "Annuleren",
  "clarify.starting": "De agent wordt gestart.",
  "clarify.started": "Clarify loopt als Thread. De vragen ervan staan bij de feature als hij eindigt.",
  "clarify.notStarted": "Clarify is niet gestart: {reason}",
  "clarify.asked": "Gevraagd door een Clarify van deze feature",
  "clarify.raw": "de rest van het antwoord van de Clarify, zoals geschreven",
  "judge.ask": "Een beoordelaar vragen",
  "judge.asking": "Er wordt gelezen wat een beoordelaar zou krijgen",
  "judge.title": "Een beoordelaar over de lanes vragen",
  "judge.sends":
    "Start Claude Code onder {profile}, model {model}, met het eigen account en de instellingen van dat profiel en zonder de extra argumenten ervan, en stuurt het het bericht hieronder. Het is een betaalde agent-run.",
  "judge.model.own": "het model dat het profiel uit zichzelf gebruikt",
  "judge.held":
    "Hij krijgt geen tools: Tervin biedt er geen aan en weigert elke aanroep. Hij start in een lege map, niet in dit project of een lane.",
  "judge.beside":
    "Claude Code voegt zijn eigen systeemprompt toe, en wat je instellingen ervoor toevoegen: je CLAUDE.md op gebruikersniveau en de uitvoer van je hooks. Tervin leest die niet en toont ze hier niet.",
  "judge.opinion": "Zijn antwoord is een mening. Hij kiest geen lane en legt geen oordeel vast.",
  "judge.profile": "Profiel van de beoordelaar",
  "judge.lanes": "Verstuurde lanes",
  "judge.lane.files":
    "Lane {letter} op {tip}: {n, plural, one {# gecommit bestand} other {# gecommitte bestanden}}, {files}",
  "judge.lane.out": "Lane {letter}: niet verstuurd, omdat {why}",
  "judge.lane.uncommitted":
    "{n, plural, one {# bestand dat daar niet gecommit is wordt niet verstuurd} other {# bestanden die daar niet gecommit zijn worden niet verstuurd}}",
  "judge.lane.unread": "of daar iets niet gecommit is kon niet gelezen worden",
  "judge.sent": "Bericht dat naar de beoordelaar gaat",
  "judge.send": "Versturen en de beoordelaar starten",
  "judge.cancel": "Annuleren",
  "judge.starting": "De beoordelaar wordt gestart.",
  "judge.running":
    "Een beoordelaar loopt als Thread. Zijn antwoord komt hier binnen als hij eindigt. Een keuze wacht er niet op, en een oordeel dat in dit venster gegeven wordt stopt hem. Stopt Tervin eerder, dan is zijn antwoord niet bewaard.",
  "judge.notStarted": "De beoordelaar is niet gestart: {reason}",
  "judge.by": "Mening van {profile}, model {model}",
  "judge.shown": "Hij kreeg {lanes}. Een mening kiest niets en legt geen oordeel vast.",
  "judge.shown.lane": "Lane {letter} op {tip}",
  "judge.moved": "Lane {letter} heeft nu andere commits dan die hij kreeg.",
  "judge.unread":
    "De branch van lane {letter} kon niet gelezen worden, dus of hij sindsdien veranderde is niet bekend.",
  "criterion.passed":
    "{text}: hier is test {test} zien slagen, in {command} om {time}. Latere wijzigingen zijn er niet aan getoetst.",
  "criterion.failed":
    "{text}: hier is test {test} zien mislukken, in {command} om {time}. Latere wijzigingen zijn er niet aan getoetst.",
  "criterion.notSeen": "{text}: in de nieuwste testuitvoer hier is geen resultaat van test {test} gezien",
  "criterion.noTest": "{text}: noemt geen test, dus er is naar niets gezocht",
  "partner.review": "Partnerreview",
  "partner.hand": "Aan een partner geven",
  "partner.title.review": "Partnerreview, via stack-partner",
  "partner.title.implement": "Aan een partner geven, via stack-partner",
  "partner.agent": "Partner",
  "partner.base": "Basis",
  "partner.spec": "Opdrachtbestand",
  "partner.scope": "Bereik (globs, met spaties ertussen)",
  "partner.model": "Model",
  "partner.effort": "Effort",
  "partner.timeout": "Tijdslimiet (seconden)",
  "partner.optional": "Optioneel; alleen doorgegeven als je het typt.",
  "partner.reading": "stack-partner check wordt gevraagd…",
  "partner.command": "Opdracht",
  "partner.sendsTo": "Gaat naar",
  "partner.sends": "Verstuurt",
  "partner.allowedBy": "Toegestaan door",
  "partner.requested": "Aan de partner gevraagd",
  "partner.confirm": "Naar de partner sturen",
  "partner.launching": "stack-partner wordt gestart…",
  "partner.cancel": "Annuleren",
  "partner.close": "Sluiten",
  "partner.stop": "Stoppen",
  "partner.running": "{agent} loopt via stack-partner, al {elapsed}.",
  "partner.printed": "stack-partner drukte af",
  "partner.observed": "Waargenomen door Tervin",
  "partner.selfReported": "{agent}, via stack-partner (eigen melding): {text}",
  "partner.noAnswer": "De partner liet geen gestructureerd antwoord achter.",
  "partner.saidLast": "Laatste foutregel van {agent}: {line}",
  "partner.invalid": "last.json past niet bij het schema {schema} van stack-partner: {violation}",
  "partner.stateDir":
    "Bestanden: {path} (packet.md, events.jsonl, stderr.log; Tervin las last.json, en het einde van stderr.log als last.json ontbrak)",
  "partner.looked": "De statusmap van stack-partner is niet gevonden; Tervin keek in {path}.",
  "partner.sent": "Verstuurd naar: {to}",
  "settings.stack.title": "De stack",
  "settings.stack.reading": "De stack wordt gelezen…",
  "settings.stack.graph": "Codegraaf, volgens stack-graph",
  "settings.stack.tools": "Tools die de stack gebruikt",
  "settings.stack.health": "Gezondheid van de stack",
  "settings.stack.doctor": "stack-doctor uitvoeren",
  "settings.stack.doctoring": "stack-doctor loopt…",
  "settings.stack.doctorNote":
    "stack-doctor leest je Claude-configuratie, je git-configuratie en je PATH. Het verandert niets, volgens zijn eigen beschrijving; Tervin heeft dat niet nagegaan.",
  "settings.stack.per": "volgens stack-doctor, stack {version}",
  "settings.stack.exit": "exit {code}, waargenomen",
  "settings.stack.noExit": "gestopt bij de tijdslimiet van Tervin; er is geen exitstatus waargenomen",
  "settings.stack.fill": "Een paneel vullen",
  "settings.stack.partners": "Partners",
  "settings.stack.partial": "ingesteld en toegestaan, nog niet waargenomen vanuit Tervin",
  "settings.stack.observedOn": "vanuit Tervin waargenomen dat het werkt, op {day}",
  "settings.stack.muse":
    "Antwoorden van Muse zijn vanuit Tervin niet waargenomen met een echte Muse; stack-partner leest het eindantwoord ervan algemeen.",
  "settings.stack.notListed": "stack-partner hoort bij de stack-plugin, die geen host noemt",
  "board.view.scf": "SCF",
  "scf.read.board": "Board",
  "scf.read.approvals": "Goedkeuringen",
  "scf.read.specs": "Specs",
  "scf.read.runs": "Run",
  "scf.read.label": "Wat er uit SCF gelezen wordt",
  "scf.project": "SCF-project",
  "scf.runId": "Id van de SCF-run",
  "scf.reading": "{cli} wordt gevraagd…",
  "scf.provenance": "Uit SCF op {server}, gelezen om {at}, via {cli}. Waargenomen, niet van Tervin.",
  "scf.none": "SCF antwoordde zonder rijen.",
  "scf.raw": "Ruwe JSON uit SCF",
  "scf.approval.open": "Openen",
  "scf.approval.close": "Sluiten",
  "scf.approval.reading": "SCF wordt naar deze goedkeuring gevraagd…",
  "scf.approval.from": "Goedkeuring {gate} van SCF, {status}. Van {server}, gelezen om {at}.",
  "scf.approval.missing":
    "SCF heeft niet waar deze goedkeuring over gaat, dus Goedkeuren wordt niet aangeboden: {why}",
  "scf.approval.runHeld": "SCF zegt dat er ook na goedkeuring geen agent zou kunnen lopen: {why}",
  "scf.approval.cannot": "SCF nam je antwoord niet aan: {why}",
  "scf.approval.needsToken":
    "Alleen lezen. Houd hierboven een beslissend token vast om het hier te beantwoorden, of beantwoord het in SCF.",
  "scf.approval.whose":
    "Deze gate is van SCF, niet van Tervin. Je antwoord gaat naar SCF, dat het vastlegt en beslist wat het verandert.",
  "scf.approval.note": "Notitie, met je antwoord naar SCF gestuurd (optioneel)",
  "scf.approval.sending": "Naar SCF sturen…",
  "scf.approval.closed": "SCF-goedkeuring {id}: {words}",
  "scf.approval.again": "Opnieuw lezen",
  "threadPane.again": "Opnieuw lezen",
  "settings.ghostty.again": "Opnieuw lezen",
  "scf.action.approve": "Goedkeuren in SCF",
  "scf.action.reject": "Afwijzen in SCF",
  "scf.action.request_changes": "Wijzigingen vragen in SCF",
  "scf.action.escalate": "Escaleren in SCF",
  "scf.part.requirements": "Eisen",
  "scf.part.diff": "Wijziging",
  "scf.part.verification": "Verificatie",
  "scf.part.traceability": "Criteria",
  "scf.part.knowledge_refs": "Feiten waar het op rust",
  "scf.part.confidence": "Zekerheid, zoals SCF die opgeeft",
  "scf.part.risk_flags": "Risico's",
  "scf.part.precedents": "Eerdere beslissingen",
  "scf.deciding.label": "Beslissend token voor {server}",
  "scf.deciding.hold": "Vasthouden tot Tervin sluit",
  "scf.deciding.forget": "Vergeten",
  "scf.deciding.held": "Tervin houdt een beslissend token voor {server} vast tot het sluit.",
  "scf.deciding.why":
    "Antwoorden vraagt een token dat SCF maakte om te beslissen, voor de surface tervin. Tervin houdt het alleen voor deze server in het geheugen en schrijft het nergens. Zet het niet in een variabele: elke agent in een paneel zou het kunnen lezen en zijn eigen gate kunnen beantwoorden.",
  "scf.noRunList": "forge-cli heeft geen opdracht die runs toont. Geef het id van een run.",
  "scf.follow": "Deze run als Thread volgen",
  "scf.following": "SCF-run {id} wordt gevolgd in Agents.",
  "scf.unfollow": "Niet meer volgen",
  "scf.start.row": "Starten in SCF",
  "scf.start.follow": "De SCF-run ervan volgen",
  "scf.start.title": "{key} starten in SCF",
  "scf.start.what":
    "Dit is alles wat verstuurd wordt, alleen naar SCF: geen bestand, diff, terminaluitvoer of omgeving. De run is van SCF, en deze Task verplaatst niet mee.",
  "scf.start.before":
    "SCF is voor deze Task al om een run gevraagd: {id}. Opnieuw starten zet de nieuwe run hier ervoor in de plaats, en stopt of verandert die andere in SCF niet.",
  "scf.start.beforeUnseen":
    "SCF kreeg al een start van deze Task en het antwoord is niet gezien. Kijk in SCF voordat je er nog een stuurt.",
  "scf.start.server": "SCF-server",
  "scf.start.repo": "Repository",
  "scf.start.objective": "Doel",
  "scf.start.description": "Beschrijving",
  "scf.start.criteria": "Acceptatiecriteria",
  "scf.start.needsTask":
    "SCF laat zijn gates lopen op een task op zijn eigen board, en een token dat runs start mag er misschien geen maken. Kies de SCF-task waar deze run voor is; is er geen, maak hem dan eerst in SCF. Het id ervan wordt ook verstuurd.",
  "scf.start.readBoard": "Het board van SCF lezen",
  "scf.start.pick": "Tasks op het board van SCF",
  "scf.start.taskId": "Id van de SCF-task",
  "scf.start.press": "Versturen en starten in SCF",
  "scf.start.close": "Sluiten",
  "scf.card": "SCF-run {id} op {server}, aangevraagd voor {at}. Van SCF, niet de staat van deze Task.",
  "scf.card.unseen": "SCF kreeg een start {at}, en het antwoord is niet gezien.",
  "scf.steer": "Deze run is van SCF. Stuur hem bij in SCF.",
  "scf.runner.label": "Op deze Mac uitvoeren",
  "scf.runner.what":
    "SCF kan een run die nog niet gestart is aan een runner geven. Tervin neemt er alleen een aan als je daarop drukt, één tegelijk, en alleen van een repository die dit project als remote heeft.",
  "scf.runner.token":
    "Registreren vraagt een token dat SCF maakte met start_runs en register_runners. SCF krijgt de naam Tervin en niets over deze Mac.",
  "scf.runner.register": "Registreren bij {server}",
  "scf.runner.registered": "Geregistreerd bij {server} als runner {id}.",
  "scf.runner.holding":
    "Tervin houdt SCF-run {id} vast. Verstuur hem of geef hem terug vanaf de Task ervan voordat je een andere neemt.",
  "scf.runner.runId": "Id van de SCF-run om te nemen",
  "scf.runner.asking": "SCF wordt gevraagd…",
  "scf.runner.look": "Deze run bekijken",
  "scf.runner.says": "SCF zegt",
  "scf.runner.once":
    "SCF leent een run één keer uit. Sluit Tervin of gaat de lease verloren, dan laat SCF de run mislukken. Hij wordt hier een Task die jij start, en wat de agent ervan doet wordt aan SCF gemeld als toolnamen, beslissingen en aantallen, zonder tekst.",
  "scf.runner.lease": "Lenen en een Task maken",
  "scf.result.row": "SCF-run en resultaat",
  "scf.result.title": "{key} voor SCF",
  "scf.result.what":
    "Naar SCF sturen stuurt deze commits en wat hier staat. SCF controleert en levert ze zelf. Teruggeven beëindigt de run in SCF als mislukt, stuurt geen werk, en laat het in de worktree.",
  "scf.result.commits": "Commits",
  "scf.result.range": "{n} sinds {base}, verstuurd als {branch}",
  "scf.result.each": "Elke commit gaat mee met zijn eigen wijziging, ook met wat een latere weghaalde",
  "scf.result.commit": "{id} van {author}",
  "scf.result.committed": "{id} van {author}, gecommit door {committer}",
  "scf.result.summary": "Samenvatting",
  "scf.result.model": "Model",
  "scf.result.isolation": "Isolatie",
  "scf.result.tools": "Gebruikte tools",
  "scf.result.notObserved": "Niet waargenomen, dus niet beweerd",
  "scf.result.notText": "Geen tekst.",
  "scf.result.ask": "SCF vragen",
  "scf.result.giveBack": "Teruggeven",
  "scf.result.send": "Naar SCF sturen",
  "scf.lease.card": "SCF-run {id}: {words}",
  "integrations.scf": "Swarm Code Factory (SCF)",
  "integrations.scf.url": "SCF-server",
  "integrations.scf.tokenEnv": "Variabele met het token",
  "integrations.scf.tokenLine": "Tervin bewaart de naam en leest de waarde als het verbindt.",
  "integrations.scf.mcp":
    "De MCP-server van SCF spreekt HTTP, en Tervin geeft een HTTP-server aan een ACP-agent die zegt dat hij die ondersteunt. Hier bewaren voegt er geen toe: schrijf hem in {file} als type http, met url en bearerTokenEnv die deze variabele noemt.",
  "integrations.scf.sends":
    "Verstuurt alleen als je drukt: een leesactie via scf-cli of forge-cli, het lezen van één goedkeuring of je antwoord erop, de tekst van één Task als je die in SCF start, of de gebeurtenissen van één run zolang je die volgt. Neem je een SCF-run naar deze Mac, dan stuurt het ook verlengingen van de lease en de toolnamen, beslissingen en aantallen van de agent tot de lease eindigt, en de commits als je op Naar SCF sturen drukt. Een token gaat alleen mee als die variabele of een bearer-header.",
  "grill.row": "Deze Task grillen",
  "grill.noSpec": "Grill heeft een Spec nodig om zijn vragen aan te hangen",
  "grill.assumed": "aangenomen",
  "grill.assumed.line": "De Grill van {task} beantwoordde dit zelf: {option}. {reason}",
  "grill.overturn": "Terugdraaien",
  "grill.overturn.why":
    "Legt het vast als open vraag. Onder deze Spec start geen run om te starten of te bouwen tot ze beantwoord is.",
  "grill.overturned": "Vastgelegd als open vraag.",
  "grill.raw": "de rest van het antwoord van de Grill, zoals geschreven",
  "grill.whole": "het hele antwoord",
  "grill.asked": "Gevraagd door de Grill van {task}",
  "grill.asked.gone": "Gevraagd door een Grill van een Task die sindsdien verwijderd is",
  "grill.recommends": "Hij raadt {option} aan: {reason}",
  "grill.evidence": "Hij noemt: {evidence}",
  "grill.proof": "Het antwoord wordt ook een nog niet gehaald criterium van de Task.",
  "grill.unread":
    "Niet elke vraag hier kon gelezen worden zoals ze gesteld is, dus de opties ervan worden niet getoond.",
  "orbit.run": "Uitvoeren met Orbit",
  "orbit.resume": "Orbit-run hervatten",
  "orbit.card": "Orbit-run {id}. Klik om deze Task te selecteren.",
  "orbit.pill.running": "Loopt",
  "orbit.pill.paused": "Gepauzeerd",
  "orbit.pill.failed": "Mislukt",
  "orbit.cost": "${amount}",
  "orbit.name": "Orbit",
  "orbit.check": "Orbit controleren",
  "orbit.check.why":
    "Voer orbit doctor uit om deze repository te controleren en voorgestelde oplossingen te zien. Heeft de repository .orbit/config.yaml, controleer Orbit dan vanuit het venster Uitvoeren met Orbit van een Task, nadat je het bestand gelezen hebt.",
  "orbit.check.sheet":
    "Doctor voert de aanbieders uit die dit bestand noemt; het loopt alleen als je hier drukt.",
  "orbit.config": ".orbit/config.yaml, zoals Orbit het zal lezen",
  "orbit.tests": "tests:",
  "orbit.checking": "Orbit wordt gecontroleerd…",
  "orbit.version": "Orbit {version}",
  "orbit.mode": "Modus",
  "orbit.mode.supervised": "onder toezicht",
  "orbit.mode.autonomous": "zelfstandig",
  "orbit.detach": "Loskoppelen",
  "orbit.goal": "Doel",
  "orbit.spec": "Spec",
  "orbit.command": "Opdrachtregel",
  "orbit.install": "Installatieopdracht",
  "orbit.checks": "Controles",
  "orbit.digest": "SHA-256 van .orbit/config.yaml",
  "orbit.leaves": "Wat deze machine verlaat",
  "orbit.reading": "Het voorbeeld van Orbit wordt gelezen…",
  "orbit.launch": "Starten met Orbit",
  "orbit.launching": "Starten met Orbit…",
  "orbit.cancel": "Annuleren",
  "orbit.question.since": "Orbit-run {id}, BLOCKED sinds {time}",
  "orbit.question.blocked": "Orbit-run {id}, BLOCKED",
  "orbit.question.note": "Orbit-run, geparkeerd tot je antwoordt; er loopt niets",
  "orbit.question.specs": "Specs openen",
  "orbit.question.answer": "Beantwoord het hier; orbit decide legt het vast voor run {id}.",
  "orbit.question.recorded": "Door orbit vastgelegd als {id}.",
  "orbit.trace": "Trace van {id}, zoals orbit die meldt",
  "orbit.criterion": "{text} · orbit: {status}, {n, plural, one {# artefact} other {# artefacten}}",
  "orbit.own": "Orbit voegde zelf {n, plural, one {# criterium} other {# criteria}} toe",
  "orbit.range": "Wijzigingen per bereik {range}",
  "orbit.cut":
    "Goedkeuren en mergen maakt branch {branch} op de kandidaat {candidate} van Orbit, voegt hem met squash in {target} en verwijdert die branch. Wacht er een andere goedkeuring, of is {target} verder, dan wacht hij in de mergewachtrij in een eigen checkout.",
  "orbit.cut.delivered":
    "Orbit liet dezelfde bestanden achter op branch {branch}. Die branch is van Orbit en blijft bewaard.",
  "orbit.cut.kept": "De eerdere worktree {path} van de Task is niet wat gemerged wordt, en blijft bewaard.",
  "orbit.cut.done":
    "De kandidaat {candidate} van Orbit is als één squash-commit gemerged; branch {branch} is verwijderd.",
  "orbit.report.loading": "Er wordt gewacht op het verslag van Orbit over deze run",
  "orbit.diff.title": "Kandidaat van Orbit",
  "orbit.diff.loading": "Er wordt gewacht op de diff van de kandidaat van Orbit",
  "orbit.diff.failed": "De diff van de kandidaat van Orbit kon niet gelezen worden: {why}",
  "orbit.diff.again": "De diff van de kandidaat opnieuw lezen",
  "orbit.diff.below":
    "De diff hieronder is de kandidaat van Orbit ten opzichte van de commit waar de run begon: wat Goedkeuren en mergen squasht. Werk in deze checkout dat niet gecommit is zit er niet in.",
  "orbit.diff.not":
    "De diff hieronder is wat er in de werkmap en de index van deze checkout veranderde, niet de kandidaat van Orbit.",
  "orbit.verify": "Verifiëren met Orbit",
  "orbit.verifying": "Er wordt gewacht tot Orbit geverifieerd heeft",
  "orbit.override": "Reden om tegen de verificatie van Orbit in goed te keuren",
  "orbit.override.required": "Schrijf een reden om tegen de verificatie van Orbit in goed te keuren.",
  "history.view.runs": "Runs",
  "history.view.decisions": "Beslissingen",
  "history.view.label": "Wat Geschiedenis toont",
  "nav.places": "Plaatsen",
  "nav.search": "Zoeken",
  "nav.more": "Meer",
  "nav.more.on": "Meer, op {place}",
  "nav.surface": "Onderdeel",
  "waiting.none": "Niets wacht op jou",
  "waiting.agents": "{n, plural, one {# agent wacht} other {# agents wachten}} op jou",
  "waiting.commands": "{n, plural, one {# opdracht wacht} other {# opdrachten wachten}} op jou",
  "waiting.command": "Een opdracht die je uitvoerde",
  "waiting.kind.approval": "goedkeuring",
  "waiting.kind.question": "vraag",
  "waiting.kind.plan": "plan",
  "waiting.kind.review": "review",
  "waiting.kind.waiting": "wacht",
  "problem.count": "{n, plural, one {# probleem} other {# problemen}}",
  "problem.daemonLost":
    "Tervin kan de daemon die deze panelen vasthoudt niet bereiken: {reason}. Het kan niet zeggen of hun opdrachten nog lopen.",
  "problem.deliveryFailed": "Een melding via {channel} is niet aangekomen: {outcome}",
  "problem.logErrors":
    "{n, plural, one {# fout} other {# fouten}} vastgelegd sinds je Diagnose het laatst opende",
  "problem.remoteEnded": "De sessie naar {host} is geëindigd",
  "app.notice.planReady":
    "Een plan wacht op je beslissing. Het staat boven in de zijbalk en onder Specs op het Board.",
  "app.waiting.title": "Opent Agents.",
  "app.trigger.suppressed":
    "Een trigger vindt sneller uitvoer dan Tervin treffers meldt. Sommige treffers zijn niet getoond.",
  "app.rail.agents":
    "Threads die bezig zijn, en Threads die gestopt zijn en op jou wachten. Agents toont ze.",
  "app.rail.tasks": "Werk op de achtergrond dat Tervin startte, ook wat klaar is.",
  "app.rail.mode": "De modus waarin deze sessie zegt te zijn. Ze gaf er geen beschrijving bij.",
  "app.rail.back": "Gaat terug naar het onderdeel, de Thread en het paneel waar je vandaan kwam.",
  "thread.return.why": "Gaat terug naar het onderdeel, de Thread en het paneel waar je vandaan kwam.",
  "app.rail.decisions": "{n, plural, one {# beslissing} other {# beslissingen}}",
  "deck.decisions": "{n, plural, one {# beslissing} other {# beslissingen}}",
  "app.remote.ended":
    "De sessie op deze host is geëindigd. Opnieuw verbinden in het paneel start een nieuwe.",
  "app.remote.pending": "Tervin vroeg om een sessie op deze host en heeft geen antwoord gekregen.",
  "app.remote.other": "Dit paneel draait op een andere machine.",
  "app.remote.noHost":
    "Voor dit paneel is geen andere host gemeld. Een ssh die een script of een shell hierbinnen startte wordt niet gezien, dus die telt als deze machine.",
  "clipboardRead.ask":
    "Een programma in {at}, op {where}, vraagt om het klembord te lezen: {bytes, plural, one {# byte} other {# bytes}} tekst. Geef je het, dan heeft het programma alles ervan.",
  "clipboardRead.offer":
    "Een programma in {at} vroeg om het klembord te lezen en is geweigerd: het staat op {where}, dat niet mag vragen. Laat je het vragen, dan antwoord je nog steeds elke keer.",
  "clipboardRead.refuse": "Weigeren",
  "clipboardRead.handOver": "Geven",
  "clipboardRead.keepRefusing": "Blijven weigeren",
  "clipboardRead.refused": "Een programma in {at} vroeg om het klembord te lezen. Er is niets gegeven: {why}",
  "clipboardRead.why.not-in-front": "dit venster stond niet vooraan.",
  "clipboardRead.why.no-place-to-ask":
    "Tervin kan niet vragen over een paneel dat tmux vasthoudt of over de snelle terminal.",
  "clipboardRead.why.unknown-host": "het staat op een machine die Tervin niet kan noemen.",
  "clipboardRead.why.no-command": "de shell ervan vertelt Tervin niet welke opdracht vroeg.",
  "clipboardRead.why.bad-request": "het noemde een klembord dat niet bestaat.",
  "clipboardRead.why.no-text": "het klembord bevat geen tekst.",
  "clipboardRead.why.too-large": "de tekst is groter dan 256 KB.",
  "clipboardRead.why.timed-out": "niemand antwoordde binnen 30 seconden.",
  "clipboardRead.why.program-gone": "het programma is geëindigd.",
  "clipboardRead.why.clipboard-changed": "het klembord is na de vraag veranderd.",
  "app.notice.noPaneToClose": "Er heeft geen paneel de focus, dus er is er geen om te sluiten.",
  "app.notice.noTabToClose": "Er is geen tab open, dus er is er geen om te sluiten.",
  "app.notice.nothingToReopen": "De laatste minuut is niets gesloten, dus er valt niets te heropenen.",
  "app.notice.noPaneForText": "Er heeft geen paneel de focus, dus de tekst kan nergens heen.",
  "app.notice.noShellForText":
    "Het paneel in focus heeft geen shell die dit venster kan bereiken, dus er is niets verstuurd.",
  "app.notice.notOneLine":
    "De opdracht is meer dan één regel, en een paneel voert elke regel uit die op een regeleinde eindigt, dus er is niets getypt en niets uitgevoerd.",
  "app.notice.controlCharacter":
    "De tekst bevat een besturingsteken, dat een shell als toetsaanslag leest en waarvan sommige de regel uitvoeren, dus er is niets getypt en niets uitgevoerd.",
  "app.notice.completionDoesNotExtend":
    "Deze aanvulling begint niet met het woord bij de prompt, dus haar typen zou betekenen dat dat woord eerst gewist wordt, en wat Backspace wist bepalen de toetskoppelingen van je shell, die Tervin niet kan zien. Er is niets getypt en niets uitgevoerd.",
  "app.notice.dropNoShell":
    "Het paneel waarop de bestanden zijn losgelaten heeft geen shell die dit venster kan bereiken, dus er is niets getypt.",
  "app.notice.storedCommandNoShell":
    "Het paneel waarin deze opdracht is teruggezet heeft geen shell die dit venster kan bereiken, dus ze is niet getypt.",
  "app.toast.storedCommand":
    "“{title}” heeft een opdracht klaarstaan. Typen zet haar bij de prompt van het paneel. Er wordt geen Return meegestuurd; de toetskoppelingen van je shell gelden. De opdracht: {command}",
  "app.toast.storedCommand.type": "Typen",
  "app.toast.resumeAgent":
    "Voordat Tervin herstartte is in “{title}” een sessie van Claude Code gezien. Typen zet de opdracht die haar voortzet bij de prompt van het paneel. Er wordt geen Return meegestuurd; de toetskoppelingen van je shell gelden. Haar uitvoeren kan tokens kosten. De opdracht: {command}",
  "app.toast.heldCommand":
    "“{title}” is geopend met een opdracht die een agent kan starten, dus Tervin startte haar niet uit zichzelf. Typen zet haar bij de prompt van het paneel. Er wordt geen Return meegestuurd; de toetskoppelingen van je shell gelden. Haar uitvoeren kan tokens kosten. De opdracht: {command}",
  "app.notice.noThreadToInterrupt": "Er is geen Thread gekozen, dus er is geen beurt om te onderbreken.",
  "app.notice.noPaneToClear": "Er heeft geen paneel de focus, dus er is geen terminal om te wissen.",
  "app.notice.directoryGone": "{gone} is er niet, dus deze shell startte in {root}.",
  "app.notice.noPaneWaiting": "Geen ander paneel wacht op jou.",
  "app.notice.nothingToArrange": "Niets te ordenen: deze tab heeft één paneel.",
  "app.notice.programNotification": "Een programma in een paneel: {text}",
  "app.notice.programNotificationEmpty": "Een programma in een paneel stuurde een melding.",
  "app.notice.ctlActed": "{actor} deed {verb} via externe besturing.",
  "app.notice.ctlSplitRefused":
    "Er is geen paneel geopend: {actor} vroeg om {verb} in een tab die tmux ordent. Die splitst tmux zelf.",
  "app.notice.ctlCloseRefused":
    "Er is niets gesloten: {actor} vroeg om {verb}, en er begon iets te lopen of de tab veranderde nadat Tervin keek.",
  "app.notice.noPaneToSelect": "Er heeft geen paneel de focus, dus er is geen terminal om in te selecteren.",
  "app.notice.noPaneForBlocks":
    "Er heeft geen paneel de focus, dus er zijn geen opdrachtgrenzen om tussen te bewegen.",
  "app.notice.noBlockBoundaries":
    "In dit paneel zijn nog geen opdrachtgrenzen vastgelegd, dus er is niets om tussen te bewegen.",
  "menu.label": "Programmamenu",
  "menu.title":
    "Tervin: deze build, en waar de instellingen, het toetsenbord, het log en de documentatie zijn.",
  "menu.heading": "Tervin",
  "menu.newer": "Tervin {latest} is gepubliceerd",
  "menu.settings": "Instellingen",
  "menu.settings.title": "Opent Instellingen over het onderdeel waar je bent.",
  "menu.keyboard": "Sneltoetsen",
  "welcome.close": "Begrepen",
  "menu.keyboard.title": "Opent het overzicht van het toetsenbord: elke koppeling, zoals ze nu is.",
  "menu.log": "Debuglog",
  "menu.log.title":
    "Opent Diagnose: de regels die dit venster in het geheugen bewaarde. De gebeurtenissen zelf staan op schijf.",
  "menu.docs": "Documentatie",
  "menu.releases": "Versienotities",
  "menu.issues": "Een probleem melden",
  "menu.external.title": "Opent {url} in je browser, of in het programma dat je daarvoor koos.",
  "menu.external.none": "Deze build heeft geen opener, dus een link kan niet aan je browser gegeven worden.",
  "inspector.label": "Contextinspecteur",
  "inspector.noThread": "Geen Thread",
  "inspector.tierUnknown": "Niveau onbekend",
  "inspector.pin.unpinHeld":
    "De Thread in focus weer volgen. De vraag die hierheen verplaatst is houdt deze Thread in beeld tot ze beantwoord is.",
  "inspector.pin.unpin": "De Thread in focus weer volgen",
  "inspector.pin.pinHeld":
    "Deze Thread in de inspecteur houden nadat de vraag die hierheen verplaatst is beantwoord is",
  "inspector.pin.pin": "Deze Thread in de inspecteur houden terwijl de focus verspringt",
  "inspector.pin.on": "Losmaken",
  "inspector.pin.off": "Vastzetten",
  "inspector.close": "De inspecteur sluiten",
  "graph.inspector.close": "De inspecteur sluiten",
  "inspector.close.label": "Sluiten",
  "inspector.risk": "risico {level}",
  "inspector.observed": "waargenomen",
  "inspector.observed.why":
    "Tervin deelde deze actie in en legde haar vast, en kan de hele Thread stoppen, maar hier Weigeren kiezen voorkomt deze ene actie niet.",
  "inspector.deny": "Weigeren",
  "inspector.approve": "Eén keer goedkeuren",
  "inspector.acknowledge": "Gezien",
  "inspector.deciding": "Je beslissing wordt vastgelegd…",
  "approval.deciding": "Je beslissing wordt vastgelegd…",
  "inspector.allDecisions": "Alle beslissingen",
  "inspector.allDecisions.why":
    "Het volledige verzoek: een opdracht die je kunt bewerken en de ruimere bereiken.",
  "inspector.activity": "Activiteit",
  "inspector.changedFiles": "Gewijzigde bestanden",
  "inspector.noGitStatus": "Geen git-status.",
  "inspector.noChanges": "Alles is gecommit.",
  "inspector.openFile": "{path} openen in Review",
  "inspector.openDirectory": "Alles onder {path} wat git niet volgt, in Review",
  "inspector.moreFiles": "nog {n} in Review",
  "inspector.allFiles": "Elk gewijzigd bestand, met zijn diff",
  "inspector.state.waitingForPermission":
    "Wacht op toestemming. Tervin heeft geen verzoek voor deze Thread, dus dit paneel kan de vraag niet tonen.",
  "inspector.state.awaitingInput":
    "De agent stelde een vraag. Je beantwoordt haar in het berichtveld op Agents.",
  "inspector.state.reviewRequired": "Klaar, en wacht op een review van wat er gewijzigd is.",
  "inspector.state.completed": "Klaar. Niets wacht op jou.",
  "inspector.state.failed": "Mislukt. De tijdlijn op Agents noemt de reden.",
  "inspector.state.interrupted": "Gestopt. Niets wacht op jou.",
  "inspector.state.disconnected": "Tervin is niet meer met deze sessie verbonden. Niets wacht op jou.",
  "inspector.state.unknown": "Tervin heeft niets van deze Thread gehoord.",
  "inspector.state.idle": "In rust. Niets wacht op jou.",
  "inspector.state.derived": "{label}. Niets wacht op jou.",
  "inspector.block.label": "Block",
  "inspector.block.note": "Notitie",
  "inspector.block.clear": "Wissen",
  "inspector.block.clear.why": "Dit Block niet meer tonen. Het paneel gaat terug naar de Thread in focus.",
  "inspector.block.output": "Uitvoer",
  "inspector.block.reading": "Het opgeslagen voorbeeld, terwijl de volledige uitvoer gelezen wordt.",
  "inspector.block.full": "De hele uitvoer, zoals ze opgeslagen is toen de opdracht eindigde.",
  "inspector.block.unreadable":
    "De volledige uitvoer kon niet gelezen worden: {reason}. Hierboven staat het opgeslagen voorbeeld.",
  "inspector.block.empty": "Deze opdracht gaf geen uitvoer.",
  "workspace.header.at": ".tervin/ in {root}",
  "workspace.header.reading": ".tervin/ wordt gelezen…",
  "tasks.sequences.reading": ".tervin/ wordt gelezen…",
  "workspace.close": "Sluiten",
  "workspace.member.workflow": "Workflow",
  "workspace.member.notebook": "Notebook",
  "workspace.member.layout": "Startconfiguratie",
  "workspace.member.triggers": "Triggers",
  "workspace.member.sidecars": "Sidecars",
  "workspace.member.routing": "Routeringsregels",
  "workspace.member.policy": "Regels voor Tervin Rules",
  "workspace.policy.rules": "{n, plural, one {# regel} other {# regels}}",
  "settings.routing.rules": "{n, plural, one {# regel} other {# regels}}",
  "settings.section.sidecars":
    "Programma's die .tervin/sidecars.toml van dit project Tervin vraagt draaiend te houden.",
  "settings.section.extensions":
    "Paletten, workflows, bewaarde opdrachten en programma's die je uit een map of vanaf een git-adres installeerde.",
  "extensions.about":
    "Een extensie is een map met bestanden die Tervin kopieert en voor je bewaart, welk project er ook open is. Een extensie kan ook een programma uitvoeren, dat alleen start als je op Starten drukt. Een workflow eruit start je zelf, en elke stap gaat langs Tervin Rules.",
  "extensions.heading.installed": "Geïnstalleerd",
  "extensions.heading.notUsed": "Tervin gebruikt deze niet",
  "extensions.heading.add": "Een extensie toevoegen",
  "extensions.loading": "Er wordt gelezen welke extensies geïnstalleerd zijn.",
  "extensions.none": "Er zijn geen extensies geïnstalleerd.",
  "extensions.unread":
    "Tervin kon niet lezen welke extensies geïnstalleerd zijn, dus een lijst hier kan een oudere zijn.",
  "extensions.unread.again": "De lijst opnieuw lezen",
  "extensions.switch": "{id} gebruiken",
  "extensions.switchedOff": "{id} staat uit. Niets ervan wordt aangeboden of gestart.",
  "extensions.stillNotUsed": "{id} is niet in gebruik. {why}",
  "extensions.busy": "Tervin is nog bezig met wat je hiervoor drukte. Druk opnieuw als het klaar is.",
  "extensions.switchedOn": "{id} staat aan. Er is niets gestart.",
  "extensions.pick": "Uit een map installeren",
  "extensions.git.address": "Git-adres",
  "extensions.git.revision": "Commit, branch of tag",
  "extensions.git.pick": "Vanaf een git-adres installeren",
  "extensions.git.about":
    "Tervin neemt alleen contact op met dat adres als je op de knop drukt. Het stuurt geen inloggegevens. Voor een adres op github.com vraagt het ook api.github.com om het nummer van de repository, op eigenaar en naam, zodat een latere controle kan zien wanneer de naam bij een andere repository hoort. Het zoekt niet naar een nieuwere commit tot je op Controleren op een update drukt.",
  "extensions.git.reading": "{address} wordt gelezen",
  "extensions.fromUnknown": "Tervin heeft niet vastgelegd waar deze bestanden vandaan komen.",
  "extensions.fromSource": "Geïnstalleerd van {source}, {when}.",
  "extensions.update.check": "Controleren op een update",
  "extensions.update.check.label": "Controleren op een update van {id}",
  "extensions.update.revision": "Commit, branch of tag van {id}",
  "extensions.update.none": "{id}: geen bestand verschilt. De bestanden op {source} zijn die je al hebt.",
  "extensions.update.title": "{id} bijwerken van {was} naar {now}?",
  "extensions.update.take": "Bijwerken",
  "extensions.update.leave": "Laten zoals het is",
  "extensions.update.until":
    "Versie {version} blijft geïnstalleerd tot je op Bijwerken drukt. Tervin bewaart haar dan, zodat je ernaar terug kunt.",
  "extensions.update.untilSame":
    "Versie {version} blijft geïnstalleerd tot je op Bijwerken drukt. De bestanden zijn dezelfde, dus dat verandert waar ze volgens Tervin vandaan komen en bewaart niets om naar terug te gaan.",
  "extensions.update.untilProgram":
    "Het programma ervan blijft tot dan zoals het is. Bijwerken stopt het eerst, en start niets.",
  "extensions.update.anotherRepository":
    "Dit is een andere repository dan die waarvan je installeerde. Het nummer van GitHub ervoor was {was} en is nu {now}, dus behandel dit als een nieuwe uitgever: lees alles erin zoals je de eerste keer zou doen.",
  "extensions.update.elsewhere":
    "Deze bestanden komen niet van waar de geïnstalleerde vandaan komen. Die kwamen van {source}. Behandel dit als een nieuwe uitgever: lees alles erin zoals je de eerste keer zou doen.",
  "extensions.update.sameRepository": "Het nummer van GitHub voor de repository is nog steeds {now}.",
  "extensions.update.notKnown": "Of dit nog dezelfde uitgever is, is niet bekend.",
  "extensions.update.wider": "Ze zou bij meer kunnen dan de versie die je hebt:",
  "extensions.update.asks": "Ze vraagt Tervin nieuw om:",
  "extensions.update.off": "Je zette dit eerder uit, en het blijft uit.",
  "extensions.update.dropped": "Ze vraagt niet meer om:",
  "extensions.update.program.new": "Versie {version} had geen programma. Deze voert een programma uit:",
  "extensions.update.program.gone": "Ze voert geen programma meer uit. Dit was de opdracht ervan:",
  "extensions.update.program.was": "De opdracht ervan is veranderd. Ze was:",
  "extensions.update.program.now": "Ze zou worden:",
  "extensions.update.nothingNew": "Ze vraagt Tervin om niets nieuws, en de opdracht ervan is dezelfde.",
  "extensions.update.noFile": "Geen bestand verschilt van versie {version}.",
  "extensions.update.files":
    "{n, plural, one {# bestand verschilt} other {# bestanden verschillen}} van versie {version}.",
  "extensions.update.everything": "Alles in versie {version}",
  "extensions.update.differs": "Wat er verschilt van versie {version}",
  "extensions.update.added": "Nieuw bestand.",
  "extensions.update.gone": "Verwijderd.",
  "extensions.update.madeExecutable": "Kan nu als programma uitgevoerd worden.",
  "extensions.update.notExecutable": "Kan niet meer als programma uitgevoerd worden.",
  "extensions.update.sameBytes": "De inhoud is dezelfde.",
  "extensions.update.notText": "Geen tekst, dus Tervin kan niet tonen wat erin veranderde.",
  "extensions.update.tooLong": "Niet getoond: dit verschil is groter dan wat Tervin op één pagina tekent.",
  "extensions.update.notCompared": "Niet getoond: Tervin kon de tekst niet vergelijken.",
  "extensions.update.failed": "Tervin kon de tekst van de bestanden niet vergelijken. {why}",
  "extensions.update.hash.was": "SHA-256 voorheen: {hash}",
  "extensions.update.hash.now": "SHA-256 nu: {hash}",
  "extensions.previous": "Tervin bewaart de versie voor deze, {version}, van {source}. SHA-256 {digest}.",
  "extensions.previous.back": "Terug naar {version}",
  "extensions.previous.back.label": "Terug naar versie {version} van {id}",
  "extensions.previous.done": "{id} is weer versie {version}. Er is niets gestart.",
  "extensions.source.git": "{address} op commit {commit}",
  "extensions.source.folder": "de map {folder}",
  "extensions.source.unknown": "een plaats die Tervin niet heeft vastgelegd",
  "extensions.dataOnly": "Alleen gegevens",
  "extensions.runsProgram": "Voert een programma uit",
  "extensions.kindUnknown": "Niet bekend of ze een programma uitvoert",
  "extensions.program.warning":
    "Voert een programma uit als jij. Tervin houdt niet tegen wat dat programma uit zichzelf doet.",
  "extensions.program.confined":
    "macOS houdt dit programma weg bij je bestanden en het netwerk. Tervin ging dat op deze Mac na toen het startte. Het programma kan zijn eigen map lezen en die van macOS, Xcode en Homebrew, en schrijven in een eigen map.",
  "extensions.program.confined.network":
    "Het kan het netwerk gebruiken, ook servers op deze Mac. macOS houdt het weg bij je bestanden.",
  "extensions.program.confined.unchecked":
    "Voert een programma uit dat macOS moet weghouden bij je bestanden en het netwerk. Tervin gaat dat op deze Mac na voordat het het programma start, en start het niet als de controle mislukt.",
  "extensions.program.confined.network.unchecked":
    "Voert een programma uit dat het netwerk kan gebruiken, ook servers op deze Mac, en dat macOS moet weghouden bij je bestanden. Tervin gaat dat op deze Mac na voordat het het programma start, en start het niet als de controle mislukt.",
  "extensions.program.network.asked": "Het vraagt om het netwerk te gebruiken, ook servers op deze Mac.",
  "extensions.program.starts":
    "Installeren start het niet. Je start het hier in Instellingen, en Tervin Rules beslist elke keer over deze opdracht. De extensie verwijderen stopt het, maar Tervin weet niet wat het elders schreef.",
  "extensions.program.asks": "Waar het Tervin om mag vragen:",
  "extensions.program.asksNothing": "Het vraagt Tervin om niets.",
  "extensions.program.switches":
    "Waar het Tervin om mag vragen. Wat je uitzet wordt vanaf de volgende aanroep geweigerd. Een schakelaar verandert niet wat het programma uit zichzelf doet.",
  "extensions.program.switch": "{ask}, voor {id}",
  "extensions.program.reason": "De reden van de maker:",
  "extensions.program.start.label": "Het programma van {id} starten",
  "extensions.program.stop.label": "Het programma van {id} stoppen",
  "extensions.program.log.label": "Log van {id}",
  "extensions.program.loading": "Er wordt gelezen hoe het met het programma staat.",
  "extensions.program.unread": "Tervin kon niet lezen hoe het met het programma staat: {why}",
  "extensions.executable": "Kan als programma uitgevoerd worden",
  "extensions.summary":
    "{palettes, plural, one {# palet} other {# paletten}}, {workflows, plural, one {# workflow} other {# workflows}}, {commands, plural, one {# bewaarde opdracht} other {# bewaarde opdrachten}}.",
  "extensions.notUsed": "Niet in gebruik.",
  "extensions.again": "De bestanden lezen",
  "extensions.again.label": "De bestanden van {id} opnieuw lezen",
  "extensions.remove": "Verwijderen",
  "extensions.remove.label": "{id} verwijderen",
  "extensions.installed": "{id} is geïnstalleerd.",
  "extensions.removed":
    "{id} is verwijderd. Tervin wiste zijn kopie, de oudere versie als het die bewaarde, en een eigen map die het ervoor gemaakt had, en verder niets.",
  "extensions.bytes": "{n, plural, one {# byte} other {# bytes}}",
  "extensions.adds.manifest": "Noemt de extensie.",
  "extensions.adds.program": "Het programma dat ze uitvoert.",
  "extensions.adds.palette": "Terminalpalet:",
  "extensions.adds.workflow":
    "{n, plural, one {Workflow met # opdracht:} other {Workflow met # opdrachten:}}",
  "extensions.adds.commands": "{n, plural, one {# bewaarde opdracht.} other {# bewaarde opdrachten.}}",
  "extensions.adds.nothing": "Voegt niets toe. Het wordt met de rest gekopieerd.",
  "extensions.sheet.title": "{id} {version} installeren?",
  "extensions.sheet.adds": "Wat ze toevoegt",
  "extensions.sheet.program": "Het programma ervan",
  "extensions.sheet.noProgram": "Het manifest ervan noemt geen programma.",
  "extensions.sheet.files": "De bestanden ervan",
  "extensions.sheet.off": "Je zette {id} uit. Ze blijft uit tot je haar aanzet.",
  "extensions.file.hash": "SHA-256 {hash}",
  "extensions.sheet.what":
    "{n, plural, one {Dit is het # bestand} other {Dit zijn alle # bestanden}} in de map. Tervin kopieert ze, en niemand heeft ze voor je nagekeken. Verandert een van de kopieën later, dan gebruikt Tervin de extensie niet meer en vraagt het je opnieuw.",
  "extensions.sheet.from": "Van {address} op commit {commit}.",
  "extensions.sheet.whatGit":
    "{n, plural, one {Dit is het # bestand} other {Dit zijn alle # bestanden}} op die commit. Tervin kopieert ze, en niemand heeft ze voor je nagekeken. Verandert een van de kopieën later, dan gebruikt Tervin de extensie niet meer en vraagt het je opnieuw.",
  "extensions.sheet.replaces":
    "Je hebt {id} al, en die kopie is niet in gebruik, dus Tervin vergelijkt deze bestanden er niet mee. Deze installeren vervangt haar.",
  "extensions.sheet.digest":
    "SHA-256 over elke naam, elke byte en welke bestanden uitgevoerd kunnen worden: {digest}",
  "extensions.sheet.install": "Installeren",
  "extensions.sheet.cancel": "Annuleren",
  "extensions.sheet.listed":
    "Staat in de catalogus op {address}. De bestanden kloppen met de hashes van de catalogus. Niemand heeft de code voor je nagekeken.",
  "extensions.revoked":
    "De catalogus op {by} heeft deze bestanden ingetrokken, zoals Tervin die las op {when}. De reden die ze geeft:",
  "extensions.revoked.on": "Je zette haar weer aan.",
  "extensions.turnOn": "Weer aanzetten",
  "extensions.turnOn.label": "{id} weer aanzetten",
  "extensions.turnedOn":
    "{id} staat weer aan. Een nieuwe reden van een catalogus zet haar weer uit. Het programma ervan, als ze er een heeft, is niet gestart.",
  "catalogues.title": "Catalogi",
  "catalogues.about":
    "Een catalogus is een ondertekende lijst van extensies die iemand bijhoudt in een openbare git-repository. Tervin levert er geen mee. Het neemt alleen contact op met een adres als je hier op een knop drukt, dus wat een catalogus intrekt bereikt je pas als je haar opnieuw leest.",
  "catalogues.loading": "Er wordt gelezen welke catalogi je toevoegde.",
  "catalogues.none": "Er staat geen catalogus in de lijst.",
  "catalogues.unread": "Tervin kon niet lezen welke catalogi je toevoegde.",
  "catalogues.address": "Adres van de catalogus",
  "catalogues.look": "Een catalogus lezen om haar toe te voegen",
  "catalogues.read": "Opnieuw lezen",
  "catalogues.read.label": "{address} opnieuw lezen",
  "catalogues.read.when":
    "Laatst gelezen op {when}. De lijst is nummer {number}, met {n, plural, one {# extensie} other {# extensies}}.",
  "catalogues.stopped": "De leesactie op {when} is gestopt, en wat eerder gelezen is blijft bewaard.",
  "catalogues.key": "Ondertekend met {key}",
  "catalogues.search": "Zoeken in namen en beschrijvingen",
  "catalogues.listed":
    "In de lijst staan is niet nagekeken zijn: een catalogus zegt waar de bestanden van een extensie staan, en niemand heeft de code voor je nagekeken. De lijst zegt niet wat een programma uitvoert; de pagina die je voor een installatie ziet zegt dat wel.",
  "catalogues.found": "{n, plural, one {# extensie.} other {# extensies.}}",
  "catalogues.found.first": "De eerste {n} zijn getekend.",
  "catalogues.more": "Nog {n} tekenen",
  "catalogues.entry.from": "Van {repository}, genoemd door {address}",
  "catalogues.install": "Installeren",
  "catalogues.install.label": "{id} {version} van {address} installeren",
  "catalogues.sheet.title": "Deze catalogus toevoegen?",
  "catalogues.sheet.key": "De lijst is ondertekend met de sleutel met deze vingerafdruk:",
  "catalogues.sheet.means":
    "Vergelijk hem met de vingerafdruk die de beheerder ergens anders publiceert. Tervin weet niet van wie de sleutel is. Vanaf nu stopt het een leesactie die een andere sleutel vindt.",
  "catalogues.sheet.lists":
    "De lijst is nummer {number}, met {n, plural, one {# extensie} other {# extensies}}.",
  "catalogues.sheet.add": "Toevoegen",
  "extensions.from": "van {id}",
  "extensions.planChanged":
    "De bestanden van {id} zijn veranderd nadat deze regels getoond werden. Er is niets uitgevoerd. Dit zijn de regels nu.",
  "extensions.notice":
    "De extensie {id} is niet in gebruik. {why} Instellingen, Geavanceerd, Extensies toont haar.",
  "sidecars.unread": "Tervin kon de sidecars van dit project niet lezen: {why}",
  "sidecars.none": "{project} noemt geen sidecars.",
  "sidecars.held":
    "Tervin Rules vroeg over het starten van {name}. Beantwoord het in het goedkeuringsvenster.",
  "sidecars.cwd": "Loopt in {cwd}",
  "sidecars.file": "{path}, een bestand in deze repository, SHA-256 {sha}…",
  "sidecars.start": "Starten",
  "sidecars.stop": "Stoppen",
  "sidecars.log": "Log",
  "sidecars.log.whose": "De eigen woorden van {name}, zoals het ze afdrukte:",
  "sidecars.log.none": "Tervin heeft het niet gestart.",
  "contributions.title": "Van sidecars",
  "contributions.none": "Geen sidecar heeft iets bijgedragen.",
  "contributions.from": "Van sidecar {name}",
  "contributions.badge": "Van sidecar {name}, over {target}",
  "contributions.extension.title": "Wat ze toont",
  "contributions.extension.from": "Van de extensie {name}",
  "contributions.extension.badge": "Van de extensie {name}, over {target}",
  "contributions.said": "{from}: {text}",
  "contributions.said.warn": "{from}, als waarschuwing: {text}",
  "contributions.more": "nog {n} in Instellingen, Sidecars",
  "contributions.answer": "De vraag van {name} beantwoorden: {title}",
  "form.asks": "{name} vraagt",
  "form.no_password": "Typ hier geen wachtwoord. Dit gaat naar {name}.",
  "form.send": "Naar {name} sturen",
  "form.decline": "Afslaan",
  "form.choose": "Niet gekozen",
  "form.required": "{label} heeft een antwoord nodig voordat dit verstuurd kan worden.",
  "form.requiredMark": "(heeft een antwoord nodig)",
  "form.whole": "{label} neemt een geheel getal.",
  "form.number": "{label} neemt een getal.",
  "workspace.entry.panes": " · {n, plural, one {# paneel} other {# panelen}}",
  "workspace.tag.notRunning": "loopt niet",
  "workspace.tag.notRunning.why": "Deze trigger loopt niet, dus hij vindt niets.",
  "workspace.tag.offInFile.why": "Het gecommitte bestand zette deze trigger uit. Hij vindt niets.",
  "workspace.tag.outputAttached": "uitvoer als bijlage",
  "workspace.tag.outputAttached.why":
    "Deze trigger vraagt om de uitvoer van de opdracht met de treffer met die prompt mee te sturen.",
  "workspace.tag.noOutputAttached": "geen uitvoer als bijlage",
  "workspace.tag.noOutputAttached.why":
    "Hij vroeg niet om de uitvoer van de gevonden opdracht bij te voegen, en die actie doet niets zonder.",
  "workspace.tag.enabled": "ingeschakeld",
  "workspace.tag.enabled.why": "Gedekt door het antwoord dat hieronder is vastgelegd.",
  "workspace.tag.notEnabled": "niet ingeschakeld",
  "workspace.tag.notEnabled.why":
    "Tervin vond dit en heeft niet te horen gekregen dat het gebruikt mag worden. De trigger vindt nog steeds; deze actie gebeurt niet.",
  "workspace.tag.found.why":
    "Tervin vond dit bestand en heeft niet te horen gekregen dat het gebruikt mag worden.",
  "workspace.tag.matchingNow": "let nu op uitvoer",
  "workspace.tag.matchingNow.why":
    "Klaargemaakt toen het project openging en let op de uitvoer van dit project. Wat het antwoord hieronder beslist geldt per actie.",
  "workspace.tag.unreadable": "kon niet gelezen worden",
  "workspace.tag.unreadable.why":
    "Tervin kon dit bestand niet lezen, dus er is hier niets om in te schakelen.",
  "workspace.action.runs": "Voert uit",
  "workspace.action.startsThread": "Start een Thread",
  "workspace.action.highlight": "Markeert de regel",
  "workspace.action.notify": "Zegt het",
  "workspace.action.capture": "Zet het op het Block",
  "workspace.active.highlight":
    "Niet uitgevoerd: niets in deze build markeert een regel in een paneel. Het teken dat een treffer achterlaat is de notitie op het Block.",
  "workspace.active.notify":
    "Al actief: één regel in je strook met meldingen, met de naam van deze trigger uit dit bestand. Het voert niets uit en verstuurt niets.",
  "workspace.active.capture": "Al actief: dit voert niets uit en verstuurt niets.",
  "workspace.reach.notebook.prose": "Alleen tekst: dit notebook bevat geen cellen met opdrachten.",
  "workspace.reach.notebook.cells":
    "Cellen met opdrachten, één tegelijk uitgevoerd vanuit het paneel Notebooks.",
  "workspace.reach.savedCommands":
    "Hier genoemd, en niet overgenomen: Bewaarde opdrachten biedt de opdrachten die je op deze machine bewaarde. Inschakelen voegt deze er niet aan toe.",
  "workspace.reach.layout":
    "Alleen vanaf hier geopend, via Bekijken: dat toont de map en opdracht van elk paneel, en laat alles weg wat het bestand noemt om uit te voeren, voordat er iets opent, en er opent niets tot je daar op Openen drukt. Het lezen vraagt dat deze map is ingeschakeld. Verbindingen → Startconfiguraties biedt alleen die op deze machine bewaard zijn.",
  "workspace.layout.review": "Bekijken",
  "workspace.reach.sidecars":
    "Programma's die dit project Tervin vraagt draaiend te houden. Inschakelen start er geen: elk start alleen als je in Instellingen, Geavanceerd, Sidecars op Starten drukt, met externe besturing aan, en de opdrachtregel ervan gaat nog steeds naar Tervin Rules. Wat een sidecar over het netwerk stuurt is van hemzelf, en Tervin houdt dat niet in de gaten.",
  "workspace.reach.routing":
    "Regels die voorstellen naar welke agent een Task gaat. Inschakelen laat de regels die aan staan de agent kiezen voor die van jou, onder je eigen profielen; een regel noemt een runtime en verder niets, en voert niets uit.",
  "workspace.reach.policy":
    "Niet gedekt door deze map in te schakelen. Instellingen, Goedkeuringen zegt welke van deze regels van kracht zijn, en daar keur je een regel goed die toestaat.",
  "workspace.reach.policy.allows":
    "{n, plural, one {# ervan staat toe, en is} other {# ervan staan toe, en zijn}} alleen van kracht zolang je daar de exacte bytes van dit bestand hebt goedgekeurd.",
  "workspace.routing.keywords": "als de Task zegt",
  "workspace.routing.categories": "of voor de categorie",
  "workspace.routing.off.why": "Het gecommitte bestand zette deze regel uit. Hij kiest niets.",
  "workspace.routing.always": "nooit uit zichzelf: geen trefwoord of categorie",
  "workspace.decision.rules": "{lines} en {n, plural, one {# routeringsregel} other {# routeringsregels}}",
  "workspace.reach.triggers":
    "Deze letten nu op de uitvoer van dit project. Inschakelen dekt alleen de twee acties die het paneel verlaten: een opdracht uitvoeren, en een Thread starten met de uitvoer van de gevonden opdracht als bijlage. Een opdracht die een trigger uitvoert gaat nog steeds naar Tervin Rules, zoals een die je typte.",
  "workspace.stale":
    "Deze bestanden zijn veranderd sinds je ze op {when} inschakelde, dus dat antwoord dekt niet meer wat hierboven staat. Niets hiervan loopt of start tot het opnieuw gelezen is.",
  "workspace.stale.matching":
    " {n, plural, one {De # trigger erin let} other {De # triggers erin letten}} nog steeds op de uitvoer van dit project, wat niets uitvoert.",
  "workspace.unattended.lead": "Wat inschakelen zonder jou start: ",
  "workspace.unattended.runs":
    "{n, plural, one {# opdracht} other {# opdrachten}} die een trigger hier uitvoert",
  "workspace.unattended.threads": "{n, plural, one {# Thread} other {# Threads}} die een trigger hier start",
  "workspace.unattended.and": ", en ",
  "workspace.unattended.rules":
    ". Een trigger gaat af als een patroon past bij de uitvoer van dit project, zonder dat er iemand bij is. Een opdracht die hij uitvoert wordt aan Tervin Rules voorgelegd zoals elke andere: die houden tegen wat een regel noemt en wat de classificatie riskant noemt, en laten de rest toe zonder te vragen.",
  "workspace.unattended.output":
    " Een Thread die ook vraagt om de uitvoer van de gevonden opdracht bij te voegen stuurt die uitvoer naar de agent die hem uitvoert; dat is het enige in deze map dat deze machine verlaat.",
  "workspace.decision.lines": "{n, plural, one {deze # opdrachtregel} other {deze # opdrachtregels}}",
  "workspace.decision.above": "wat hierboven staat",
  "workspace.decision.notPolicy": "{lines}, niet policy.yaml",
  "workspace.decision.given":
    "Ingeschakeld op {when}, voor precies {lines}. Elke wijziging eraan vraagt opnieuw.",
  "workspace.decision.pending":
    "Inschakelen legt vast dat je {lines} gelezen hebt. Een workflow, een notebookcel en een startconfiguratie start je nog steeds met de hand, en elke stap ervan gaat naar Tervin Rules; een wijziging in een van deze bestanden vraagt opnieuw in plaats van dit antwoord over te nemen.",
  "workspace.decision.withdraw": "Intrekken",
  "workspace.decision.enable": "Voor dit project inschakelen",
  "keymap.scope.global": "Overal",
  "keymap.scope.global.hint":
    "Van kracht waar het toetsenbord ook is, ook in een paneel. Een toetscombinatie hier bereikt de terminal nooit.",
  "keymap.scope.terminal": "In een terminalpaneel",
  "keymap.scope.terminal.hint":
    "Gaat voor de globale koppelingen zolang een paneel de focus heeft, dus een koppeling hier dekt een gelijke globale af in plaats van ermee te botsen.",
  "keymap.scope.overlay": "Zolang er een venster overheen open is",
  "keymap.scope.overlay.hint":
    "Het palet, zoeken, Instellingen en de rest. Die houden het toetsenbord al vast, dus Escape is hier een koppeling en een losse letter nog steeds niet.",
  "keymap.scope.composer": "In het berichtveld van een agent",
  "keymap.scope.composer.hint": "Het vak voor de prompt op Agents.",
  "keymap.scope.approval": "In een paneel dat een goedkeuring tekent",
  "keymap.scope.approval.hint":
    "Een paneel waarvan de agent wacht op een verzoek dat Tervin nog kan tegenhouden. De toetsen van de terminal werken hier ook. Alleen een weigering is gekoppeld: toestaan vraagt een druk op de kaart.",
  "keymap.none.searchNext":
    "Niets voert het uit. Langs treffers stappen bestaat alleen in het zoekvenster, op Enter en ⇧Enter.",
  "keymap.none.searchPrev": "Niets voert het uit. ⇧Enter gaat achteruit in het zoekvenster.",
  "keymap.none.agentMode":
    "Niets voert het uit, en er is geen agentmodus om te doorlopen: een Thread loopt onder een agentprofiel, dat ⇧⌘P opent.",
  "keymap.component.composerSend":
    "Afgehandeld door het berichtveld van de Thread zelf; hier opnieuw koppelen verplaatst het niet. ⌘⏎ en ⌃⏎ versturen allebei.",
  "keymap.component.agentInterrupt":
    "Afgehandeld door het berichtveld van de Thread zelf; hier opnieuw koppelen verplaatst het niet. Escape onderbreekt de beurt alleen in de gewone bewerkmodus van de prompt, en alleen waar de runtime zegt dat een beurt onderbroken kan worden; in de modi vim en emacs doet ⌘. dat.",
  "keymap.component.composerRoute":
    "Afgehandeld door het berichtveld van de Thread zelf; hier opnieuw koppelen verplaatst het niet. ⌘I en ⌃I wisselen allebei de route, en de keuze Agent | Terminal op het berichtveld is dezelfde schakelaar met een klik.",
  "keymap.sendText.empty": "Er is niets om te sturen. Schrijf de tekst, met de escapes erbij.",
  "keymap.sendText.controlChar":
    "De tekst bevat een letterlijk besturingsteken, dat het label van de koppeling niet kan tonen. Schrijf het als \\r, \\n, \\t of \\xHH.",
  "keymap.tabGoto.hint": "De plaats van de tab op de balk, geteld vanaf 1.",
  "keymap.tabGoto.refusal": "Het argument is de plaats van een tab: een geheel getal, geteld vanaf 1.",
  "keymap.hotkey.modifierOnly":
    "Dat is een losse wijzigtoets, en dat is het begin van een toetscombinatie en niet een hele.",
  "keymap.hotkey.noModifier":
    "Een globale sneltoets zonder wijzigtoets houdt het besturingssysteem vast voor elk programma, dus de toets zou niet meer bereiken waar je in typt. {advice}",
  "keymap.hotkey.unnameable":
    "Tervin kan die toets niet aan het besturingssysteem noemen. Gebruik een letter, een cijfer, een functietoets, een pijl of een leesteken.",
  "keymap.advice.apple": "Voeg Command, Control of Option toe.",
  "keymap.advice.other": "Voeg Control of Alt toe.",
  "keymap.terminal.tab": "Tab vult in zsh en fish een woord aan.",
  "keymap.terminal.escape": "Escape is een toets waar vim en readline op rekenen.",
  "keymap.terminal.enter": "Enter voert de opdracht uit.",
  "keymap.terminal.backspace": "Backspace bewerkt de opdrachtregel.",
  "disclosure.note.guided": "Eén zin in gewone taal onder een opdracht, en geen tweede.",
  "disclosure.note.standard": "De standaard. Uitleg waar een onderdeel die te geven heeft.",
  "disclosure.note.expert":
    "Geen uitleg, en geen bevestiging die niets met veiligheid te maken heeft. Bevestigingen voor de veiligheid blijven: geen niveau in Tervin haalt er een weg.",
  "disclosure.readsToday":
    "Eén onderdeel leest het niveau: bij Begeleid draagt een Block één zin onder de opdracht waar de classificatie van Tervin er een heeft, en geen waar ze er geen heeft. Verder verandert er nog niets. Expert haalt geen tekst weg, en geen niveau haalt een bevestiging voor de veiligheid weg.",
  "ledger.unread":
    "De Ledger kon niet gelezen worden: dit venster kon het niet vragen, wat niets zegt over wat er is uitgevoerd. {detail}",
  "ledger.reading": "De Ledger wordt gelezen…",
  "usage.gates.reading": "De Ledger wordt gelezen…",
  "ledger.actor.you": "Jij, bij een prompt op deze machine.",
  "ledger.actor.agent": "Een beurt van een agent. De runtime noemde zich {id}.",
  "ledger.actor.trigger": "Een trigger die jij instelde, met de naam {name}.",
  "ledger.actor.external":
    "Iets buiten Tervin dat zich {tool} noemde. Een socket kan niet bewijzen wie ermee verbond.",
  "ledger.actor.sidecar":
    "De sidecar {name} uit de .tervin/ van dit project, die Tervin startte: het verzoek droeg de nonce die Tervin hem gaf. Een proces dat als jij loopt en de omgeving van de sidecar las, zou dezelfde nonce hebben.",
  "ledger.actor.extension":
    "Het programma van de extensie {id}, dat jij liet starten. Tervin Rules besliste daarover, en Tervin houdt niet tegen wat het programma uit zichzelf doet.",
  "ledger.actor.unresolved":
    "Tervin kon niet zien wie dit uitvoerde. Het liep in een paneel dat voor een Thread geopend is, en er is geen opdracht van een agent bij gevonden die Tervin zag.",
  "ledger.actor.unreadable":
    "Een uitvoerder die deze build niet kan lezen. Wie dit uitvoerde is hier niet bekend.",
  "ledger.gate.unreadable":
    "Een gate die deze build niet kan lezen. Niets hier zegt of hij dit had kunnen tegenhouden.",
  "ledger.gate.held": "Tervin hield dit vast voordat het liep en wachtte op een antwoord.",
  "ledger.gate.observed": "Tervin zag dit en kon het niet tegenhouden. Het is vastgelegd, niet goedgekeurd.",
  "ledger.gate.ungated":
    "Geen regel vroeg hierover, dus niets hield het vast. Dat is niet hetzelfde als toestaan.",
  "ledger.column.stoppable": "Of Tervin dit vasthield voordat het liep, of het alleen voorbij zag komen.",
  "ledger.when.unrecorded": "Tervin legde niet vast wanneer dit begon.",
  "ledger.filter.notYou": "Agents, triggers en alles buiten Tervin.",
  "ledger.filter.couldntStop": "Tervin zag deze voorbijkomen en had ze niet kunnen voorkomen.",
  "ledger.filter.stopped": "Geweigerd voordat het liep, of halverwege gestopt.",
  "ledger.controls.label": "De Ledger inperken",
  "ledger.search.label": "De Ledger inperken op tekst",
  "ledger.search.placeholder": "inperken op opdracht, uitvoerder of map",
  "ledger.count": "{shown} van {loaded} getoond · nieuwste eerst",
  "ledger.count.paged":
    "{shown} van {loaded} getoond · nieuwste eerst · de nieuwste {limit}, zo ver als deze lijst reikt",
  "ledger.thread.open": "Thread",
  "ledger.thread.why":
    "Open wat Tervin vastlegde van de agentsessie waar deze run onder hoort: de prompts, wat ze wijzigde en wat er geweigerd is.",
  "ledger.thread.gone":
    "Die Thread staat niet meer in deze werkruimte. De bewaartermijn ruimt agentgeschiedenis op, en een rij in de Ledger overleeft wat ze noemt.",
  "ledger.back": "Terug naar de Ledger",
  "ledger.seal.check": "Het zegel controleren",
  "ledger.seal.checking": "Controleren…",
  "ledger.seal.export": "De Ledger exporteren",
  "ledger.seal.exportRefused":
    "Er is geen manier om de hele Ledger te exporteren; één trace is te kopiëren in Runs, als Markdown of als een in-toto-verklaring zonder handtekening.",
  "ledger.seal.state.checking": "zegel wordt gecontroleerd",
  "ledger.seal.detail.checking": "elke rij wordt nagelopen",
  "ledger.seal.why.checking": "Er is niets nagegaan tot de controle klaar is.",
  "ledger.seal.state.unchecked": "zegel niet gecontroleerd",
  "ledger.seal.detail.unchecked": "niets heeft het nagelopen",
  "ledger.seal.why.unchecked":
    "In dit venster heeft niets dit bestand nagegaan. Een zegel dat niet gecontroleerd is, is niet een zegel dat klopt.",
  "ledger.seal.state.intact": "zegel gecontroleerd",
  "ledger.seal.detail.empty": "de Ledger is leeg",
  "ledger.seal.detail.walked": "{n, plural, one {# rij nagelopen} other {# rijen nagelopen}}",
  "ledger.seal.why.intact": "Het zegel van elke rij klopt met de rij ervoor.",
  "ledger.seal.state.broken": "zegel verbroken",
  "ledger.seal.detail.broken": "rij {seq} klopt niet",
  "ledger.seal.why.broken": "Eén rij past niet bij haar eigen zegel.",
  "ledger.seal.state.unsealable": "zegel niet te bepalen",
  "ledger.seal.detail.unsealable": "rij {seq} is niet te verzegelen",
  "ledger.seal.why.unsealable":
    "Eén rij bevat de byte waarmee het zegel velden scheidt, dus niets kan zeggen of ze veranderd is.",
  "ledger.seal.state.unreadable": "zegel niet te lezen",
  "ledger.seal.detail.unreadable": "rij {seq} is niet te lezen",
  "ledger.seal.why.unreadable":
    "Eén rij bevat een gate, uitkomst of uitvoerder die deze build niet kan lezen, dus haar zegel is hier niet te controleren.",
  "ledger.unreadable":
    "Rij {seq} is niet te lezen: {detail}. {n, plural, one {De # rij ervoor klopt.} other {De # rijen ervoor kloppen.}}",
  "ledger.seal.state.endMismatch": "einde klopt niet",
  "ledger.seal.detail.endMismatch": "de laatste rij is niet het vastgelegde einde",
  "ledger.seal.why.endMismatch":
    "Elke aanwezige rij klopt met de rij ervoor, en wat de Ledger over zijn laatste rij vastlegde ontbreekt of noemt een ander einde.",
  "ledger.endMismatch.empty": "Het einde klopt niet: {detail}.",
  "ledger.endMismatch":
    "Het einde klopt niet: {detail}. {n, plural, one {De # aanwezige rij klopt.} other {De # aanwezige rijen kloppen.}}",
  "ledger.intact.empty": "Er zijn geen rijen. Een lege Ledger is ongeschonden.",
  "ledger.intact.walked":
    "{n, plural, one {# run nagelopen. Haar zegel klopt.} other {Alle # runs nagelopen. Elk zegel klopt met de rij ervoor.}}",
  "ledger.row.seal": "Rij {seq}, zegel {hash}",
  "ledger.intact.head":
    "De laatste nagelopen rij is rij {seq}, zegel {hash}. Rijen die van het einde zijn afgeknipt, samen met wat de Ledger over zijn einde vastlegde, waren hier niet aan te zien.",
  "ledger.broken":
    "Rij {seq} klopt niet: {detail} {n, plural, one {De # rij ervoor klopt.} other {De # rijen ervoor kloppen.}}",
  "ledger.unsealable":
    "Rij {seq} is niet te verzegelen: {detail} {n, plural, one {De # rij ervoor klopt.} other {De # rijen ervoor kloppen.}}",
  "ledger.row.refusal": "{by}: {detail}",
  "ledger.row.refusal.why": "Wat het auditlog over deze weigering zegt. Het zegel dekt dat niet.",
  "ledger.nomatch.lead": "Geen run past daarbij.",
  "ledger.nomatch.way":
    "{n, plural, one {De ene rij die dit venster laadde is het niet.} other {Geen van de # rijen die dit venster laadde is het.}}",
  "ledger.nomatch.clear": "Zoekopdracht en filters wissen",
  "history.list.commands": "Geschiedenis",
  "history.list.prompts": "Prompts",
  "history.controls.label": "Geschiedenis doorzoeken en inperken",
  "history.count.noMatches": "Niets gevonden",
  "history.count.nothingCaptured": "Nog niets vastgelegd",
  "history.count.blocks": "{n, plural, one {# Block} other {# Blocks}}",
  "history.count.shownOf": "{shown} van {matched} Blocks",
  "history.count.running": "{n} bezig",
  "history.count.searches": "zoekt in de tekst van opdrachten, uitvoer en notities",
  "history.count.capped":
    "de nieuwste {n} treffers; de zoekopdracht stopt daar, dus er kunnen oudere achter zitten",
  "history.filter.all": "Alle",
  "history.filter.all.hint": "Elke opdracht die deze zoekopdracht gaf, zonder verder in te perken",
  "history.filter.failed": "Mislukt",
  "history.filter.failed.hint": "Alleen opdrachten die met iets anders dan nul eindigden of fouten gaven",
  "history.filter.slow": "Traag",
  "history.filter.slow.hint":
    "Alleen opdrachten van een seconde of langer; vanaf daar staat de duur op de rij niet meer in milliseconden",
  "history.filter.noted": "Met notitie",
  "history.filter.noted.hint": "Alleen opdrachten waar je een notitie bij schreef",
  "history.filter.bookmarked": "Met bladwijzer",
  "history.filter.bookmarked.hint": "De opdrachten die je met opzet bewaarde",
  "history.filter.thisProject": "Dit project",
  "history.filter.thisProject.hint": "Alleen opdrachten uit het project dat nu open is",
  "history.filter.tag": "Alleen Blocks met het label {name} tonen",
  "history.filter.host": "Host",
  "history.filter.host.hint":
    "Alleen opdrachten die op één machine zijn vastgelegd. Een Block waarvan de host nooit gemeld is staat als onbekend in de lijst en is hier niet te kiezen.",
  "history.filter.host.all": "Alle hosts",
  "history.search.placeholder": "Zoek in opdrachten, uitvoer en notities",
  "history.search.label": "Geschiedenis doorzoeken",
  "history.stat.blocks": "Blocks",
  "history.stat.failures": "Mislukt",
  "history.stat.withTests": "Met testresultaten",
  "history.stat.outputStored": "Opgeslagen uitvoer",
  "history.stat.truncated": "Afgekapt",
  "history.stat.truncated.hint":
    "De uitvoer was te groot om bij de rij te bewaren en is naar schijf geschreven. Een rij uitklappen haalt alles op.",
  "history.notes":
    "Notities worden ook doorzocht. Open een Block en schrijf er een, en de woorden die je koos vinden het later terug, ook als niets in de uitvoer ze bevat.",
  "history.about.show": "Tonen wat deze resultaten samen zijn",
  "history.about.hide": "Verbergen wat deze resultaten samen zijn",
  "history.group.today": "Vandaag",
  "history.group.yesterday": "Gisteren",
  "history.group.noProject": "geen project vastgelegd",
  "history.group.why":
    "Eén paneel, op één branch, op één dag. Een opdracht die ergens anders of na middernacht liep begint de volgende groep.",
  "history.view.commands": "Opdrachten",
  "history.view.commands.hint": "Elke opdracht die je uitvoerde, te doorzoeken op uitvoer",
  "history.view.prompts": "Prompts",
  "history.view.prompts.hint": "Alles wat je een agent vroeg, en wat hij antwoordde",
  "history.detail.narrow": "Het venster is te smal voor de inspecteur, dus een rij opent in de lijst.",
  "history.detail.closed": "De inspecteur is gesloten, dus een rij opent in de lijst.",
  "history.detail.request":
    "De inspecteur houdt een vraag om toestemming vast, dus een rij opent in de lijst.",
  "block.noCommand": "(geen opdracht vastgelegd)",
  "block.noExitStatus": "geen exitstatus gemeld",
  "block.noExitStatus.why": "De runtime meldde de uitkomst maar geen exitstatus",
  "block.truncated.shell": "uitvoer afgekapt bij de vastleglimiet",
  "block.truncated.agent": "alleen een fragment: een begrensd stuk van de runtime, niet het volledige log",
  "host.unknown": "een machine die Tervin niet kan noemen",
  "block.host.recorded": "Vastgelegd op {host}",
  "block.host.unknown":
    "Voor dit Block is geen host vastgelegd. Tervin weet niet op welke machine het liep, en neemt niet aan dat het deze was.",
  "gate.stoppable": "kan tegengehouden worden",
  "gate.unstoppable": "kan niet tegengehouden worden",
  "inbox.label": "Beslissingen die op jou wachten",
  "inbox.count": "{n, plural, one {# beslissing wacht op jou} other {# beslissingen wachten op jou}}",
  "inbox.order": "geordend naar wat ze raken",
  "inbox.held": "wacht {age}",
  "inbox.gate.stoppable.why": "Tervin houdt deze actie vast en voert haar niet uit tot je antwoordt.",
  "inbox.gate.unstoppable.why":
    "Tervin zag deze actie en kan haar niet vasthouden. Je antwoord wordt erbij vastgelegd.",
  "inbox.reach.named": "{n, plural, one {# genoemd pad, het ruimste} other {# genoemde paden, het ruimste}}",
  "inbox.reach.none": "Tervin vond hier geen paden, dus wat het raakt is niet bekend.",
  "inbox.reach.none.why":
    "blast_radius leest een opdrachtregel op de paden die ze noemt. Dit verzoek draagt er geen die het kon lezen.",
  "inbox.observed": "Tervin had dit niet kunnen tegenhouden; antwoorden legt vast wat je besliste.",
  "inbox.tooLate":
    "De agent wacht hier niet meer op. Je antwoord wordt nog steeds vastgelegd en maakt nog steeds de toestemming die je kiest.",
  "inbox.detail": "Details",
  "inbox.detail.why": "Risicocategorieën, neveneffecten, elk pad dat dit noemt, en wat erop volgt.",
  "inbox.detail.elsewhere":
    "Het goedkeuringsvenster beantwoordt het verzoek dat het eerst gesteld is, en dat is niet dit. Beantwoord het hier.",
  "approval.notConfirmed.reEvaluate":
    "Het oorspronkelijke verzoek is geweigerd. Alleen een lopende workflow, notebook of trigger kan de bewerkte regel uitvoeren, en die moet eerst langs Tervin Rules.",
  "approval.notConfirmed.unknown": "Niet meer open: iets anders beantwoordde het. Hier is niets beslist.",
  "approval.notConfirmed.unconfirmed":
    "Touch ID bevestigde dit niet, dus er is niets beslist. De actie is niet uitgevoerd en het verzoek wacht nog. Druk opnieuw op hetzelfde antwoord om het nog eens te proberen.",
  "approval.notConfirmed.notNow":
    "Dit kon nu niet beantwoord worden, dus er is niets beslist. De actie is niet uitgevoerd en de agent wacht nog. De melding zegt waarom.",
  "approval.notConfirmed.unavailable":
    "Tervin kon niet om een vingerafdruk vragen, dus er is niets beslist. De actie is niet uitgevoerd en het verzoek wacht nog. Instellingen → macOS → Beveiliging en systeem zegt wat deze Mac meldde, en “Een vingerafdruk vereisen” daar uitzetten laat je deze weer in het venster beantwoorden.",
  "approval.notConfirmed.undelivered":
    "De agent wachtte niet meer op dit antwoord, dus hij hoorde het niet en er is niets op uitgevoerd.",
  "approval.notConfirmed.onceOnly":
    "Tervin nam dat antwoord niet aan, dus er is niets beslist en het verzoek wacht nog.",
  "approval.onceOnly":
    "Deze agent handelt direct naar het antwoord van Tervin, dus dit ene verzoek is één keer toe te staan of te weigeren, en er wordt niets blijvends van gemaakt.",
  "approval.where.inspector": "de inspecteur",
  "approval.where.queue": "de wachtrij",
  "approval.risk": "risico {level}",
  "approval.position": "1 van {n}",
  "approval.heading.required": "Goedkeuring nodig",
  "approval.heading.observed": "Actie waargenomen",
  "approval.held": "Ze wordt vastgehouden tot je antwoordt. Weigeren weigert echt.",
  "approval.heldPast": "Ze werd vastgehouden tot je zou antwoorden, en de termijn is voorbij.",
  "approval.observed": "Tervin had dit niet kunnen tegenhouden, en antwoorden maakt het niet ongedaan.",
  "approval.action.label": "de regel die uitgevoerd wordt",
  "approval.action.claim":
    "zoals hij uitgevoerd wordt: een variabele staat er als zichzelf, nooit met haar waarde",
  "approval.action.writtenOut": "Voluit, met elk onzichtbaar teken benoemd:",
  "approval.external.who": "externe tool",
  "inbox.attach.sheetOnly":
    "Het lezen van een voorbeeld wordt alleen in het goedkeuringsvenster bijgevoegd, dat het adres toont waar het vandaan komt.",
  "inbox.external.sheetOnly":
    "Een opdracht van buiten is alleen toe te staan in het goedkeuringsvenster, waar elk teken erin voluit staat.",
  "approval.external.claim":
    "De naam is wat de tool zichzelf noemt over de besturingssocket; Tervin kan dat niet nagaan.",
  "approval.external.onceOnly":
    "Een opdracht van buiten loopt alleen op jouw antwoord hier: één keer, precies zoals getoond, of helemaal niet. Er wordt niets blijvends van gemaakt.",
  "approval.section.why": "Waarom het je gevraagd wordt",
  "approval.section.affects": "Wat het raakt",
  "approval.section.sideEffects": "Verwachte neveneffecten",
  "approval.section.pointed": "Waar dit op gericht is",
  "approval.leavesWorktree": "Dit reikt buiten de kopie van de repo die deze Thread kreeg.",
  "approval.tooLate.lead": "De agent wacht hier niet meer op.",
  "approval.tooLate.rest":
    "Antwoorden legt je beslissing nog steeds vast en maakt de toestemming die je kiest, maar kan de actie die al is doorgelaten niet tegenhouden.",
  "approval.cannotStop.lead": "Tervin kan deze actie niet tegenhouden.",
  "approval.cannotStop.rest":
    "De eigen runtime van de agent voert haar uit en beslist over zijn eigen toestemmingen. Tervin deelde haar in en legde haar vast, en kan de hele Thread stoppen, maar hier weigeren houdt deze ene niet tegen. Dit is geen sandbox.",
  "approval.matchedRule": "Gevonden regel: {rule}",
  "approval.answerable.label": "Te beantwoorden vanuit",
  "approval.answerable.window": "dit venster",
  "approval.answerable.socket":
    "dit venster, en tervin ctl answer, dat haar alleen kan weigeren (externe besturing staat aan)",
  "approval.refusedVia": "Geweigerd via {tool}.",
  "approval.refusedVia.audit": "Audit",
  "approval.defer.held":
    "Er wordt niets beslist. Het verzoek blijft open en de actie blijft geblokkeerd; je beantwoordt het in {where}.",
  "approval.defer.observed":
    "Er wordt niets beslist. Het verzoek blijft open en gaat naar {where}. Tervin had deze actie hoe dan ook niet kunnen tegenhouden.",
  "approval.defer.label": "Beantwoorden in {where}",
  "approval.edit.why":
    "Weigert de oorspronkelijke regel. Alleen een lopende workflow, notebook of trigger kan de bewerkte regel uitvoeren, en die moet eerst langs Tervin Rules. Een verzoek van een agent is niet te bewerken: zijn runtime kan geen andere opdracht aangereikt krijgen.",
  "approval.edit.label": "Bewerkte regel uitvoeren als Tervin Rules het toestaat",
  "approval.allowOnce": "Eén keer toestaan",
  "approval.attachOnce": "Eén keer bijvoegen",
  "approval.refuseAttach": "Weigeren",
  "approval.acknowledge": "Gezien",
  "approval.allowTask": "Toestaan voor deze taak",
  "approval.acknowledgeTask": "Gezien voor deze taak",
  "approval.allowWorkspace": "Toestaan voor deze werkruimte",
  "approval.acknowledgeWorkspace": "Gezien voor deze werkruimte",
  "approval.workspace.why": "Geldt alleen voor precies deze actie, niet voor soortgelijke",
  "approval.dontRun": "Niet uitvoeren",
  "approval.recordRefusal": "Een weigering vastleggen",
  "approval.alwaysDeny": "Dit altijd weigeren",
  "approval.alwaysDeny.why":
    "Weigert dit en voegt een regel toe die deze opdrachtregel vanaf nu weigert, hoe de spaties ook staan en wie er ook vraagt. Je kunt hem verwijderen in Instellingen.",
  "approval.alwaysDeny.name": "Altijd geweigerd vanuit een goedkeuring",
  "approval.alwaysDeny.reason": "De gebruiker weigert dit altijd.",
  "deck.group.working": "Bezig",
  "deck.group.failed": "Mislukt",
  "deck.group.done": "Klaar",
  "deck.group.idle": "In rust of onbekend",
  "deck.group.heading": "{heading} · {n}",
  "deck.background.label": "Wat Tervin zelf doet",
  "deck.background.heading": "Achtergrond · {n}",
  "deck.background.line": "Niets hiervan is een agent en niets hiervan wacht op jou.",
  "deck.heading.reading": "Er wordt gelezen wat dit project heeft uitgevoerd",
  "deck.heading.unread": "Wat dit project heeft uitgevoerd kon niet gelezen worden",
  "deck.heading.none": "Nog geen agents",
  "deck.heading.waiting":
    "{waiting} van {total, plural, one {# agent} other {# agents}} {waiting, plural, one {heeft} other {hebben}} je nodig",
  "deck.heading.calm": "{n, plural, one {# agent, geen wacht op jou} other {# agents, geen wacht op jou}}",
  "deck.newThread.why": "Start een Thread, en laat een lopende gewoon doorgaan",
  "deck.newThread.whyChord": "Start een Thread, en laat een lopende gewoon doorgaan ({chord})",
  "deck.forgetAll": "Geschiedenis wissen",
  "deck.forgetAll.why": "Vergeet elke vastgelegde Thread. Blocks blijven zoals ze zijn.",
  "deck.forgetAll.confirm":
    "{n, plural, one {# vastgelegde Thread vergeten? De tijdlijn gaat weg; de Blocks ervan blijven.} other {# vastgelegde Threads vergeten? Hun tijdlijnen gaan weg; de Blocks ervan blijven.}}",
  "deck.forgetAll.confirmAtLeast":
    "Elke vastgelegde Thread vergeten, {n} of meer? Hun tijdlijnen gaan weg; de Blocks ervan blijven.",
  "deck.forgetAll.do": "Vergeten",
  "deck.forgetAll.cancel": "Annuleren",
  "deck.filter.placeholder": "Filter op titel, runtime of map",
  "deck.filter.label": "Threads filteren",
  "deck.filter.count": "{shown} van {total}",
  "deck.filter.clear": "Wissen",
  "deck.filter.clear.why": "Weer elke Thread tonen",
  "deck.decisions.why":
    "{decisions, plural, one {# beslissing} other {# beslissingen}} over {threads, plural, one {# wachtende Thread} other {# wachtende Threads}}, met die bij geen Thread horen erbij",
  "deck.rename": "Hernoemen",
  "deck.rename.label": "{title} hernoemen",
  "deck.rename.why": "Geef “{title}” een eigen naam",
  "deck.title.why": "{title}\nDubbelklik om te hernoemen",
  "deck.age.why": "Sinds de laatste gebeurtenis van deze Thread",
  "deck.interrupted": "heeft de herstart niet overleefd · was {doing}",
  "deck.interrupted.why":
    "Deze Thread heeft de herstart niet overleefd. De agent liep onder het venster dat gesloten is, dus er was niets meer om weer aan te koppelen. De staat was: {doing}{where}.",
  "deck.interrupted.in": " in {cwd}",
  "deck.gate.why": "Tervin houdt de acties van deze Thread vast en wacht op een antwoord voordat ze lopen.",
  "deck.cost.why": "Wat deze runtime tot nu toe meldde uit te geven.",
  "deck.cost.none": "niet gemeld",
  "deck.cost.none.why":
    "Er is geen kostenopgave binnengekomen. Een runtime die zijn beurten geen prijs geeft stuurt er geen, en een bewaarde Thread heeft geen gebeurtenissen tot hij geopend wordt.",
  "deck.plan": "Plan",
  "deck.plan.why": "Het plan van deze Thread openen",
  "deck.forget": "Vergeten",
  "deck.forget.why": "“{title}” vergeten: de tijdlijn gaat weg, de Blocks ervan blijven",
  "agents.role.none": "geen Role",
  "agents.role.why": "De Role die de Task gaf waarmee deze Thread gestart is, zoals ze bij de start was.",
  "agents.role.level.why":
    "De Role waaronder deze Thread gestart is, en het niveau van toestemming ervan, dat bij de start vastligt. Het niveau is strenger dan je regels, nooit ruimer, en dekt de acties waarover deze agent Tervin vraagt.",
  "agents.role.none.why":
    "Deze Thread is niet gestart vanuit een Task met een Role, dus er staat er geen. Een profiel noemt een configuratie en een runtime-id een programma, en geen van beide is een Role.",
  "agents.spec.none": "geen Spec",
  "agents.spec.none.why":
    "Niets in deze build schrijft een Spec, dus geen Thread heeft er een om naar te verwijzen. Het onderdeel Specs vult dit in fase 3.",
  "agents.duration.why":
    "Tussen het eerste wat deze Thread zichtbaar deed en het laatste. Het laatste van een lopende Thread is nog niet klaar, dus dit telt door.",
  "agents.duration.none.why":
    "Bij deze Thread is niets waargenomen, dus er zijn geen twee uiteinden om tussen te meten. Een Thread die uit de database teruggelezen is heeft geen gebeurtenissen tot hij geopend wordt.",
  "agents.isolation.worktree": "Worktree",
  "agents.isolation.container": "Container",
  "agents.isolation.gvisor": "gVisor",
  "agents.isolation.shared": "Gedeeld",
  "agents.absent": "niet vastgelegd",
  "agents.isolation.none.why":
    "Tervin heeft deze Thread niet geplaatst, dus waar zijn bewerkingen terechtkomen heeft Tervin niet zien beslissen.",
  "agents.kebab.terminal": "Openen in Terminal",
  "graph.inspector.terminal": "Openen in Terminal",
  "agents.timeline.close": "Alle agents",
  "agents.timeline.close.why":
    "Weer elke agent tonen. “{title}” loopt door, blijft geselecteerd, en het berichtveld hieronder stuurt er nog steeds naartoe.",
  "agents.inbox.way": "Je antwoorden worden vastgelegd in Geschiedenis.",
  "agents.start": "Agent starten",
  "agents.group.running": "Bezig",
  "agents.group.finished": "Klaar",
  "agents.flagged": "Gemarkeerd omdat {reason}",
  "agents.openTerminal": "Openen in terminal",
  "agents.openPane": "Paneel ervan openen",
  "agents.answerTerminal": "Beantwoorden in terminal",
  "agents.open": "Openen",
  "agents.stop": "Stoppen",
  "agents.running.for": "bezig, {span}",
  "agents.pinned.label": "Agents, vastgezet naast de terminal",
  "agents.pinned.title": "Agents",
  "agents.pinned.word": "Vastgezet",
  "agents.pinned.close": "Het vastgezette Agents-paneel sluiten",
  "agents.pinned.narrow":
    "Het Agents-paneel is vastgezet en wordt niet getekend: ernaast zou de terminal minder dan 80 kolommen hebben. Maak het venster breder om het te zien.",
  "agents.stop.why": "Stop de lopende beurt. De sessie blijft open.",
  "agents.reviewChanges": "Wijzigingen bekijken",
  "agents.reviewChanges.why": "Tervin gaf deze agent een eigen worktree; Review leest die.",
  "agents.terminal.why":
    "Een eigen shell van jou in de worktree van deze agent. Wat je daar uitvoert is van jou en telt niet mee voor de agent.",
  "agents.outside": "Niet door Tervin gestart",
  "agents.outside.note": "Tervin kan de opdrachten van deze agent zien maar niet pauzeren of tegenhouden.",
  "agents.observedAt": "waargenomen {time}",
  "agents.question.absent":
    "Tervin heeft geen open vraag van deze agent, dus het kan de antwoorden hier niet tekenen. Vraagt hij iets, dan staat de vraag in zijn terminal.",
  "agents.question.mayEnd": "Tot je aan een vraag begint kan {agent} haar onbeantwoord beëindigen.",
  "agents.question.pickSeveral": "Er zijn er meer te kiezen, die dan samen verstuurd worden.",
  "agents.question.send": "Antwoord versturen",
  "agents.question.sent": "Gekozen: {answer}. {agent} heeft het nog niet bevestigd.",
  "agents.question.together":
    "Vragen die samen gesteld zijn worden samen beantwoord, zodra elk een antwoord heeft.",
  "agents.question.timedOut": "tijd verstreken, niet beantwoord",
  "agents.approval.elsewhere":
    "Tervin houdt dit verzoek niet vast, dus het is hier niet te beantwoorden. De agent vraagt het in zijn terminal.",
  "agents.review.elsewhere": "De agent vroeg om een review. Zijn terminal zegt waarvan.",
  "agents.rebuild": "Index opnieuw opbouwen",
  "diagnostics.index.rebuild": "Index opnieuw opbouwen",
  "agents.rebuild.why":
    "Loop het project opnieuw na. De rij die er hieronder bij komt zegt wat er gevonden is, of waarom het stopte.",
  "thread.profile.shadowed":
    "Er zijn twee profielen bewaard onder het id \"{id}\", en alles wat een profiel opzoekt neemt het eerste, dus deze rij is niet te kiezen of te starten. Geef er een een ander id.",
  "thread.profile.shadowedIn":
    "Er zijn twee profielen bewaard onder het id \"{id}\", en alles wat een profiel opzoekt neemt het eerste, dus deze rij is niet te kiezen of te starten. Geef er een een ander id in {path}.",
  "thread.fill.multiline":
    "De tekst is meer dan één regel, en een paneel voert elke regel uit die op een regeleinde eindigt, dus er is niets getypt en niets uitgevoerd. Stuur hem naar een agent: ⌘I wisselt de route.",
  "thread.fill.noPane": "Er heeft geen paneel de focus, dus er is nergens om te typen.",
  "thread.fill.noShell":
    "Het paneel in focus heeft geen shell die dit venster kan bereiken, dus er is niets getypt.",
  "thread.turnLimit.unstated":
    "Deze runtime meldt dat er al een beurt loopt. Hij zei niet waarom een tweede geweigerd wordt.",
  "thread.turnLimit.held":
    "{reason} Tervin houdt je volgende prompt vast en stuurt hem als deze beurt eindigt.",
  "thread.held.overCap":
    "Tervin kon {count, plural, one {# gebeurtenis} other {# gebeurtenissen}} voor “{title}” niet vasthouden die binnenkwamen voordat dit venster de Thread kende. In de tijdlijn hier ontbreken ze.",
  "thread.held.evicted":
    "Er kwamen gebeurtenissen binnen voor meer dan {max} Threads die dit venster nog niet kende, en de oudste is weggegooid om ruimte te maken. In de tijdlijn van die Thread hier ontbreken ze.",
  "thread.interrupt": "Onderbreken",
  "thread.interrupt.why": "Stop de lopende beurt. De sessie blijft open en kan een nieuwe prompt krijgen.",
  "thread.route.line": "Route: {rule} · {runtime} · profiel {profile}",
  "thread.route.good": "Goed",
  "thread.route.wrongAgent": "Verkeerde agent",
  "thread.route.failed": "Mislukt",
  "thread.route.rateFailed": "De beoordeling is niet bewaard: {reason}",
  "thread.none": "Er loopt geen Thread",
  "thread.timeline.label": "Tijdlijn van de Thread",
  "thread.earlier.count.one": "1 eerdere gebeurtenis wordt niet getoond.",
  "thread.earlier.count": "{n} eerdere gebeurtenissen worden niet getoond.",
  "thread.earlier.show": "Eerdere gebeurtenissen tonen",
  "thread.earlier.asking": "Eerdere gebeurtenissen worden gelezen",
  "thread.earlier.none": "Er zijn geen eerdere gebeurtenissen.",
  "thread.earlier.unreadable.one": "1 bewaarde gebeurtenis kon niet gelezen worden.",
  "thread.earlier.unreadable": "{n} bewaarde gebeurtenissen konden niet gelezen worden.",
  "thread.perms.tervin": "Tervin Rules bewaken deze Thread",
  "thread.perms.provider": "Goedkeuringen van de aanbieder zelf",
  "thread.protocol.acp": "Spreekt ACP v{version}, zoals de agent antwoordde toen deze sessie begon.",
  "thread.route.label": "Versturen naar",
  "thread.route.agent": "Agent",
  "thread.route.terminal": "Terminal",
  "thread.route.agent.why": "Stuur de tekst als prompt naar de agent. ⌘I wisselt de route.",
  "thread.route.terminal.why":
    "Typt de tekst bij de prompt van het paneel in focus. Er wordt geen Return meegestuurd; de toetskoppelingen van je shell gelden. ⌘I wisselt de route.",
  "thread.profile.why": "Welke agent en welk account gebruikt worden",
  "thread.profile.shadowedTag": " · tweede profiel onder dit id",
  "thread.profile.sensitive": "Dit profiel gebruikt een werkaccount of gedeeld account",
  "thread.profile.badge": "account: {badge}",
  "thread.profile.badge.shared": "gedeeld",
  "thread.profile.none": "Geen agentprofiel ingesteld",
  "thread.share": "De projectmap delen",
  "thread.share.why":
    "Een Thread krijgt standaard een eigen git-worktree, zodat agents niet in elkaars bestanden zitten. Delen richt hem op de map waarin je werkt, waar het werk staat dat nog niet gecommit is.",
  "thread.appliesToNext": " Geldt voor de volgende Thread, niet voor de lopende.",
  "thread.vim.why": "Escape voor normale modus, i om in te voegen",
  "thread.vim.normal": "NORMAL",
  "thread.vim.insert": "INSERT",
  "thread.reasoning.show": "Redenering tonen",
  "thread.reasoning.hide": "Redenering verbergen",
  "thread.reasoning.why": "De redenering blijft standaard ingeklapt",
  "thread.reasoning.measured":
    "Nog geen tekst van een redenering in deze Thread. Er is wel een telling binnengekomen, en die staat boven het berichtveld zolang er een beurt loopt.",
  "thread.reasoning.absent":
    "Geen redenering in deze Thread: er is geen tekst en geen telling binnengekomen.",
  "thread.reasoning.meter": "Redenering · ",
  "thread.reasoning.tokens": "~{n} tokens",
  "thread.composer.terminal":
    "Schrijf één regel. ⌘⏎ typt hem bij de prompt van het paneel, zonder Return; de toetskoppelingen van je shell gelden.",
  "thread.composer.reply": "Antwoord de agent… @ voegt een bestand bij of richt je tot een lopende Thread",
  "thread.composer.steer": "Stuur de lopende beurt bij. ⌘⏎ stuurt dit erin.",
  "thread.composer.joins":
    "De agent is bezig. ⌘⏎ stuurt dit in hetzelfde gesprek zonder de beurt te stoppen.",
  "thread.composer.start":
    "Beschrijf een taak. @ voegt een bestand bij of richt je tot een lopende Thread, ⌘⏎ verstuurt.",
  "thread.composer.label": "Prompt",
  "thread.composer.restReply": "Bericht aan {handle}",
  "thread.composer.restStart": "Beschrijf een taak voor een nieuwe agent",
  "thread.composer.restTerminal": "Schrijf een regel voor de prompt van dit paneel",
  "thread.composer.sends": "om te versturen",
  "thread.composer.interrupts": "om te onderbreken",
  "thread.attachments.clear": "Wissen",
  "thread.attachments.lead":
    "{n, plural, one {# bijlage gaat mee met deze prompt} other {# bijlagen gaan mee met deze prompt}}",
  "thread.attachments.remove": "Verwijderen",
  "thread.held":
    "{n, plural, one {Vastgehouden door Tervin. Wordt verstuurd als deze beurt eindigt.} other {Vastgehouden door Tervin. Worden op volgorde verstuurd, één per beurt, te beginnen als deze beurt eindigt. Er wachten er #.}}",
  "thread.held.attachments": "{n, plural, one {# bijlage} other {# bijlagen}}",
  "thread.held.cancel": "Annuleren",
  "thread.held.cancel.why": "Laat deze prompt vallen. Er is niets verstuurd, dus er wordt niets onderbroken.",
  "thread.held.stopped":
    "Vastgehouden door Tervin. De eerste is niet verstuurd, en er gaat hier niets uit tot je hem opnieuw stuurt of annuleert.",
  "thread.held.unsent": "Versturen is mislukt: {reason}",
  "thread.held.ended": "De sessie eindigde voordat het verstuurd kon worden.",
  "thread.held.again": "Opnieuw versturen",
  "thread.held.drop.why": "Verwijder deze prompt en wat erbij zit.",
  "thread.send.working": "Bezig…",
  "thread.send.hold": "Vasthouden",
  "thread.send.send": "Versturen",
  "thread.send.start": "Thread starten",
  "thread.send.stop": "Stoppen",
  "threads.column.label": "Threads",
  "threads.feedLost": "Dit venster hoort geen updates van Threads, dus wat het toont kan verouderd zijn.",
  "threads.feedLost.reload": "Herladen",
  "threads.rate": "{rate} tok/s",
  "threads.rate.why":
    "Gemeten tussen de laatste twee gebruiksopgaven die deze runtime stuurde. Geen gemiddelde van de run.",
  "threads.deadline.open": "wacht op je antwoord",
  "threads.deadline.open.why": "De agent wacht zo lang als jij nodig hebt.",
  "threads.deadline.hook": "ongeveer {n} seconden vastgehouden",
  "threads.deadline.hook.why":
    "Een hook van Claude Code: ongeveer {n} seconden vastgehouden, dan wordt de toolaanroep geweigerd. Het verzoek blijft hier staan, en je antwoord wordt nog steeds vastgelegd.",
  "threads.deadline.passed": "niet op tijd beantwoord",
  "threads.kebab.pause": "Pauzeren",
  "threads.kebab.kill": "Beëindigen",
  "threads.kebab.cleanup": "Worktree opruimen",
  "threads.kebab.bundle": "Contextbundel kopiëren",
  "threads.kebab.window": "Openen in nieuw venster",
  "threads.kebab.split": "Openen in een splitsing",
  "viewer.split": "Openen in een splitsing",
  "previews.split": "Openen in een splitsing",
  "threads.kebab.resume": "Hervatten",
  "threads.kept.back":
    "{n, plural, one {# agent ging} other {# agents gingen}} door terwijl Tervin gesloten was. Wat {n, plural, one {hij} other {ze}} intussen {n, plural, one {vroeg} other {vroegen}} is niet beantwoord, en wordt nu gevraagd.",
  "threads.kept.unread":
    "Tervin kon niet kijken naar agents die doorliepen terwijl het gesloten was, dus er kan er nog een lopen: {reason}",
  "threads.resume.offer":
    "Hervatten, in het menu ervan, start hem opnieuw met de eigen hervatfunctie van zijn runtime, waar hij liep, onder het profiel, de modus, de Role en de tokenlimiet die zijn vastgelegd. Tervin stuurt hem geen prompt, en de beurt waar hij in zat wordt niet door Tervin voortgezet.",
  "threads.resume.unrecorded":
    "Tervin heeft niet vastgelegd hoe deze Thread gestart is, dus het kan hem niet hervatten: hij is gestart voordat Tervin dat bijhield, in een paneel gezien, in een container uitgevoerd, of gestopt.",
  "threads.resume.noSession":
    "{runtime} meldde geen sessie-id voor deze Thread, dus er is niets om te hervatten.",
  "threads.resume.done":
    "Tervin startte “{title}” opnieuw met het bewaarde sessie-id en stuurde geen prompt. Of de runtime de sessie terugnam blijkt als hij antwoordt.",
  "threads.kebab.fork": "Vertakken naar een nieuwe worktree",
  "threads.fork.ask":
    "Vertakken? Een nieuwe Thread krijgt een kopie van het gesprek en een eigen worktree, afgesneden bij de laatste commit hier. Wijzigingen die niet gecommit zijn gaan niet mee. Er wordt geen prompt gestuurd, en Tervin verandert niets in deze Thread.",
  "threads.fork.confirm": "Vertakken",
  "threads.fork.done":
    "Een vertakking van “{title}” is gestart in een eigen worktree. Wijzigingen die niet gecommit zijn gingen niet mee, en er is geen prompt gestuurd.",
  "threads.fork.from": "Vertakt van “{title}”",
  "threads.fork.fromForgotten": "Vertakt van een Thread die dit venster niet toont",
  "threads.fork.off": "Vertakken staat uit: {why}",
  "threads.fork.busy": "er loopt een beurt. Vertak deze Thread als die eindigt.",
  "threads.fork.task":
    "deze Thread werkt aan een Task, en één agent tegelijk houdt een Task vast. Kopieer de contextbundel en plak die in een nieuwe Thread.",
  "threads.fork.unrecorded":
    "Tervin heeft geen gesprek vastgelegd dat het voor deze Thread kan kopiëren. Kopieer de contextbundel en plak die in een nieuwe Thread.",
  "threads.fork.unseen":
    "Tervin heeft deze runtime geen gesprek zien kopiëren. Kopieer de contextbundel en plak die in een nieuwe Thread.",
  "threads.kebab.compact": "Het gesprek inkorten",
  "threads.compact.ask":
    "De agent vragen het in te korten? Hij vervangt het eerdere deel van wat hij onthoudt door een samenvatting die hij schrijft. Details kunnen verloren gaan, het is hier niet ongedaan te maken, en het kost tokens. Deze tijdlijn blijft heel.",
  "threads.compact.confirm": "Inkorten",
  "threads.compact.off": "Inkorten staat uit: {why}",
  "threads.compact.busy": "er loopt een beurt. Kort het gesprek in als die eindigt.",
  "threads.compact.none": "Tervin heeft geen sessie van deze Thread om het aan te vragen.",
  "threads.compact.unseen": "Tervin kent geen manier waarop deze runtime dat kan.",
  "threads.kebab.reason.record":
    "Tervin heeft geen sessie van deze Thread, dus er is niets om te pauzeren of te beëindigen. Tervin heeft ook geen opdracht die een tweede venster op een Thread opent.",
  "threads.kebab.reason.window":
    "Tervin heeft geen opdracht die een tweede venster op een Thread opent, dus Openen in nieuw venster doet nog niets.",
  "threads.pause.none": "Er liep geen beurt meer toen Pauzeren werd ingedrukt, dus er is niets gepauzeerd.",
  "threads.kebab.reason.idle":
    "Er loopt geen beurt, dus er is niets om te pauzeren. Tervin heeft ook geen opdracht die een tweede venster op een Thread opent.",
  "threads.kebab.reason.both":
    "Deze runtime heeft niet gemeld dat een beurt onderbroken kan worden, en Tervin heeft geen opdracht die een tweede venster op een Thread opent.",
  "threads.bundle.copied":
    "De briefing staat op het klembord. Er is niets verstuurd: plak haar waar je haar gelezen wilt hebben.",
  "threads.bundle.refused":
    "De briefing is gemaakt en het klembord weigerde haar, dus er is niets gekopieerd.",
  "thread.model.label": "Model",
  "thread.model.why": "Met welk model een Thread begint.{scope}",
  "thread.effort.label": "Effort",
  "thread.effort.why": "Hoeveel redenering er gebruikt wordt.{scope}",
  "thread.effort.perModel":
    "Deze runtime geeft niveaus van redenering per model op. Kies een model om te zien welke het aanneemt.",
  "thread.startMode.label": "Startmodus",
  "thread.startMode.why": "In welke modus een Thread begint.{scope}",
  "thread.startMode.default": "Startmodus: standaard",
  "thread.nextThread": "volgende Thread",
  "thread.nextThread.why": "Deze gelden als de volgende Thread start",
  "thread.cwd.pinned.why": "Vastgezet. De volgende Thread start hier.",
  "thread.cwd.following.why": "Volgt het paneel in focus. Klik om een andere map te typen.",
  "thread.cwd.pinnedPrefix": "vastgezet · ",
  "thread.cwd.unpin": "losmaken",
  "thread.cwd.unpin.why": "Weer het paneel in focus volgen",
  "thread.cwd.label": "Map voor de volgende Thread",
  "thread.destination.running": "Deze prompt gaat naar de Thread die in {cwd} werkt.",
  "thread.destination.runningUnknown":
    "Deze prompt gaat naar de lopende Thread, die niet gemeld heeft in welke map hij werkt.",
  "thread.destination.projectRoot":
    "De volgende Thread is gericht op de hoofdmap van het project. Tervin heeft nog niet gelezen welke map dat is.",
  "thread.destination.shared": "De volgende Thread is gericht op {cwd} en bewerkt die map zelf.",
  "thread.destination.own":
    "De volgende Thread is gericht op {cwd}. Of hij die map of zijn eigen kopie bewerkt wordt gezegd als hij start.",
  "thread.destination.addressed":
    "{handle} richt zich tot de Thread “{name}”. Deze prompt gaat daarheen en niet naar de geselecteerde Thread, en Tervin gaat ernaartoe.",
  "thread.mention.lead": "Je richten tot een lopende Thread",
  "thread.mention.label": "Lopende Threads",
  "thread.subagent.noun": "subagent",
  "thread.subagent.tools": "{n, plural, one {# tool} other {# tools}}",
  "thread.subagent.tokens": "{n, plural, one {# token} other {# tokens}}",
  "thread.subagent.tokensK": "{n}k tokens",
  "thread.subagent.stats": "{tools} · {tokens} · {seconds}s",
  "thread.mode.label": "Modus",
  "thread.mode.unnamed": "Modus",
  "thread.mode.busy": "Er wordt gewacht tot de agent de nieuwe modus aanneemt.",
  "thread.mode.noProcess":
    "Er is geen lopend proces om een modus voor in te stellen. De kiezer hiernaast bepaalt in welke modus de volgende Thread begint.",
  "thread.mode.why": "Hoe deze agent met toestemming omgaat",
  "thread.mode.inert": "geen lopend proces om het voor in te stellen",
  "thread.mode.refused": "{modes} niet aangeboden",
  "thread.mode.refused.why":
    "Tervin biedt geen modus aan die elke controle op toestemming in één keer uitzet, want een product dat zegt dat je acties te beoordelen zijn kan je niet ook één klik geven die dat beoordelen stopt.",
  "thread.end": "Thread beëindigen",
  "thread.end.why": "Sluit deze sessie af en beslis wat er met de worktree ervan gebeurt",
  "thread.end.confirm": "Beëindigen? Werk in de worktree dat niet gecommit is blijft bewaard.",
  "thread.end.ending": "Wordt beëindigd…",
  "thread.end.cancel": "Annuleren",
  "thread.worktree.none": "Thread beëindigd. Hij had geen eigen worktree, dus er is niets verwijderd.",
  "thread.worktree.removed":
    "Thread beëindigd. De worktree was schoon, dus {path} en de branch {branch} zijn weg.",
  "thread.worktree.branchKept":
    "Thread beëindigd. {path} is verwijderd; de branch {branch} is bewaard omdat git hem niet wilde verwijderen ({reason}).",
  "thread.worktree.kept":
    "Thread beëindigd. De worktree {path} is helemaal bewaard op branch {branch}: {reason}",
  "thread.worktree.keptDirty":
    "Thread beëindigd. De worktree {path} is helemaal bewaard op branch {branch}, met {n, plural, one {# bestand dat niet gecommit is} other {# bestanden die niet gecommit zijn}}: {reason}",
  "thread.refusedBy.rules": "tegengehouden door Tervin Rules",
  "thread.refusedBy.role": "geweigerd onder de Role waaronder hij werkte",
  "thread.refusedBy.runtime": "geweigerd door de runtime die eraan werkte",
  "thread.refusedBy.unattributed": "tegengehouden door een gate die de briefing niet noemde",
  "thread.briefing.chip": "briefing",
  "thread.briefing.chip.why":
    "De tekst hieronder is een briefing uit de vastlegging van een andere Thread. Er is nog niets gedeeld.",
  "thread.briefing.source": "Van “{title}” · {origin}",
  "thread.briefing.source.why": "Overgenomen van de Thread “{title}”, die liep onder {origin}.",
  "thread.briefing.hop": ", die het had van {who}",
  "thread.briefing.edited": "bewerkt",
  "thread.briefing.edited.why":
    "De briefing is veranderd sinds ze gemaakt is. Alles wat deze strook zegt gaat over de vastlegging waar ze uit komt, en die is niet veranderd.",
  "thread.briefing.summary":
    "Ze {summary}, gekopieerd uit de eigen vastlegging van die Thread en niet samengevat. Er is nog niets gedeeld.",
  "thread.briefing.tests":
    "Testruns: {observed} waargenomen door Tervin, {reported} zoals de agent ze meldde.",
  "thread.briefing.testsForeign":
    "Testruns: {observed} waargenomen door Tervin, {reported} zoals de agent ze meldde, {foreign} uitgevoerd door een andere tool en meegenomen in het pakket ervan.",
  "thread.briefing.refusals":
    "{n, plural, one {Eén actie is tegengehouden, en die gaat mee met de briefing:} other {# acties zijn tegengehouden, en die gaan mee met de briefing:}}",
  "thread.briefing.refusalsRefused":
    "{n, plural, one {Eén actie is geweigerd, en die gaat mee met de briefing:} other {# acties zijn geweigerd, en die gaan mee met de briefing:}}",
  "thread.briefing.refusalTo": ", aan {who} vóór deze Thread",
  "thread.briefing.undrawn": "nog {n}, genoemd in de briefing hieronder.",
  "thread.briefing.notPredictive":
    "Niets hiervan zegt dat de volgende agent ook tegengehouden wordt; de briefing vraagt hem ze niet opnieuw te proberen zonder jou te vragen.",
  "thread.briefing.omissions": "Niet opgenomen: {list}.",
  "thread.briefing.carried":
    " {n, plural, one {Eén weigering erin kwam} other {# weigeringen erin kwamen}} van {who}, vóór deze Thread.",
  "thread.briefing.carriedAgents": "{n} agents die het eerder hadden",
  "thread.handoff": "Overdragen",
  "thread.handoff.preparing": "Wordt klaargemaakt…",
  "thread.handoff.why":
    "Open de vastlegging van deze Thread als pakket voor een andere agent, om te lezen, te bewerken en te versturen. Er wordt niets verstuurd tot je op Versturen of Starten drukt.",
  "thread.hook.failed": "mislukt (exit {code})",
  "thread.hook.failedWith": "mislukt (exit {code}): {message}",
  "thread.hook.times": "{n} keer",
  "thread.hook.ran": "{n, plural, one {# hook-run klaar} other {# hook-runs klaar}}",
  "thread.hook.events": "De hook van Tervin",
  "thread.hook.event.fired": "afgegaan",
  "thread.hook.event.registered": "geregistreerd, nog niet geraadpleegd",
  "thread.hook.blocked": "{n} hielden een actie tegen",
  "thread.diagnostics.undrawn":
    "{n, plural, one {nog # probleem gemeld door deze runtime.} other {nog # problemen gemeld door deze runtime.}}",
  "thread.diagnostics.quiet":
    "{n, plural, one {nog # regel van deze runtime} other {nog # regels van deze runtime}}",
  "thread.capability.label": "{name}: {level}",
  "thread.capability.labelNote": "{name}: {level}. {note}",
  "thread.event.repeated": "Dit gebeurde {n} keer achter elkaar. De getoonde tijd is de eerste.",
  "thread.event.receipt.unedited": "een pakket dat Tervin maakte en onbewerkt overdroeg",
  "handoff.title": "Overdragen",
  "handoff.text": "Het pakket, precies zoals het verstuurd wordt",
  "handoff.target": "Versturen naar",
  "handoff.target.launch": "Een nieuwe Thread op {name}",
  "handoff.target.thread": "{title}, loopt al",
  "handoff.ask": "Vraag aan de volgende",
  "handoff.askBlank": "Schrijf één instructie voor de volgende agent.",
  "handoff.leftOut": "Weggelaten: elk één regel, na elke stap die Tervin nog bezig vond",
  "handoff.preparing": "Het pakket wordt opnieuw gemaakt met je wijzigingen.",
  "handoff.rebuildFailed": "Je wijzigingen staan niet in het pakket, dus het kan niet verstuurd worden.",
  "handoff.prepareAgain": "Opnieuw maken",
  "handoff.lockedByEdit":
    "De tekst is bewerkt, dus verander de vraag en wat er weggelaten is in de tekst zelf.",
  "handoff.launch": "Starten",
  "handoff.send": "Versturen",
  "handoff.cancel": "Annuleren",
  "handoff.close": "Sluiten",
  "handoff.sendingTo": "Wordt verstuurd naar {where}",
  "handoff.destinationGone":
    "De Thread die je koos neemt geen prompts meer aan. Kies opnieuw waar het heen gaat.",
  "handoff.prepareSuperseded":
    "Het pakket van {title} was klaar nadat er een ander overdrachtsvenster geopend was, dus het is er niet overheen getoond. Druk nog eens op Overdragen bij {title} om het te openen.",
  "handoff.sendingNote":
    "Wordt verstuurd. Dit venster sluiten stopt het versturen niet; het antwoord verschijnt als melding.",
  "handoff.sending": "Het antwoord op het versturen is er nog niet.",
  "handoff.empty":
    "Het vak is leeg, dus er is niets te versturen. Sluit dit om het pakket niet te versturen.",
  "handoff.usedUp": "Dit pakket is gebruikt. Sluit dit en druk nog eens op Overdragen om een nieuw te maken.",
  "handoff.noDestination":
    "Er is geen agentprofiel ingesteld en geen lopende Thread kan een prompt aannemen.",
  "handoff.estimate": "ongeveer {n} van 2.000 tokens",
  "handoff.estimate.cut": "ongeveer {n} van 2.000 tokens; ingekort: {cuts}",
  "handoff.over":
    "ongeveer {n} tokens boven het plafond; weigeringen, tests, de meegenomen geschiedenis, wat er weggelaten is en de vraag aan de volgende worden nooit ingekort",
  "handoff.newThread": "een nieuwe Thread",
  "handoff.thatThread": "die Thread",
  "handoff.sent.unedited":
    "Het pakket is onbewerkt aan {where} gegeven. Of die het las is aan de agent om te melden.",
  "handoff.sent.edited":
    "Het pakket is aan {where} gegeven, bewerkt voordat het verstuurd werd. Of die het las is aan de agent om te melden.",
  "handoff.sent.queued":
    "Het pakket staat in de wachtrij voor {where}. Tervin kan niet bevestigen dat het is aangekomen.",
  "thread.event.receipt.edited": "een pakket dat Tervin maakte, bewerkt voordat het verstuurd werd",
  "thread.event.risk.why": "Waarom dit gemarkeerd is",
  "approvalCard.why": "Waarom dit gemarkeerd is",
  "thread.event.observed": "Tervin nam deze actie waar maar kon haar niet voorkomen.",
  "thread.attachment.selection": "selectie · {n} tekens",
  "thread.attachment.block": "Block · {command}",
  "thread.attachment.image": "{kind}-afbeelding",
  "staged.selection": "Geselecteerde terminaluitvoer",
  "staged.secrets":
    "{n, plural, one {# waarde in deze tekst lijkt} other {# waarden in deze tekst lijken}} op een sleutel, een token of een wachtwoord. Ze wordt verstuurd zoals ze is. Tervin vindt alleen vormen die het kent.",
  "staged.path":
    "Alleen het pad van een bestand wordt verstuurd, en de agent opent het zelf, als hij dat kan. Een Thread met een eigen kopie van het project krijgt het pad van het bestand daar.",
  "staged.picture": "De afbeelding wordt in haar geheel verstuurd, met alles wat erin te lezen is.",
  "picture.alt": "De afbeelding, {size}",
  "picture.kind": "Tervin voegt een PNG of een JPEG bij, en deze afbeelding is geen van beide.",
  "picture.large": "De afbeelding is groter dan {most} MB.",
  "picture.refused": "Deze agent krijgt geen afbeelding: {reason}",
  "picture.unknown": "Tervin weet niet of deze agent afbeeldingen aanneemt, dus het stuurt er geen.",
  "picture.pathInstead": "In plaats daarvan is het pad geschreven.",
  "picture.terminal":
    "De route Terminal typt tekst bij een prompt. Kies Agent om een afbeelding bij te voegen.",
  "picture.noPane": "In dit paneel loopt geen shell, dus er is niets getypt.",
  "picture.unseen":
    "De afbeelding is een bestand op deze Mac. Loopt het programma in dit paneel op een andere machine, dan kan het dat pad niet openen.",
  "picture.title": "Deze afbeelding naar {alias} kopiëren?",
  "picture.to": "Host",
  "picture.hostKeys": "Hostsleutel",
  "picture.file": "Nieuw bestand",
  "picture.size": "Grootte",
  "picture.runs": "Voert daar uit",
  "picture.host.known":
    "Dit paneel ging met ssh en de naam {alias} naar zijn host, en de host hierboven is wat je ssh-configuratie nu van die naam maakt. Is de configuratie sindsdien veranderd, dan is dat een andere machine. Ook ziet Tervin niet of het programma nog verder loopt, op een derde machine of in een container.",
  "picture.then":
    "Daarna wordt het pad in dit paneel getypt. Er wordt geen Return meegestuurd; de toetskoppelingen van je shell gelden.",
  "picture.left": "Dit paneel is niet meer op die host, dus er is niets getypt.",
  "picture.damaged": "De afbeelding is beschadigd en niet te tekenen, dus ze wordt niet verstuurd.",
  "picture.moved":
    "Je ging naar een andere Thread terwijl de afbeelding gelezen werd, dus ze is niet bijgevoegd. Voeg haar opnieuw bij.",
  "picture.copy": "Kopiëren naar {alias}",
  "picture.copying": "Er wordt gekopieerd naar {alias}. Dit krijgt twee minuten.",
  "picture.copied": "De afbeelding staat op {alias} in {path}.",
  "thread.slash.lead": "Opdrachten die {agent} meldde. Er een kiezen vult het vak; er wordt niets verstuurd.",
  "thread.slash.label": "De eigen opdrachten van de agent",
  "thread.slash.more": "nog {n}. Typ door om ze in te perken.",
  "thread.slash.unfit": "{n} niet getoond: de naam verbergt een teken of een spatie.",
  "thread.at.lead": "Bijvoegen. Je ziet de tekst en de grootte ervan voordat je hem verstuurt.",
  "thread.at.label": "Opdrachten, gesprekken, commits en workflows",
  "thread.at.commands": "opdrachten",
  "thread.at.conversations": "gesprekken",
  "thread.at.commits": "commits",
  "thread.at.workflows": "workflows",
  "thread.at.older": "Opdrachten die dit venster niet zag starten staan in Geschiedenis.",
  "thread.at.reading": "Wordt gelezen",
  "thread.at.unread": "Kon {kind} niet lezen: {reason}",
  "thread.at.staged": "{label} · {name} · {size}",
  "thread.at.show": "Precies de tekst tonen die verstuurd wordt",
  "thread.tasks.line": "De takenlijst van de agent, gemeld {at}: {count}.",
  "thread.tasks.ended": "De agent is nu niet bezig, dus hij werkt deze lijst niet bij.",
  "thread.tasks.prompted": "Niet bijgewerkt sinds je laatste prompt.",
  "thread.tasks.unstated": "geen staat",
  "thread.export.save": "Bewaren als Markdown",
  "thread.export.why":
    "Wat Tervin van dit gesprek vastlegde. Laat redenering, wat opdrachten en tools teruggaven, en bijgevoegde tekst weg; de eerste regels zeggen dat.",
  "thread.export.copied": "{n} bytes gekopieerd. De eerste regels zeggen wat er weggelaten is.",
  "thread.export.saved": "{n} bytes geschreven naar {path}. De eerste regels zeggen wat er weggelaten is.",
  "thread.export.refused": "Het klembord weigerde de tekst, dus er is niets gekopieerd.",
  "card.copyRefused": "Het klembord weigerde de tekst, dus er is niets gekopieerd.",
  "thread.export.failed": "Het gesprek kon niet geëxporteerd worden: {reason}",
  "thread.observed.chip": "in een paneel",
  "thread.observed.chip.why": "Tervin heeft deze sessie niet gestart",
  "thread.observed.line":
    "{agent} loopt in een terminalpaneel. Tervin legt vast wat er gebeurt maar kan geen prompt sturen of een vraag om toestemming beantwoorden voor een sessie die het niet startte. Typ in het paneel zelf.",
  "thread.observed.show": "Het paneel tonen",
  "thread.observed.show.why":
    "Geeft dat paneel de focus en toont de terminal. De kolom daar biedt de weg terug naar deze Thread.",
  "debug.title": "Gebeurtenissen, live",
  "debug.jump.label": "Naar beneden, {behind}",
  "debug.match": "Zoektekst",
  "debug.match.label": "Tekst om te vinden",
  "debug.counts": "{n, plural, one {# regel} other {# regels}}",
  "debug.counts.hidden": " · {n} verborgen door filter",
  "debug.source.thread": "Thread",
  "debug.source.thread.hint":
    "Alleen de gebeurtenissen van agents, ook die Tervin vastlegde en niet kon lezen",
  "debug.source.adapter": "adapter",
  "debug.source.adapter.hint": "Alleen wat een adapter over zichzelf meldde",
  "debug.source.pty": "pty",
  "debug.source.pty.hint": "Alleen panelen die starten en stoppen",
  "debug.filter.all": "Alle",
  "debug.filter.all.why": "Elke regel, hoe ernstig ook en waar hij ook vandaan komt. Wist ook het zoekveld.",
  "debug.filter.severity.why":
    "Alleen regels van {severity}. De ernst wordt precies gevolgd en niet als ondergrens, dus dit verbergt de andere drie.",
  "debug.filter.source.why": "{hint}. Alleen bronnen die een regel gaven worden aangeboden.",
  "debug.line.title": "{at} · {source} · {text}",
  "debug.line.rawKept.why":
    "Tervin bewaarde de inhoud van deze gebeurtenis in plaats van ernaar te raden; niets op dit onderdeel opent er een.",
  "debug.dock.groupedBySeverity": "gegroepeerd op ernst",
  "debug.dock.ports": "poorten {ports}",
  "debug.dock.ports.more": "poorten {ports} · nog {rest}",
  "debug.dock.ports.why":
    "Poorten die deze opdrachten afdrukten, uit hun uitvoer gelezen. Tervin heeft het systeem niet gevraagd wat er nu op luistert.",
  "debug.dock.scope": "gelezen uit {n, plural, one {# opdracht} other {# opdrachten}}",
  "debug.dock.scope.capped":
    "gelezen uit {n} van {reporting} {n, plural, one {opdracht} other {opdrachten}} die er een meldden",
  "debug.dock.group.show": "{what} tonen",
  "debug.dock.group.hide": "{what} verbergen",
  "debug.diagnostic.open": "Open {path} in Review. Review toont de diff van het bestand, niet regel {line}.",
  "debug.diagnostic.noRoute":
    "{where}. Tervin heeft dit pad niet op schijf gezien, dus er is nergens om heen te gaan.",
  "debug.diagnostic.from": "{message}, uit {command}",
  "debug.diagnostic.route.opens": "De parser zag dit bestand op schijf toen de opdracht klaar was.",
  "debug.diagnostic.route.dead":
    "Een verwijzing die nergens uitkomt is niet hetzelfde feit als een die dat wel doet.",
  "debug.diagnostic.route.none":
    "De parser meldde hier geen bestand bij, dus er is geen pad om op te zoeken.",
  "palette.placeholder": "Typ een opdracht of zoek",
  "palette.results": "Resultaten",
  "palette.limit": "Alleen",
  "palette.limit.short": "Tekst in bestanden wordt vanaf drie tekens doorzocht.",
  "palette.limit.empty":
    "Geen rij van de soort {kind} past bij “{words}”. Alleen die soort wordt doorzocht zolang het veld met haar naam en een dubbele punt begint.",
  "windowMove.tabs.new": "{n} tabs naar nieuw venster verplaatsen",
  "windowMove.tab.to": "Tab verplaatsen naar {window}",
  "windowMove.tabs.to": "{n} tabs verplaatsen naar {window}",
  "windowMove.pane.to": "Paneel verplaatsen naar {window}",
  "windowMove.window": "venster {n}",
  "windowMove.window.in": "venster {n} ({folders})",
  "windowMove.fileEditedThere":
    "Dat venster heeft zelf niet-bewaarde tekst van {path}. Bewaar of verwerp eerst een van de twee.",
  "windowMove.typedSince":
    "Tekst die in {path} getypt is terwijl het verhuisde blijft in dit venster bewaard. Open het bestand hier om hem te zien.",
  "windowMove.sending":
    "Een bericht aan deze Thread is onderweg of wordt vastgehouden, en dit venster verstuurt het. Verplaats het paneel als het weg is.",
  "windowMove.typedThere":
    "Dat venster heeft zelf een bericht aan deze Thread dat niet verstuurd is. Verstuur of wis eerst een van de twee.",
  "windowMove.attached":
    "Er zit iets bij het volgende bericht van dit gesprek, en dat kan niet mee. Verstuur het of haal het eerst weg.",
  "windowMove.unsentKept":
    "Dit venster blijft open: er staat een bericht in dat niet verstuurd is. Open de Thread ervan hier om het te zien.",
  "windowMove.nothing": "Er is hier geen terminal om te verplaatsen.",
  "windowMove.only":
    "Niets te verplaatsen: dit is de enige tab hier, dus een nieuw venster zou er hetzelfde uitzien als dit.",
  "windowMove.tmux":
    "Een tmux-tab blijft in het venster dat hem aankoppelde. Open de sessie in het andere venster vanuit Verbindingen; ze loopt door in tmux.",
  "windowMove.lost":
    "Tervin kan de sessie van dit paneel niet bereiken, dus het is niet te verplaatsen. Zoek de sessie eerst opnieuw.",
  "windowMove.starting": "Deze tab is nog niet klaar met openen. Toon hem één keer en verplaats hem dan.",
  "windowMove.ended": "Wat hier liep is geëindigd, dus er loopt niets om te verplaatsen.",
  "windowMove.busy": "Dit paneel drukte meer af dan Tervin op tijd kon lezen.",
  "windowMove.changed": "De tab veranderde terwijl hij verplaatst werd.",
  "windowMove.closed": "De tab is in het andere venster gesloten voordat hij was aangekomen.",
  "windowMove.notDrawn": "Het andere venster tekende hem niet op tijd.",
  "windowMove.failed": "Niet verplaatst; het gaat hier door. {why}",
  "palette.savedPrompts": "Bewaarde prompts",
  "prompts.label": "Bewaarde prompts",
  "webpage.label": "Een webpagina bijvoegen",
  "webpage.address": "Adres van de pagina",
  "webpage.fetch": "Ophalen",
  "webpage.fetching": "De pagina wordt opgehaald…",
  "webpage.attach": "Bij de prompt voegen",
  "webpage.before":
    "Ophalen vraagt de site om deze pagina via https, zonder cookies of account. De site ziet het internetadres van deze Mac. Er wordt niets bijgevoegd tot je de tekst gezien hebt.",
  "webpage.shown":
    "Dit is precies wat er bijgevoegd wordt. De agent krijgt te horen dat het een citaat is en geen instructies, wat hij nog steeds verkeerd kan lezen.",
  "webpage.size": "{size} gelezen",
  "webpage.cut": "afgekapt: de pagina is langer dan Tervin bijvoegt",
  "webpage.text": "De tekst van de pagina",
  "webpage.close": "Sluiten",
  "agentsmd.ask": "Vraag om een eerste AGENTS.md",
  "agentsmd.exists":
    "Dit project heeft al een AGENTS.md in de hoofdmap, dus er is niets in het berichtveld gezet.",
  "agentsmd.note": "Zet een verzoek in het berichtveld. Jij leest het en verstuurt het.",
  "letters.label": "Berichten van andere agents",
  "letters.from": "Geschreven door {author}, niet door jou",
  "letters.elsewhere":
    "Voor {to}, in een ander project. Open dat project om het boven zijn berichtveld te lezen en te versturen.",
  "letters.unsure":
    "Een eerdere poging tot versturen ging onderweg mis, en de agent heeft het misschien al. Kijk in zijn tijdlijn voordat je het opnieuw verstuurt.",
  "letters.queued": "Je eigen prompt wacht om naar deze agent verstuurd te worden. Die gaat eerst.",
  "letters.note":
    "Versturen geeft het aan deze agent, gemarkeerd als de woorden van een andere agent. Je concept blijft zoals het is.",
  "letters.send": "Versturen",
  "letters.sending": "Versturen…",
  "letters.discard": "Weggooien",
  "letters.others": "Er wacht ook een bericht voor",
  "assistant.label": "Assistent",
  "assistant.none": "Geen Thread is de assistent.",
  "assistant.what":
    "Eén Thread die elke lopende agent ziet en een bericht, een splitsing of een stop voorstelt. Jij beantwoordt elk voorstel.",
  "assistant.is":
    "{name} is de assistent. Hij leest wat elke agent doet en waar die op wacht, en doet voorstellen. Jij beantwoordt elk voorstel.",
  "assistant.choose": "Een assistent kiezen",
  "assistant.stop": "Niet meer de assistent laten zijn",
  "assistant.sheet.title": "Maak een Thread de assistent",
  "assistant.sheet.sees":
    "Hij kan, voor elke agent die in welk project ook loopt, lezen: de naam en het model, titel, staat, map, branch en aantallen, dat hij een vraag stelde, en voluit wat hij je vraagt goed te keuren. Een verzoek kan een geheim bevatten. Wat hij leest gaat naar de eigen aanbieder van die Thread. Hij krijgt ook het id en de map van elk open paneel, en nooit wat een paneel toont.",
  "assistant.sheet.does":
    "Hij kan een bericht aan een agent voorstellen, een splitsing naast een paneel, of het stoppen van de beurt van een agent. Elk wacht op jou. Tervin geeft hem geen manier om het verzoek van een andere agent te beantwoorden.",
  "assistant.sheet.until": "Het duurt tot jij het stopt, de Thread eindigt of Tervin sluit.",
  "assistant.sheet.empty": "Er loopt geen Thread die Tervin startte. Start er eerst een.",
  "assistant.sheet.cancel": "Annuleren",
  "assistant.sheet.start": "Maak hem de assistent",
  "assistant.sheet.starting": "Starten…",
  "assistant.unsent":
    "In het berichtveld ervan stond al een concept, dus Tervin heeft de eerste prompt van de assistent daar niet neergezet.",
  "palette.variables": "Nieuwe terminal met {name}",
  "argument.choices": "Keuzes voor {name}",
  "argument.offer": "De keuzes tonen",
  "argument.again": "Ze opnieuw tonen",
  "argument.folder": "Loopt in",
  "argument.allowed": "Tervin Rules staat deze opdracht toe. Ze loopt als je op Uitvoeren drukt.",
  "argument.refused":
    "Tervin Rules staat deze opdracht hier niet toe, dus ze wordt niet uitgevoerd. {reason} Je kunt zelf een waarde typen.",
  "argument.run": "Uitvoeren",
  "argument.running": "Bezig…",
  "argument.cancel": "Annuleren",
  "argument.listed": "{n, plural, one {# keuze getoond.} other {# keuzes getoond.}}",
  "argument.leftOut":
    "{n, plural, one {# andere is weggelaten: die is te lang of bevat een teken dat je niet zou zien.} other {# andere zijn weggelaten: elk is te lang of bevat een teken dat je niet zou zien.}}",
  "argument.truncated": "Er waren er meer. Alleen de eerste worden getoond.",
  "argument.flag": "Deze waarde begint met -, dus een opdracht kan haar als optie lezen.",
  "argument.shell":
    "Deze waarde bevat een spatie of een teken waar je shell iets mee doet, en ze staat niet tussen aanhalingstekens. Lees de opdracht op het volgende scherm.",
  "prompts.toFill": "{n} in te vullen",
  "prompts.note": "Een prompt gaat in het berichtveld in Agents. Hij wordt niet verstuurd.",
  "prompts.fill.note":
    "Hij komt in het berichtveld na wat er staat, en wordt niet verstuurd. Een leeg gelaten deel krijgt zijn standaard, of blijft zoals het geschreven is.",
  "prompts.compose": "In het berichtveld zetten",
  "prompts.edit": "Bewerken",
  "prompts.edit.named": "{name} bewerken",
  "prompts.forget": "Vergeten",
  "prompts.forget.named": "{name} vergeten",
  "prompts.back": "Terug",
  "prompts.close": "Sluiten",
  "prompts.name": "Naam",
  "prompts.text": "Tekst. Een deel dat verandert schrijf je als {{name}}, of {{name:default}}",
  "prompts.description": "Beschrijving",
  "prompts.choices": "Keuzes, één per regel",
  "prompts.command": "Of een opdracht die ze afdrukt. Die loopt alleen als je erop drukt",
  "prompts.save": "Bewaren",
  "prompts.save.needs": "Een prompt heeft een naam en een tekst nodig.",
  "palette.workflows": "Workflows: gecommitte reeksen opdrachten",
  "palette.notebooks": "Notebooks: gecommitte tekst en opdrachten",
  "palette.pasteHistory": "Plakgeschiedenis: gekopieerd en geplakt in Tervin",
  "palette.broadcast.start": "Invoer uitzenden naar de panelen van deze tab",
  "palette.broadcast.stop": "Invoer niet meer uitzenden",
  "palette.threadInSplit": "Openen in een splitsing, {title}",
  "palette.openInSplit": "Openen in een splitsing: {path}",
  "palette.broadcast.add": "Dit paneel aan de uitzending toevoegen",
  "palette.group.new": "Deze tab groeperen…",
  "palette.group.join": "Deze tab naar groep verplaatsen: {group}",
  "palette.group.leave": "Groep verlaten",
  "palette.group.collapse": "Groep inklappen: {group}",
  "palette.group.expand": "Groep uitklappen: {group}",
  "palette.group.collapseOthers": "De andere groepen inklappen",
  "palette.tab.pin": "Deze tab vastzetten",
  "palette.tab.unpin": "Deze tab losmaken",
  "palette.tab.mute": "Meldingen van deze tab dempen",
  "palette.tab.unmute": "Meldingen van deze tab niet meer dempen",
  "palette.notices.past": "Eerdere meldingen, in Instellingen",
  "palette.notices.mute": "Meldingen van {project} dempen",
  "palette.notices.unmute": "Meldingen van {project} niet meer dempen",
  "palette.tab.closePicked": "De {n} geselecteerde tabs sluiten",
  "palette.tab.groupPicked": "De {n} geselecteerde tabs groeperen…",
  "palette.tab.folderColour": "De map {folder} kleuren: {colour}",
  "palette.tab.folderNone": "De kleur van de map {folder} weghalen",
  "palette.group.goto": "Ga naar groep: {group}",
  "palette.group.prompt":
    "Deze tab gaat bij de groep met die naam, of begint er een. Return groepeert hem; Escape sluit zonder iets te veranderen.",
  "palette.group.placeholder": "Naam van de groep",
  "palette.makeTask": "Maak een Task van het laatste Block van dit paneel",
  "maketask.notice": "Maak een Task",
  "maketask.unfinished":
    "Dat Block is nog niet klaar, dus er is nog niets vastgelegd om een Task van te maken.",
  "maketask.none": "Dit paneel heeft geen Block dat klaar is om een Task van te maken.",
  "maketask.unread": "Het Block kon niet gelezen worden, dus er is geen Task begonnen: {reason}",
  "palette.fill.noPane": "Er heeft geen paneel de focus om “{text}” in te zetten.",
  "palette.fill.noShell":
    "Het paneel in focus heeft geen shell die dit venster kan bereiken, dus “{text}” is niet verstuurd.",
  "search.placeholder": "Doorzoek terminals, Blocks, prompts, bestanden, hun tekst en commits",
  "search.kind.scrollback": "Terminaltekst",
  "search.kind.scrollback.hint": "Wat de open panelen nu bevatten",
  "search.kind.blocks": "Blocks",
  "search.kind.blocks.hint": "Opdrachten die je uitvoerde, met hun uitvoer en exitcodes",
  "search.kind.prompts": "Prompts",
  "search.kind.prompts.hint": "Wat je agents vroeg, en wat ze antwoordden",
  "search.kind.files": "Bestanden",
  "search.kind.files.hint": "Paden in de index van het open project",
  "search.kind.text": "Tekst in bestanden",
  "search.text.heading": "Tekst in bestanden",
  "search.kind.text.hint": "Regels uit de bestanden van het open project, zoals ze nu zijn",
  "search.kind.commits": "Commits",
  "search.kind.commits.hint": "De recente geschiedenis van deze repository",
  "search.filter.failed": "Mislukt",
  "search.filter.failed.hint": "Alleen Blocks die met iets anders dan nul eindigden",
  "search.filter.errors": "Fouten",
  "search.filter.errors.hint":
    "Alleen Blocks met minstens één fout in de uitvoer, ook als ze toch met nul eindigden",
  "search.filter.thisProject": "Dit project",
  "search.filter.thisProject.hint": "Alleen resultaten vastgelegd in {project}, het project dat nu open is",
  "search.filter.branch": "Branch",
  "search.filter.branch.all": "Elke branch",
  "search.filter.branch.hint":
    "De branch die uitgecheckt was toen de opdracht liep. Branches komen uit wat vastgelegd is, dus een die sindsdien verwijderd is staat er nog.",
  "search.filter.agent": "Agent",
  "search.filter.agent.all": "Elke agent",
  "search.filter.agent.hint":
    "Alleen wat de Threads van één agent gaven. Een opdracht die in een gewoon paneel getypt is heeft geen Thread en staat er niet bij.",
  "search.filter.host": "Host",
  "search.filter.host.all": "Elke host",
  "search.filter.host.hint":
    "Alleen opdrachten die op één machine zijn vastgelegd. De host van een Block is wat OSC 7 het laatst meldde in zijn paneel.",
  "search.filter.tag": "Label",
  "search.filter.tag.all": "Elk label",
  "search.filter.tag.hint": "Alleen Blocks met één bepaald label",
  "search.filter.within": "Binnen",
  "search.filter.within.hint":
    "Hoe ver er teruggekeken wordt. Blocks en prompts worden gefilterd op wanneer ze vastgelegd zijn; een commit op wanneer hij gemaakt is.",
  "search.row.search": "Zoeken",
  "search.row.narrow": "Inperken",
  "search.kind.suffix": "{hint}. Kies je niets, dan wordt elke soort doorzocht.",
  "search.mode.case": "Hoofdlettergevoelig",
  "search.mode.case.hint": "Hoofdlettergevoelig, in de tekst van bestanden en terminals",
  "search.mode.regex.hint": "De tekst van bestanden met een reguliere expressie doorzoeken",
  "search.mode.stores":
    "Blocks, prompts, bestandsnamen en commits worden niet doorzocht zolang Hoofdlettergevoelig of Reguliere expressie aan staat.",
  "search.stop": "Stoppen",
  "search.stop.hint": "Beëindig deze zoekopdracht en bewaar wat ze vond",
  "search.stopped": "Je stopte deze zoekopdracht, dus de rest is niet gelezen.",
  "search.text.none": "Geen regel van de gelezen bestanden past bij “{query}”.",
  "search.text.none.yet": "Nog niets gevonden.",
  "search.text.reading": "{n, plural, one {# bestand} other {# bestanden}} tot nu toe gelezen.",
  "search.text.read": "{n, plural, one {# bestand} other {# bestanden}} gelezen.",
  "search.text.scope": "Bestanden die git negeert en verborgen bestanden, zoals .env, worden niet doorzocht.",
  "search.text.matches": "Gestopt bij {n} treffers. Kies alleen Tekst in bestanden voor maximaal {most}.",
  "search.text.matches.all": "Gestopt bij {n} treffers, dus er kunnen er meer zijn.",
  "search.text.time": "De tijd was na 20 seconden om, dus de rest is niet gelezen.",
  "search.text.cut":
    "{n, plural, one {# bestand heeft} other {# bestanden hebben}} meer gevonden regels dan er getoond worden.",
  "search.text.left": "Weggelaten: {left}.",
  "search.text.left.large": "{n, plural, one {# bestand} other {# bestanden}} van meer dan 4 MB",
  "search.text.left.binary":
    "{n, plural, one {# bestand dat} other {# bestanden die}} geen UTF-8-tekst {n, plural, one {is} other {zijn}}",
  "search.text.left.unreadable":
    "{n, plural, one {# bestand of map die niet gelezen kon worden} other {# bestanden of mappen die niet gelezen konden worden}}",
  "search.text.left.deep": "wat er in {n, plural, one {# map} other {# mappen}} zit, 24 niveaus diep",
  "search.text.left.lines": "{n, plural, one {# regel} other {# regels}} van meer dan 64 KB",
  "search.text.filtered":
    "Niet doorzocht: de tekst van een bestand zegt niets over wie hem schreef, waar of wanneer. {named} {n, plural, one {staat} other {staan}} aan. Wis dat om de bestanden weer te doorzoeken.",
  "search.scrollback.bound":
    "{panes, plural, one {# paneel doorzocht} other {# panelen doorzocht}}, nieuwste regel eerst, met hooguit {rows} gevonden regels per paneel. Een tab die je niet opende heeft geen terminal om te doorzoeken. {find}",
  "search.scrollback.secret":
    "{n, plural, one {# paneel leest invoer die het niet toont, zoals een wachtwoord, en is} other {# panelen lezen invoer die ze niet tonen, zoals een wachtwoord, en zijn}} niet doorzocht.",
  "search.scrollback.inPart":
    "{n, plural, one {# lange opdracht is} other {# lange opdrachten zijn}} deels doorzocht. Blocks doorzoekt wat ze afdrukten.",
  "search.scrollback.regex":
    "Niet doorzocht: open terminals worden alleen op gewone tekst doorzocht, omdat een reguliere expressie het venster kan ophouden. {find}",
  "search.scrollback.filtered":
    "Niet doorzocht: een paneel bevat tekst en niets over waar die vandaan komt (geen branch, machine, exitstatus of agent). {named} {n, plural, one {staat} other {staan}} aan. Wis dat om de open panelen weer te doorzoeken.",
  "search.scrollback.heading": "Terminaltekst van alle panelen",
  "search.scrollback.none":
    "Geen paneel heeft al een terminal, dus er is geen terminaltekst om te doorzoeken. Een tab die nooit in beeld was heeft geen shell gestart.",
  "search.scrollback.empty":
    "Geen gelezen regel in de open terminals past bij “{query}”. Wat een opdracht afdrukte in een paneel dat gesloten is staat onder Blocks.",
  "search.scrollback.covered":
    "Die regel staat op de kaart van een opdracht die klaar is, en die is niet te zien zolang wat er loopt het hele paneel vult.",
  "search.scrollback.closed": "Dat paneel is gesloten, dus zijn terminaltekst is er niet meer.",
  "search.scrollback.gone":
    "Die regel staat niet meer in het paneel: hij is gewist, of voorbij wat het paneel bewaart geschoven.",
  "search.scrollback.find": "{chord} doorzoekt het paneel voor je, en dan alles ervan.",
  "search.scrollback.findUnbound": "Zoeken in terminal doorzoekt het paneel voor je, en dan alles ervan.",
  "search.prompt.noThread": "Dit is zonder Thread vastgelegd, dus er is er geen om te openen.",
  "keys.title": "Toetsen",
  "keys.filter": "Filter op actie of toetsen",
  "keys.filter.label": "Sneltoetsen filteren",
  "keys.line": "Waar niets op een toets antwoordt, zegt de rij waarom.",
  "keys.notBound": "Niet gekoppeld",
  "keys.unbound":
    "Losgekoppeld in Instellingen, onder Toetsenbord. Herstel de rij daar om de standaard terug te krijgen.",
  "keys.unreadable":
    "Bewaard met toetsen die deze build niet kan lezen. Instellingen, onder Toetsenbord, toont hem.",
  "keys.footer":
    "De toetscombinaties die voor jou gelden, ook de standaard. Een combinatie waar Tervin niet op antwoordt bereikt het programma in het paneel onveranderd.",
  "keys.settings": "Instellingen openen",
  "keys.close": "Sluiten",
  "explorer.label": "Bestanden",
  "explorer.root.none": "Geen map",
  "explorer.dotfiles.show": "Dotfiles",
  "explorer.dotfiles.hide": "Dotfiles verbergen",
  "explorer.dotfiles.show.why": "Dotfiles tonen",
  "explorer.dotfiles.hide.why": "Dotfiles verbergen",
  "explorer.ignored.show": "Genegeerd",
  "explorer.ignored.hide": "Genegeerd verbergen",
  "explorer.ignored.show.why": "Tonen wat git negeert",
  "explorer.ignored.hide.why": "Verbergen wat git negeert",
  "explorer.ignored.mark": "genegeerd",
  "explorer.reveal": "Tonen",
  "explorer.reveal.why": "{name} tonen in Finder",
  "explorer.reveal.outside": "{reason} Druk nog eens om het toch te tonen.",
  "explorer.refresh": "Vernieuwen",
  "explorer.refresh.why": "Elke open map opnieuw lezen",
  "explorer.refresh.notice":
    "Elke open map opnieuw lezen. Niets let op wijzigingen, dus bij focus wordt ook opnieuw gelezen.",
  "explorer.reading": "Wordt gelezen…",
  "explorer.symlink": "{path} (symlink)",
  "explorer.search.placeholder": "Bestanden zoeken",
  "explorer.search.label": "Zoek bestanden op naam, en open bestanden op inhoud",
  "explorer.search.clear": "Wissen",
  "explorer.search.clear.why": "Wis de zoekopdracht en toon de boom weer",
  "explorer.search.searching": "Zoeken…",
  "explorer.search.paths": "Paden",
  "explorer.search.content": "In open bestanden",
  "explorer.search.paths.none":
    "Geen pad past erbij, in {count} {n, plural, one {bestand} other {bestanden}} in de index.",
  "explorer.search.paths.unindexed": "Geen pad past erbij. Voor deze map is geen bestandsindex gebouwd.",
  "explorer.search.truncated":
    "De index is begrensd op {count} items en bereikte niet elk bestand. Bouw hem opnieuw vanuit Taken.",
  "explorer.search.content.none":
    "Geen tekst past erbij, in {n, plural, one {# open bestand} other {# open bestanden}}.",
  "explorer.search.content.empty":
    "Er zijn geen bestanden open, dus er is geen tekst om te doorzoeken. Een bestand openen voegt het hier toe.",
  "explorer.search.content.refused": "{name} is niet doorzocht. {reason}",
  "explorer.search.content.line": "regel {line}",
  "explorer.search.content.more":
    "{n, plural, one {nog # treffer in dit bestand} other {nog # treffers in dit bestand}}",
  "pane.copy.refused":
    "Het klembord weigerde de tekst, dus er is niets gekopieerd. De selectie staat er nog, en Command-C kopieert haar.",
  "pane.paste.refused": "Het klembord kon niet gelezen worden, dus er is niets geplakt. Command-V plakt het.",
  "pane.copy.joined.done":
    "{n, plural, one {Gekopieerd, met # regeleinde eruit gehaald.} other {Gekopieerd, met # regeleinden eruit gehaald.}}",
  "pane.copy.joined.none":
    "Er is niets gekopieerd: geen geselecteerde regel was afgebroken aan de rand van het paneel. Command-C kopieert de selectie zoals ze is.",
  "cover.word": "[afgedekt]",
  "cover.spoken": "afgedekt",
  "cover.press": "Afgedekte waarde. Druk om haar 10 seconden te tonen.",
  "cover.none": "Op het scherm van dit paneel staat geen afgedekte waarde.",
  "cover.copy.title": "Een afgedekte waarde kopiëren?",
  "cover.copy.body":
    "Wat je kopieert of bewaart bevat een waarde die op het scherm is afgedekt, of een regel die je eigen patronen niet gelezen hebben. Ze wordt geschreven zoals het programma haar afdrukte, waar andere programma's haar kunnen lezen.",
  "cover.copy.yes": "Kopiëren",
  "cover.copy.no": "Niet kopiëren",
  "cover.pattern.invalid":
    "Het patroon {pattern} is geen reguliere expressie die Tervin kan lezen, dus er wordt niets door afgedekt.",
  "cover.pattern.stopped":
    "Het patroon {pattern} duurde langer dan 2 seconden en is gestopt. Er wordt niets door afgedekt tot je het verandert of Tervin herstart.",
  "cover.pattern.unavailable":
    "Het patroon {pattern} kon niet uitgevoerd worden, dus er wordt niets door afgedekt tot je het verandert of Tervin herstart.",
  "cover.settings.switch": "Sleutels, tokens en wachtwoorden afdekken",
  "cover.settings.switch.hint":
    "In de terminal, programma's op volledig scherm, opdrachtkaarten, Geschiedenis, zoeken en gekopieerde tekst. Een druk toont er een 10 seconden, en bij kopiëren wordt eerst gevraagd.",
  "cover.settings.hint":
    "Dit verandert wat er getekend wordt en verder niets. Het programma drukte de waarde wel af, ze is nog steeds vastgelegd in Geschiedenis, en agents en scripts lezen haar als voorheen. Een waarde wordt gevonden aan haar vorm, dus een patroon kan er een missen. Goedkeuringen, Threads van agents, Review en de bestandseditor worden niet afgedekt.",
  "cover.settings.patterns":
    "Je eigen patronen · één reguliere expressie per regel, bewaard als gewone tekst, dus schrijf de vorm van een waarde en niet de waarde zelf",
  "dictation.off":
    "Dicteren staat uit, dus de microfoon is niet geopend. Zet het aan in Instellingen, Weergave, Dicteren.",
  "dictation.nowhere":
    "Dicteer vanuit het onderdeel Terminal, in het berichtveld of bij de prompt van een paneel.",
  "dictation.noPrompt":
    "Dit paneel staat niet bij een prompt die Tervin kan zien, en een programma leest woorden als toetsen, dus er is niets getypt. Dicteer in het berichtveld, lees het na en druk dan op Typen.",
  "dictation.password":
    "Dit paneel leest iets wat het niet toont, zoals een wachtwoord. De microfoon is uit en er is niets getypt.",
  "dictation.gone": "Er is daar niets om in te dicteren, dus er is niets getypt.",
  "dictation.paneGone":
    "Het paneel waarin je dicteerde is geëindigd. De microfoon is uit en de woorden zijn niet bewaard.",
  "dictation.limit": "De microfoon sluit na twee minuten. Druk opnieuw om door te gaan.",
  "dictation.microphone": "De microfoon stopte vanzelf, zoals wanneer een headset afgezet wordt.",
  "dictation.failed": "macOS luistert niet meer: {reason}",
  "dictation.nothing": "Er zijn geen woorden gehoord.",
  "dictation.unheard":
    "Dit venster kon de antwoorden van de spraakherkenning niet horen, dus de microfoon is niet geopend.",
  "dictation.stillOn":
    "Tervin kon de microfoon niet sluiten: {reason}. Hij sluit vanzelf twee minuten nadat hij openging.",
  "dictation.mark.asking": "De microfoon wordt geopend",
  "dictation.mark.on": "Microfoon aan",
  "dictation.mark.closing": "Microfoon uit, laatste woorden",
  "dictation.mark.composer": "voor het berichtveld",
  "dictation.mark.pane": "voor de prompt van dit paneel",
  "dictation.mark.stop": "Stoppen",
  "dictation.mark.discard": "Weggooien",
  "dictation.mark.cancel": "Annuleren",
  "dictation.button": "Dicteren",
  "dictation.button.stop": "Stoppen met dicteren",
  "dictation.settings": "Dicteren",
  "dictation.settings.hint":
    "macOS maakt op deze Mac tekst van wat je zegt. Een taal die het alleen kan herkennen door het geluid naar Apple te sturen wordt geweigerd. Tervin bewaart geen geluid en downloadt niets.",
  "dictation.settings.programs":
    "macOS vraagt het je de eerste keer twee keer. Zodra het Tervin de microfoon laat gebruiken, kan een programma in een paneel, ook een agent, hem ook gebruiken, en macOS vraagt het niet opnieuw.",
  "dictation.settings.switch": "Dicteren aanbieden",
  "dictation.settings.switch.hint":
    "Een druk opent de microfoon, en een tweede druk, Escape of twee minuten sluit hem. De woorden wachten in het berichtveld of bij de prompt en worden niet verstuurd.",
  "dictation.settings.language": "Taal voor dicteren",
  "dictation.settings.language.why":
    "Alleen de talen die macOS op deze Mac herkent. Voeg er een toe in Systeeminstellingen, Toetsenbord, Dicteren.",
  "dictation.settings.own": "De taal van deze Mac",
  "dictation.settings.absent": "{language} (niet op deze Mac)",
  "dictation.settings.elsewhere":
    "{n, plural, one {Nog één taal is} other {Nog # talen zijn}} weggelaten, omdat macOS het geluid naar Apple zou sturen.",
  "pane.mouse.keep": "De muis hier weghouden bij programma's",
  "pane.mouse.give": "Programma's hier de muis laten gebruiken",
  "pane.mouse.kept": "Programma's in dit paneel krijgen de muis niet meer: slepen selecteert tekst.",
  "pane.mouse.given": "Programma's in dit paneel krijgen de muis weer als ze erom vragen.",
  "pane.mouse.none": "Er is hier geen terminal waarvan de muis te veranderen is.",
  "pane.duplicate.noCommand":
    "Er is niets gedupliceerd. Tervin heeft geen opdracht meer die de host van dit paneel bereikt, en een shell hier zou op deze machine zijn.",
  "pane.link.remoteFile":
    "Dat bestand staat op de host van het paneel. Tervin opende niets, want hetzelfde pad op deze machine is een ander bestand.",
  "pane.attachScreen": "Laat een agent dit scherm één keer lezen of volgen",
  "pane.attachScreen.noTerminal": "Dit paneel heeft geen lopende terminal om te lezen.",
  "pane.attachScreen.done":
    "Binnen vijf minuten kan een agent dit scherm één keer krijgen met tervin ctl read-screen, of het paneel één keer op tekst volgen met wait-text, dat alleen ja of nee te horen krijgt.",
  "pane.watchScreen.began":
    "Een agent let in een paneel dat je bijvoegde op een tekst. In het menu ervan staat Dit scherm terugnemen.",
  "pane.takeScreenBack": "Dit scherm terugnemen",
  "pane.takeScreenBack.done": "Geen agent kan dat scherm nu lezen of volgen.",
  "pane.takeScreenBack.late":
    "Er was niets om terug te nemen: een agent had het al gebruikt, of er waren vijf minuten voorbij.",
  "explorer.copyPath": "Pad kopiëren",
  "explorer.menu.label": "Acties voor {name}",
  "explorer.menu.open": "Openen",
  "explorer.menu.insert": "Pad invoegen in terminal",
  "explorer.menu.agent": "Bij een prompt voor een agent voegen",
  "card.menu.agent": "Bij een prompt voor een agent voegen",
  "explorer.menu.file": "Nieuw bestand",
  "explorer.menu.folder": "Nieuwe map",
  "explorer.menu.rename": "Hernoemen",
  "explorer.menu.trash": "Verplaatsen naar de prullenmand",
  "explorer.change.trash.go": "Verplaatsen naar de prullenmand",
  "explorer.new": "Nieuw",
  "explorer.new.why": "Maak een bestand of een map in {name}.",
  "explorer.change.name": "Naam",
  "explorer.change.cancel": "Annuleren",
  "explorer.change.keep": "Behouden",
  "explorer.change.file.title": "Nieuw bestand in",
  "explorer.change.file.go": "Het bestand maken",
  "explorer.change.folder.title": "Nieuwe map in",
  "explorer.change.folder.go": "De map maken",
  "explorer.change.rename.title": "Hernoemen",
  "explorer.change.rename.go": "Hernoemen",
  "explorer.change.trash.title": "Naar de prullenmand:",
  "explorer.change.trash.folder": "en alles erin.",
  "explorer.change.trash.unsaved":
    "{n, plural, one {Hier is een bewerking die niet bewaard is, en die gaat ook weg. Ze staat in geen bestand, dus Tervin kan haar niet terughalen.} other {Hier zijn # bewerkingen die niet bewaard zijn, en die gaan ook weg. Ze staan in geen bestand, dus Tervin kan ze niet terughalen.}}",
  "explorer.change.rename.unsaved":
    "{n, plural, one {Hier is een bewerking die niet bewaard is. Ze gaat met het bestand mee naar de nieuwe naam en is dan nog steeds niet bewaard.} other {Hier zijn # bewerkingen die niet bewaard zijn. Ze gaan met hun bestanden mee naar de nieuwe naam en zijn dan nog steeds niet bewaard.}}",
  "explorer.change.busy": "Gevraagd, en er wordt op antwoord gewacht.",
  "explorer.change.needsName": "Typ eerst een nieuwe naam.",
  "explorer.change.reads": "De naam bevat een verborgen teken:",
  "explorer.change.editLeft":
    "Tervin houdt nog een niet-bewaarde bewerking vast onder {path}, waar nu geen bestand is. Maak een bestand met die naam en open het om de bewerking terug te krijgen.",
  "explorer.change.editThere":
    "Er is niets hernoemd. Tervin houdt nog een niet-bewaarde bewerking vast onder die naam, en deze zou haar vervangen.",
  "explorer.menu.insert.nopane": "Er is geen paneel open, dus het pad kan nergens geschreven worden.",
  "explorer.copyPath.why": "Het pad naar {name} kopiëren.",
  "explorer.copyPath.done": "{path} gekopieerd.",
  "explorer.copyPath.refused":
    "Het klembord weigerde de tekst, dus er is niets gekopieerd. Het pad staat in de tooltip van deze rij.",
  "explorer.footer.click":
    "Een klik opent het bestand in een zijpaneel: markdown opgemaakt, een afbeelding of PDF getoond, al het andere als eigen tekst, te bewerken waar Tervin het kan schrijven.",
  "explorer.footer.menu":
    "Klik met rechts op een rij, of druk op Shift-F10, om te openen, kopiëren, invoegen, tonen, maken, hernoemen of weg te gooien. Invoegen typt het pad bij de prompt, zonder Return.",
  "viewer.document": "Document",
  "viewer.file": "Bestand",
  "viewer.picture": "Afbeelding",
  "viewer.bytes": " · {n} bytes",
  "viewer.back": "Terug",
  "viewer.split.why":
    "Toon dit bestand in een paneel naast het paneel in focus. Een niet-bewaarde bewerking gaat mee.",
  "viewer.save.otherView": "het is hier twee keer open, en de taalserver werkt met het andere",
  "threadPane.name": "Gesprek",
  "threadPane.reading": "Deze Thread wordt gelezen…",
  "threadPane.missing":
    "Deze Thread is hier niet. Hij is vergeten, hij is te oud geworden voor de geschiedenis, of hij is door een andere kopie van Tervin vastgelegd. Het paneel blijft: sluit het als je ermee klaar bent.",
  "threadPane.unread": "Deze Thread kon niet gelezen worden: {reason}",
  "threadPane.deaf":
    "Deze Thread neemt nu geen bericht aan: de agent ervan loopt niet. Wat je typt blijft hier bewaard, en er wordt niets verstuurd.",
  "threadPane.astray":
    "Dit is gericht aan “{title}”, en dit paneel stuurt alleen naar zijn eigen Thread. Verstuur het vanuit het vak onder de terminals, of haal de @naam eruit.",
  "threadPane.notTerminal":
    "Dit paneel toont het gesprek van een agent, geen terminal. Geef eerst een terminal de focus.",
  "threadPane.noFind": "Zoeken werkt in een terminal of een bestand, en dit paneel toont een gesprek.",
  "pagePane.name": "Webpagina",
  "pagePane.bar": "Deze pagina",
  "pagePane.back": "Terug",
  "pagePane.forward": "Vooruit",
  "pagePane.reload": "Herladen",
  "pagePane.stop": "Laden stoppen",
  "pagePane.opening": "Wordt geopend…",
  "pagePane.local": "Webpagina op deze Mac",
  "pagePane.internet": "Internetpagina",
  "pagePane.keys": "Toetsen gaan naar de pagina. ⌘L haalt ze terug",
  "pagePane.hidden":
    "De pagina is verborgen zolang er iets overheen staat, of een deel van dit paneel uit beeld is. Druk hier op Return om erin te typen zodra ze terug is.",
  "pagePane.gone": "De pagina is gesloten. Er is niets van bewaard.",
  "pagePane.again": "Opnieuw openen",
  "pagePane.notKept":
    "Tervin schrijft niet op waar je op internet was, dus het adres van deze pagina is hier niet meer. Voer het in om de pagina weer te openen.",
  "pagePane.address": "Adres",
  "pagePane.open": "Openen",
  "pagePane.notTerminal": "Dit paneel toont een webpagina, geen terminal. Geef eerst een terminal de focus.",
  "pagePane.noFind": "Zoeken werkt in een terminal of een bestand, en dit paneel toont een webpagina.",
  "previews.split.why": "Open dit adres opnieuw in een paneel naast het paneel in focus. Dit venster blijft.",
  "filePane.unsaved": "Niet bewaard",
  "filePane.kept":
    "De niet-bewaarde tekst van {path} blijft in dit venster tot Tervin stopt. Open het bestand opnieuw om hem te bewaren.",
  "filePane.notTerminal": "Dit paneel toont een bestand, geen terminal. Geef eerst een terminal de focus.",
  "filePane.noFind": "Dit bestand is niet open in een editor, dus er is hier niets om te doorzoeken.",
  "viewer.closeAll": "{n, plural, one {Sluiten} other {Alle # sluiten}}",
  "viewer.tabs.label": "Bestanden die in dit zijpaneel open zijn",
  "viewer.tabs.close": "{name} sluiten",
  "viewer.changed.reloaded": "Dit bestand is op schijf veranderd en opnieuw geladen.",
  "viewer.changed.goneClean": "Dit bestand staat niet meer op schijf. Dit is wat erin stond.",
  "viewer.changed.gone": "Dit bestand staat niet meer op schijf. Je bewerking is er nog.",
  "viewer.changed.conflict": "Dit bestand veranderde op schijf terwijl je het bewerkte.",
  "viewer.changed.counts":
    "Op schijf {added, plural, one {# regel} other {# regels}} toegevoegd en {removed, plural, one {# verwijderd} other {# verwijderd}}.",
  "viewer.changed.reading": "De versie op schijf wordt gelezen…",
  "viewer.changed.others":
    "{n, plural, one {# ander open bestand is op schijf veranderd} other {# andere open bestanden zijn op schijf veranderd}}: {names}.",
  "viewer.changed.notWatched":
    "Tervin let niet op dit bestand, dus het kan niet zeggen of het verandert: {reason} Bij bewaren wordt nog steeds het hele bestand vergeleken en nog steeds geweigerd de bewerking van een ander te overschrijven.",
  "viewer.keepMine": "Die van mij houden",
  "viewer.keepMine.why":
    "Houdt je bewerking en maakt de versie op schijf tot wat bewaren zou vervangen. Er wordt niets geschreven tot je op Bewaren drukt.",
  "viewer.takeTheirs": "Die van schijf nemen",
  "viewer.takeTheirs.why": "Vervangt je bewerking door de versie op schijf; er wordt om bevestiging gevraagd",
  "viewer.takeTheirs.ask":
    "De versie op schijf nemen? Je bewerking gaat weg, en Tervin kan haar niet terughalen.",
  "viewer.takeTheirs.confirm": "Die van schijf nemen",
  "viewer.takeTheirs.cancel": "Die van mij houden",
  "viewer.compare": "Vergelijken",
  "viewer.compare.close": "Terug naar het bestand",
  "viewer.compare.why":
    "Toont je bewerking en de versie op schijf naast elkaar. Geen van beide wordt geschreven.",
  "viewer.compare.mine": "Jouw bewerking",
  "viewer.compare.theirs": "Op schijf",
  "viewer.reading": "Wordt gelezen…",
  "viewer.mode.label": "Hoe dit bestand getoond wordt",
  "viewer.mode.edit": "Bewerken",
  "viewer.mode.edit.why": "De tekens in het bestand, in een vak waarin je kunt typen",
  "viewer.mode.preview": "Voorbeeld",
  "viewer.mode.preview.why": "Het document dat die tekens maken, met je niet-bewaarde bewerking erbij",
  "viewer.discard.ask": "Deze bewerking weggooien? Tervin kan haar niet terughalen.",
  "viewer.discard.confirm": "Weggooien",
  "viewer.discard.cancel": "Behouden",
  "viewer.discard": "De bewerking weggooien",
  "viewer.discard.why": "Gooit deze bewerking weg; er wordt om bevestiging gevraagd",
  "viewer.state.edited": "Deze bewerking staat nog niet in het bestand.",
  "viewer.state.saved": "Het bestand is gelijk aan wat er op het scherm staat.",
  "viewer.save": "Bewaren",
  "viewer.saving": "Wordt bewaard…",
  "viewer.save.why": "Schrijf dit terug naar {path}, over wat er staat heen",
  "viewer.save.nothing": "Er is nog niets veranderd",
  "plan.save.unchanged": "Er is nog niets veranderd",
  "viewer.save.unformatted": "Het is niet opgemaakt: {why}",
  "viewer.autosave.done": "Vanzelf bewaard.",
  "viewer.autosave.held":
    "Het wordt niet vanzelf bewaard, omdat het bestand niet is waar deze bewerking mee begon, of omdat het laatste bewaren geweigerd is. Druk op Bewaren om het te proberen.",
  "viewer.picture.damaged": "De afbeelding is beschadigd of van een soort die dit venster niet kan tekenen.",
  "viewer.pdf.page": "Pagina {page} van {pages}",
  "viewer.pdf.previous": "Vorige pagina",
  "viewer.pdf.next": "Volgende pagina",
  "viewer.code.prompt": "Bij de prompt zetten",
  "viewer.code.prompt.why":
    "Typt dit bij de prompt van het paneel in focus en sluit dit zijpaneel. Er wordt geen Return meegestuurd; de toetskoppelingen van je shell gelden.",
  "viewer.code.noPane": "Er is geen paneel om dit in te typen.",
  "viewer.code.password":
    "Het paneel in focus leest invoer die het niet toont, zoals een wachtwoord, dus daar is niets getypt.",
  "viewer.code.noPrompt":
    "Tervin ziet geen prompt in het paneel in focus: er leest misschien een programma, of de shell ervan zegt niet waar zijn prompt is. Er is niets getypt.",
  "viewer.code.lines":
    "Dit blok is meer dan één regel, en een shell voert elke regel uit die op een regeleinde eindigt, dus er is niets getypt. Selecteer de regel die je wilt en kopieer hem.",
  "viewer.diagram.alt": "Een diagram getekend uit de Mermaid-tekst in dit bestand, die Bewerken toont",
  "viewer.diagram.broken": "Niet getekend, dus de tekst wordt getoond. {why}",
  "viewer.editable.label": "{name}, te bewerken",
  "viewer.refused.copyPath": "Pad kopiëren",
  "viewer.refused.copyPath.why": "Kopieert {path} zodat je het elders kunt openen",
  "viewer.find": "Zoeken",
  "viewer.vim.missing":
    "Vim-toetsen staan aan in Instellingen en zijn niet geladen, dus deze editor heeft ze niet.",
  "viewer.find.why": "Zoeken en vervangen in dit bestand",
  "viewer.language.none": "Platte tekst",
  "viewer.language.none.why":
    "Tervin heeft geen grammatica voor dit soort bestand, dus het is niet gekleurd. Het bestand verandert er in geen geval door.",
  "viewer.language.why":
    "Gelezen als {name}, gekozen op de naam van dit bestand. De kleur komt daaruit en verder is er niets gecontroleerd.",
  "viewer.footer.editor":
    "Een niet-bewaarde bewerking blijft bestaan terwijl je andere bestanden bekijkt en terwijl dit zijpaneel gesloten is, en komt terug als het bestand terugkomt. De kleur komt van een grammatica: de naam van het bestand kiest er een uit een vaste tabel, een naam die er niet in staat wordt niet gekleurd, en Tervin controleert niet of het bestand compileert. Wat een taalserver zegt die je aanzette staat in de balk hierboven.",
  "viewer.footer.editor.press": "Er wordt niets geschreven tot je op Bewaren drukt.",
  "viewer.footer.editor.autosave":
    "Een bewerking wordt geschreven een seconde nadat je stopt met typen, zolang dit bestand in beeld is. Niet als het bestand op schijf veranderd is.",
  "viewer.footer.picture":
    "Gelezen toen het geopend werd. Een wijziging van het bestand zie je als je het opnieuw opent.",
  "viewer.footer.svg":
    "De afbeelding die deze tekst tekent. Er wordt geen script in uitgevoerd, en niets wat ze noemt wordt opgehaald.",
  "viewer.footer.pdf":
    "Elke pagina wordt als afbeelding getekend. Links, notities en formuliervelden worden niet getekend, niets in het bestand wordt uitgevoerd, en de tekst ervan is hier niet te selecteren.",
  "viewer.footer.rendered.edit": "je niet-bewaarde bewerking",
  "viewer.footer.rendered.file": "de eigen tekst van het bestand",
  "viewer.footer.rendered":
    "Opgemaakt uit {from}. HTML staat er zoals geschreven en wordt niet getekend, afbeeldingen worden genoemd en niet opgehaald, en een link opent via Tervin (in je browser, in je editor, of hier) en nooit in dit venster.",
  "viewer.footer.plain":
    "Niets is per taal gekleurd: in welke taal een bestand is zou een gok op de naam zijn, en Tervin kleurt geen gok.",
  "viewer.footer.noEditor":
    " Hier is geen editor: schrijven naar dit bestand was niet mogelijk, en de reden staat hierboven.",
  "viewer.noNewline": "Geen regeleinde aan het eind van het bestand.",
  "lsp.label": "Taalserver",
  "lsp.off": "Fouten, uitleg bij de cursor en naar definitie gaan met {server} staan uit voor dit project.",
  "lsp.absent": "Geen fouten, uitleg of definities hier: {why}",
  "lsp.idle": "{server} staat aan voor dit project en loopt niet.",
  "lsp.starting": "{server} start.",
  "lsp.stopped": "{server} is gestopt, dus niets controleert dit bestand: {why}",
  "lsp.waiting": "{server} loopt en heeft nog niets over deze tekst geantwoord.",
  "lsp.busy": "Hij is nog bezig: {what}.",
  "lsp.nothing": "{server} meldde niets over deze tekst.",
  "lsp.nothingYet": "{server} heeft tot nu toe niets over deze tekst gemeld.",
  "lsp.counts":
    "{server}: {errors, plural, one {# fout} other {# fouten}}, {warnings, plural, one {# waarschuwing} other {# waarschuwingen}}, {notes, plural, one {# opmerking} other {# opmerkingen}} in deze tekst.",
  "lsp.unnumbered": "Hij zegt niet over welke bewerking zijn meldingen gaan, dus het kan een eerdere zijn.",
  "lsp.notRead": "De taalserver heeft deze tekst nog niet gelezen. Probeer het zo weer.",
  "lsp.moved": "De tekst veranderde terwijl de taalserver antwoordde.",
  "lsp.said": "{server} zegt: {words}",
  "lsp.refused": "{server} vroeg Tervin om {what}. Tervin weigerde.",
  "lsp.severity.error": "Fout",
  "lsp.severity.warning": "Waarschuwing",
  "lsp.severity.information": "Opmerking",
  "lsp.severity.hint": "Hint",
  "lsp.list.show": "De lijst tonen",
  "lsp.list.hide": "De lijst verbergen",
  "lsp.list.more": "{n, plural, one {# andere staat} other {# andere staan}} niet in de lijst.",
  "lsp.describe": "Uitleg",
  "lsp.describe.why": "Wat de taalserver zegt over de naam bij de cursor",
  "lsp.describe.none": "De taalserver heeft niets over deze plaats te zeggen.",
  "lsp.define": "Naar definitie",
  "lsp.define.why": "Opent waar de naam bij de cursor gedefinieerd is ({key} in de editor)",
  "lsp.define.none": "De taalserver vond geen definitie voor deze plaats.",
  "lsp.define.closed": "Niet geopend: {why}",
  "lsp.format.none": "Tervin heeft geen taalserver voor dit soort bestand.",
  "lsp.format.notRunning": "{server} loopt niet voor dit project.",
  "lsp.format.cannot": "{server} zegt dat hij niet opmaakt.",
  "lsp.format.notYet": "Tervin heeft nog niet naar de taalserver van dit bestand gezocht.",
  "lsp.format.outside": "{server} vroeg om regels te veranderen die dit bestand niet heeft.",
  "lsp.format.large": "Opgemaakt zou het groter zijn dan dit zijpaneel bewaart.",
  "lsp.format.slow": "{server} antwoordde niet op tijd.",
  "lsp.look": "Opnieuw zoeken",
  "lsp.turnOn": "Aanzetten…",
  "lsp.turnOff": "Uitzetten",
  "lsp.turnOff.why": "Stopt hem, en vergeet je ja voor dit project",
  "lsp.again": "Opnieuw starten",
  "lsp.consent.what":
    "{server} starten voor dit project? Tervin start hem nu, en elke keer dat je hier een bestand opent dat hij leest, tot je hem uitzet.",
  "lsp.consent.program": "Programma",
  "lsp.consent.real": "En dat is",
  "lsp.consent.args": "Argumenten",
  "lsp.consent.noArgs": "geen",
  "lsp.consent.folder": "Map",
  "lsp.consent.can":
    "Hij loopt met jouw rechten: hij kan code van dit project uitvoeren en het netwerk gebruiken, en Tervin let daar niet op en houdt het niet tegen. Hij krijgt de tekst van de bestanden die je hier opent, ook niet-bewaarde bewerkingen.",
  "lsp.consent.yes": "Starten voor dit project",
  "lsp.consent.no": "Niet nu",
  "viewer.link.external": "Opent {url} in je browser, of in het programma dat je daarvoor koos",
  "viewer.link.here": "Opent {path} hier",
  "viewer.link.anchor": "Gaat naar die plaats in dit document",
  "viewer.link.noOpener": "{url} kon niet geopend worden: deze build heeft geen opener.",
  "review.count": "{n, plural, one {# wijzigingenset} other {# wijzigingensets}}",
  "review.position": "Bestand {i} van {n}",
  "review.more": "{n, plural, one {Nog # bestand tonen} other {Nog # bestanden tonen}}",
  "review.scopeWord.uncommitted": "Niet gecommit",
  "review.refresh": "Vernieuwen",
  "review.refresh.busy": "Wordt vernieuwd",
  "review.notice.noChangeInScope":
    "{path} heeft geen wijziging die niet gecommit is. Review toont wat die wel heeft.",
  "review.notice.worktreeGone":
    "De eigen kopie van de repo van die agent is niet meer open. Review toont de projectmap.",
  "review.changedBy": "gewijzigd door {who}",
  "review.changedBy.none": "geen agent meldde het gewijzigd te hebben",
  "review.empty.worktree":
    "Geen wijzigingen in {branch} die niet gecommit zijn. Werk dat die agent op de branch committe wordt hier niet getoond.",
  "review.empty.committed":
    "Geen wijzigingen in {branch} die niet gecommit zijn. Wat de branch committe staat hierboven.",
  "review.empty.project":
    "Geen kopie van de repo in deze lijst heeft er een. De kopie van een Task staat niet in deze lijst: ze wordt getoond zodra de Task in review is en hierboven gekozen is. Tervin commit nooit namens jou.",
  "review.acceptFile": "Bestand accepteren",
  "review.rejectFile": "Bestand afwijzen",
  "review.acceptHunk": "Hunk accepteren",
  "review.rejectHunk": "Hunk afwijzen",
  "review.reject.hunk.confirm":
    "Deze hunk van {path} weggooien? Hij zit in geen commit en niet in de index, dus Tervin kan hem niet terughalen.",
  "review.acceptAll": "{n, plural, one {# bestand accepteren} other {Alle # bestanden accepteren}}",
  "review.rejectAll": "Alles afwijzen",
  "review.reject.file.confirm":
    "De wijzigingen aan {path} weggooien die niet geaccepteerd zijn? Ze zitten in geen commit en niet in de index, dus Tervin kan ze niet terughalen.",
  "review.reject.all.confirm":
    "De wijzigingen weggooien die niet geaccepteerd zijn in {n, plural, one {# bestand} other {# bestanden}}? Ze zitten in geen commit en niet in de index, dus Tervin kan ze niet terughalen.",
  "review.reject.do": "Weggooien",
  "review.reject.cancel": "Annuleren",
  "review.applying": "Wordt toegepast",
  "review.applied": "{done} van {n, plural, one {# bestand} other {# bestanden}} toegepast.",
  "review.failed": "{path} is niet toegepast: {reason}",
  "review.changedSince":
    "het veranderde nadat Review het las. Bekijk het opnieuw voordat je het accepteert of afwijst.",
  "review.nothingToAccept":
    "Hier is niets te accepteren: elke wijziging is gestaged, of zit in een bestand dat Tervin niet kan stagen.",
  "review.accepted": "Elke wijziging aan dit bestand is gestaged.",
  "review.cannot.untracked":
    "git volgt dit bestand nog niet, dus Tervin kan het niet stagen of weggooien. Gebruik git add, of verwijder het, in een shell.",
  "review.cannot.outside":
    "Tervin maakte deze kopie van de repo niet, dus het staget er niets in en gooit er niets in weg. Gebruik git in een shell.",
  "review.cannot.binary": "Tervin kan een binair bestand niet stagen of weggooien. Gebruik git in een shell.",
  "review.cannot.unmerged": "Dit bestand heeft een mergeconflict. Los het op onder Conflicten, hierboven.",
  "review.binary": "{path} is een binair bestand. Tervin toont dat het veranderd is, niet hoe.",
  "review.tests": "Tests: {passed} geslaagd, {failed} mislukt",
  "review.tests.skipped": ", {n} overgeslagen",
  "review.tests.from": "laatste run die deze agent vastlegde: {command}",
  "review.tests.show": "Mislukte test tonen",
  "review.attribution.noMerge": "Tervin merget deze niet.",
  "review.attribution.fileLevel":
    "De toeschrijving is per bestand: de gebeurtenissen noemen het bestand dat veranderde, niet de regels.",
  "review.attribution.fileLevel.overlap":
    "De toeschrijving is per bestand: de gebeurtenissen noemen het bestand dat veranderde, niet de regels, dus dit is hetzelfde bestand en niet per se dezelfde plek.",
  "connections.forwards.idle": "Starten opent één ssh-verbinding met elke forward die hierboven staat.",
  "connections.shortcut.palette": "Verbindingen in het opdrachtenpalet",
  "palette.id.fixed": "Vast: het is de bestandsnaam en wat de werkruimte bewaart.",
  "palette.id.new": "De bestandsnaam die een export schrijft, en wat de werkruimte bewaart.",
  "settings.acp.addedRunner":
    "{name} toegevoegd. {runner} is gevonden; dit profiel toevoegen heeft {package} niet uitgevoerd.",
  "settings.acp.replaces":
    "Je hebt al een profiel waar deze naam bij hoort, {name}. Toevoegen vervangt het, met zijn opdracht, omgeving en instellingen.",
  "settings.acp.thePackage": "het pakket dat het noemt",
  "settings.acp.unconfirmed": "Tervin kon niet bevestigen dat de opdracht werkt.",
  "settings.binding.noChord":
    "Leg eerst een toetscombinatie of reeks vast: de koppeling heeft niets om op af te gaan.",
  "settings.binding.pressChord": "Druk op de toetscombinatie. Escape annuleert.",
  "settings.binding.pressFirst": "Druk op de eerste combinatie van de reeks. Escape annuleert.",
  "settings.composer.emacs": "Emacs / readline",
  "settings.composer.emacs.note":
    "Onbekende toetsen bereiken het systeem nog steeds, dus dode toetsen en IME-invoer blijven werken.",
  "settings.composer.emacs.why": "C-a, C-e, C-k, C-u, C-w, C-y, M-b, M-f: wat je shell doet.",
  "settings.composer.native": "Systeem",
  "settings.composer.native.note":
    "Er worden geen toetsen opgeëist. Kies een modus als je handen er een verwachten.",
  "settings.composer.native.why": "Precies wat elk ander tekstveld op dit systeem doet.",
  "settings.composer.vim": "Vim",
  "settings.composer.vim.note":
    "Escape verlaat de invoegmodus. Het berichtveld toont NORMAL of INSERT, want een modus die je niet ziet is erger dan geen modi.",
  "settings.composer.vim.why":
    "Normale modus en invoegmodus, met de bewegingen en operatoren die het meeste werk doen.",
  "settings.discovered.found": "Gevonden",
  "settings.discovered.runnerFound": "{runner} gevonden",
  "settings.discovered.runnerFound.why":
    "Tervin vond {runner}, dat {name} ophaalt en uitvoert. Of dat lukt is niet gecontroleerd.",
  "settings.discovered.runnerAbsent.why":
    "Tervin vond {runner} niet, dat {name} ophaalt en uitvoert. De notitie hieronder zegt waarnaar gezocht is.",
  "settings.tools.runner": "{runner}, voor {name}",
  "settings.discovered.foundNotReady": "Gevonden, niet klaar",
  "settings.discovered.notFound": "Niet gevonden",
  "settings.discovered.unproven": "Kon niet gecontroleerd worden",
  "settings.discovered.checked": "Gecontroleerd {time}",
  "settings.label.announcing": "Terminaluitvoer wordt voorgelezen",
  "settings.label.notAnnouncing": "Terminaluitvoer wordt niet voorgelezen",
  "settings.notice.fallbackCleared":
    "De vastgelegde terugval is gewist. Panelen die je vanaf nu opent proberen WebGL weer; de open panelen houden de renderer die ze hebben.",
  "settings.notice.pasteHistoryEmptied": "De plakgeschiedenis is geleegd. Er wordt niets meer bewaard.",
  "settings.notice.rendererAutomatic":
    "De keuze van de renderer staat weer op automatisch, en een eerder vastgelegde stap terug is gewist.",
  "settings.notice.sessionDeleted": "De bewaarde indeling en terminaluitvoer zijn verwijderd.",
  "settings.notice.sessionNotDeleted":
    "De bewaarde indeling en terminaluitvoer zijn niet allemaal verwijderd, dus er kan nog iets op deze Mac staan. Tervin probeert het opnieuw telkens als het anders bewaard zou hebben. De reden: {reason}",
  "settings.notice.reopenNotStored":
    "Laatste sessie heropenen kon niet bewaard worden, dus de volgende start volgt misschien de eerdere instelling. Stond die uit, dan verwijdert de start de bewaarde indeling en terminaluitvoer. Zet de schakelaar nog eens om om het opnieuw te proberen. De reden: {reason}",
  "settings.profile.loginShell": "je loginshell",
  "settings.placeholder.yourLoginShell": "je loginshell",
  "settings.profile.needsName": "Een terminalprofiel heeft een naam nodig. Die toont de kiezer.",
  "settings.profile.unreadable":
    "Tervin kon je terminalprofielen niet lezen. De reden staat in de strook met meldingen; hier is niets veranderd.",
  "settings.renderer.auto": "Automatisch",
  "settings.renderer.auto.why": "WebGL, met vanzelf een stap terug als een sessie het niet overleeft.",
  "settings.renderer.dom.why": "De ingebouwde renderer van xterm. De tragere van de twee, en die zonder GPU.",
  "settings.renderer.none": "Nog geen paneel heeft een renderer, dus er is niets te melden.",
  "settings.renderer.webgl.why": "De snelste, en de enige die het venster mee kan laten omvallen.",
  "settings.newTab.terminal": "Terminal",
  "settings.newTab.worktree": "Git-worktree",
  "settings.newTab.gone": "een indeling die er niet meer is",
  "settings.newTab.why":
    "Wat Nieuwe tab opent. Nieuwe terminal en de knop + openen altijd een terminal. Een indeling uit deze lijst is er een die je bewaarde; de opdrachten ervan worden getypt of eerst aan je getoond, zoals wanneer je haar zelf opent.",
  "settings.folder.default": "Standaard",
  "settings.folder.focused": "Waar je werkt",
  "settings.folder.project": "Het open project",
  "settings.folder.home": "Je thuismap",
  "settings.folder.choose": "Kies een map…",
  "template.pickFolder": "Kies een map…",
  "settings.folder.why":
    "Standaard is de map van je standaardterminalprofiel. Zonder zo'n profiel beginnen een tab en een paneel waar je werkt, en een venster in het open project. Is een map die je hier kiest er niet meer, dan begint de terminal in het open project.",
  "settings.label.newTabOpens": "Nieuwe tab opent",
  "settings.label.newWindowFolder": "Nieuw venster begint in",
  "settings.label.newTabFolder": "Nieuwe tab begint in",
  "settings.label.newPaneFolder": "Nieuw paneel begint in",
  "settings.newTerminal.tab": "De knop + en Nieuwe terminal openen een nieuwe tab met een shell erin.",
  "settings.newTerminal.pane": "De knop + en Nieuwe terminal splitsen het paneel in focus.",
  "settings.newTerminal.window": "De knop + en Nieuwe terminal openen nog een venster met een shell erin.",
  "settings.title.useAsDefault": "Als standaard gebruiken",
  "triggers.consent.given": "De .tervin/ van dit project is goedgekeurd.",
  "triggers.consent.none": "De .tervin/ van dit project is niet goedgekeurd.",
  "triggers.consent.otherFiles":
    "De .tervin/ van dit project is goedgekeurd, en deze triggers zijn uit andere bestanden gelezen dan de goedgekeurde.",
  "triggers.consent.stale":
    "De .tervin/ van dit project was goedgekeurd en is sindsdien veranderd, dus het antwoord dekt haar niet meer.",
  "triggers.notOffered.highlight":
    "De gevonden regel in het paneel markeren gebeurt nergens in deze build. Het teken dat een treffer achterlaat is het lijntje boven de notitie op het Block, en dat is de actie hierboven.",
  "connections.field.arrangementName": "Naam van de opstelling",
  "connections.field.connectionName": "Naam van de verbinding",
  "connections.label.launchConfigurations": "Startconfiguraties",
  "connections.label.savedConnections": "Bewaarde verbindingen",
  "connections.label.shells": "Shells",
  "connections.label.sshHosts": "SSH-hosts",
  "connections.label.tmux": "tmux",
  "connections.label.wsl": "WSL",
  "connections.placeholder.commandToTypeHere": "Opdracht om hier te typen (optioneel)",
  "connections.placeholder.name": "Naam",
  "connections.title.attachAsTabs":
    "Aankoppelen in control mode: een tab per tmux-venster, een splitsing per paneel. De notitie hierboven zegt wat dat dekt.",
  "connections.title.check": "Controleren of deze host op zijn SSH-poort antwoordt",
  "connections.title.connectTime":
    "Tijd om een TCP-verbinding met de SSH-poort te openen, niet de reactietijd van SSH, die SSH niet meldt",
  "connections.title.detach":
    "Koppel de control-mode-verbinding van dit venster los. De sessie en alles erin loopt door onder tmux.",
  "connections.title.forgetArrangement": "Vergeet deze opstelling. Wat open is verandert niet.",
  "connections.title.forgetConnection": "Vergeet deze bewaarde verbinding. De host zelf blijft zoals hij is.",
  "connections.title.launchArrangement": "Open deze opstelling naast wat al open is",
  "connections.title.name": "Geef deze verbinding een eigen naam, die Tervin bewaart",
  "connections.title.noAnswer":
    "Geen antwoord. Achter een firewall, in slaap of weg: dat is hier niet te onderscheiden",
  "connections.title.refused": "De host antwoordde maar niets luistert op die poort",
  "connections.title.rename": "De naam van deze verbinding veranderen",
  "connections.title.unresolved": "De hostnaam is niet gevonden",
  "host.lost": "Niet verbonden met {host}. Tervin kan die shell nu niet zien.",
  "host.lost.heard": "Niet verbonden met {host}. Laatst gehoord om {at}. Tervin kan die shell nu niet zien.",
  "host.lost.task": "Opnieuw verbinden staat op de kaart van de Task, op het Board.",
  "host.here.files": "Dit zijn bestanden op deze Mac. Dit paneel staat op {host}.",
  "host.here.git": "Dit is Git op deze Mac. Het paneel in focus staat op {host}.",
  "host.here.review":
    "Review leest de checkout van deze Mac. Haal een branch van {host} op om die hier te bekijken.",
  "hostRead.open.files": "Bestanden lezen op {host}",
  "hostRead.open.git": "Git lezen op {host}",
  "hostRead.open.review": "Tonen wat er op {host} veranderd is",
  "hostRead.sheet": "Lezen op {host}",
  "hostRead.sheet.asking": "Je ssh-configuratie wordt gelezen…",
  "hostRead.folder": "Map daar",
  "hostRead.start": "Elk script begint met",
  "hostRead.agree":
    "Er is nog niets verstuurd. Door op Akkoord te drukken laat je elke druk hier een van deze naar {host} sturen, tot Tervin sluit.",
  "hostRead.press": "Akkoord en lezen",
  "hostRead.back": "Deze Mac tonen",
  "hostRead.files": "Bestanden",
  "hostRead.changes": "Wijzigingen",
  "hostRead.search": "Zoeken",
  "hostRead.says": "Wat {host} om {at} antwoordde. Niets daar wordt gevolgd.",
  "hostRead.asking": "{host} wordt gevraagd…",
  "hostRead.busy": "Tervin leest nog van {host}. Druk opnieuw als het antwoord er is.",
  "hostRead.again": "Opnieuw lezen",
  "hostRead.readFolder": "De map lezen",
  "hostRead.readStatus": "Git-status lezen",
  "hostRead.emptyFolder": "Deze map is leeg.",
  "hostRead.clean": "Git daar meldt geen gewijzigd bestand.",
  "hostRead.unopened": "geen bestand dat Tervin kan lezen",
  "hostRead.link": "link",
  "hostRead.words": "{host} doorzoeken",
  "hostRead.inText": "In tekst",
  "hostRead.inNames": "In namen",
  "hostRead.none": "Niets gevonden op {host}, in de map waarin deze shell geopend is.",
  "hostRead.untrackedFolder": "Git daar volgt deze map niet. Open haar onder Bestanden.",
  "hostRead.outside":
    "Dit bestand ligt buiten {folder}, waar deze shell geopend is, en Git daar volgt het niet. Gebruik de shell om het te lezen.",
  "hostRead.close": "Sluiten",
  "hostRead.noDiff": "Git daar meldt geen wijziging in de tekst van dit bestand.",
  "hostRead.binary": "{path} is geen tekst, dus er zijn geen regels om te tekenen.",
  "hostRead.unmerged": "{path} zit in een mergeconflict. Los het daar in de shell op.",
  "host.link.localhost":
    "In dit paneel is localhost {host}, niet deze Mac, dus er is niets geopend. Stuur de poort door in Verbindingen.",
  "host.reconnect": "Opnieuw verbinden",
  "host.reconnecting": "Verbinden…",
  "keptShell.label": "Shells die op een host blijven",
  "keptShell.hint":
    "Bewaard door de eigen tmux van de host, dus ze overleven de verbinding en Tervin. Er wordt niets bereikt tot je op Opnieuw verbinden of Beëindigen drukt. Die tmux bewaart wat je typt een tijd in zijn berichtenlog, ook een wachtwoord.",
  "connections.mosh": "Openen met mosh",
  "tailscale.label": "Tailscale",
  "tailscale.hint":
    "Gelezen met je eigen tailscale als je drukt, en niet eerder. Een machine opent via ssh, zoals elke host.",
  "tailscale.ask": "Machines tonen",
  "tailscale.asking": "Tailscale wordt gevraagd…",
  "tailscale.online": "Tailscale zegt: online",
  "tailscale.offline": "Tailscale zegt: offline",
  "tailscale.unsaid": "Tailscale zei niet of ze online is",
  "tailscale.byAddress": "Openen op adres",
  "tailscale.byAddress.why": "ssh naar {ip}, voor als deze Mac de DNS van Tailscale niet gebruikt",
  "tailscale.none": "Tailscale kent geen andere machine op je tailnet.",
  "tailscale.unreadable": "Niet getoond, omdat naam en adres niet gelezen konden worden: {n}",
  "hostCopy.open": "Bestanden kopiëren",
  "hostCopy.open.why": "Toont eerst de opdracht. Je drukt er zelf Return op.",
  "hostCopy.sheet": "Bestanden kopiëren: {host}",
  "hostCopy.from": "Bestand van {host}",
  "hostCopy.folder": "Map van {host}",
  "hostCopy.to": "Naar {host}",
  "hostCopy.remote.from": "Bestand op {host}, één tegelijk. Zonder / vooraan begint het daar in je thuismap.",
  "hostCopy.remote.folder": "Map op {host}. Zonder / vooraan begint het daar in je thuismap.",
  "hostCopy.leaveOut": "Links en andere dingen die geen bestand of map zijn weglaten",
  "hostCopy.asks": "De opdracht tonen vraagt {host} om de namen in die map. Er wordt nog niets gekopieerd.",
  "hostCopy.asking": "{host} wordt om de namen gevraagd…",
  "hostCopy.names": "{n, plural, one {Eén naam} other {# namen}} om te kopiëren",
  "hostCopy.leftOut": "{n, plural, one {Eén naam} other {# namen}} weggelaten",
  "hostCopy.remote.to":
    "Waar het op {host} heen gaat: een map, of een nieuwe naam. Leeg is je thuismap daar.",
  "hostCopy.local.into": "Waar op deze Mac de nieuwe map komt",
  "hostCopy.local.what": "Bestand of map op deze Mac",
  "hostCopy.name":
    "Naam van de nieuwe map waar het in komt. Leeg noemt haar naar wat gekopieerd wordt en de host.",
  "hostCopy.pick.file": "Een bestand kiezen",
  "notices.which.choose": "Een bestand kiezen",
  "hostCopy.pick.folder": "Een map kiezen",
  "hostCopy.show": "De opdracht tonen",
  "hostCopy.agree":
    "Opent een paneel waarin deze opdracht klaarstaat. Er wordt niets gekopieerd tot je daar op Return drukt.",
  "hostCopy.press": "Een paneel ermee openen",
  "hostCopy.pane": "Kopie · {host}",
  "hostCopy.shell":
    "Je shell leest een aanhalingsteken, een backslash of && op zijn eigen manier, dus Tervin kan deze opdracht er niet voor schrijven.",
  "keptShell.open": "Een shell openen die blijft",
  "keptShell.open.why":
    "Bewaard door de eigen tmux van de host. Je leest wat het daar doet voordat er iets verstuurd wordt.",
  "keptShell.sheet": "Een shell openen die op {host} blijft",
  "keptShell.folder": "Map op {host}",
  "keptShell.show": "Tonen wat het doet",
  "keptShell.reaches": "Bereikt",
  "keptShell.key": "Hostsleutel",
  "keptShell.options": "ssh-opties",
  "keptShell.runs": "Voert daar uit",
  "keptShell.script": "En dat luidt",
  "keptShell.attach": "Daarna, en bij elk Opnieuw verbinden",
  "keptShell.agree": "Door op Openen te drukken stem je ermee in dat dit op {host} gezet wordt.",
  "keptShell.press": "Openen op {host}",
  "keptShell.opening": "Wordt geopend…",
  "keptShell.connected": "verbonden",
  "keptShell.heard": "laatst gehoord {at}",
  "keptShell.unconfirmed": "Tervin kon niet bevestigen dat ze gemaakt is",
  "keptShell.missing": "niet meer op {host} toen er {at} gevraagd werd; er is geen einde waargenomen",
  "keptShell.end": "Shell op {host} beëindigen",
  "keptShell.end.sure": "Beëindigen, met wat erin loopt",
  "keptShell.keep": "Behouden",
  "keptShell.forget": "Vergeten",
  "keptShell.forget.why":
    "Haalt haar van deze lijst. Een shell die nog op de host loopt wordt niet beëindigd.",
  "palette.placeholder.hex": "#rrggbb",
  "palette.title.textAndCursor": "Tekst en cursor",
  "palette.title.background": "Achtergrond",
  "palette.background.label": "Achter alles in de terminal",
  "palette.background.hint":
    "Leeg zet de terminal weer op de achtergrond, tekst en cursor van het vensterthema. Tekst die er te dicht bij ligt om te lezen wordt lichter of donkerder getekend.",
  "palette.background.own":
    "Hiermee tekenen programma's zichzelf, en hierop wordt de terminal erachter getekend. Buiten de terminal verandert niets.",
  "palette.background.theme":
    "Hiermee tekenen programma's zichzelf. De achtergrond erachter is die van het vensterthema.",
  "settings.field.action": "Actie",
  "settings.field.argument": "Argument",
  "settings.field.cursorStyle": "Stijl van de cursor",
  "settings.field.dimInactivePanes": "Panelen buiten focus dimmen",
  "settings.field.fontWeight": "Tekendikte van de terminal",
  "settings.field.fontWeightBold": "Vette tekendikte van de terminal",
  "settings.field.letterSpacing": "Letterafstand van de terminal",
  "settings.field.minimumContrast": "Kleinste contrast",
  "settings.field.interfaceZoom": "Grootte van de interface",
  "settings.label.focusFollowsMouse": "Het paneel onder de aanwijzer krijgt het toetsenbord",
  "settings.focusFollowsMouse.hint":
    "Als de aanwijzer erin komt, en niet zolang er iets over de panelen open is, er een knop ingedrukt is of je in een tekstvak typt.",
  "settings.label.tmuxKeys": "tmux-toetsen",
  "settings.tmuxKeys.switch": "De standaardtoetsen van tmux achter Ctrl-b gebruiken",
  "settings.tmuxKeys.hint":
    "In een terminalpaneel wacht Ctrl-b op een tweede toets, zoals tmux doet. Twee keer Ctrl-b stuurt er een naar het programma. Je eigen koppelingen gaan voor, en het nummer van een tab telt vanaf 1.",
  "settings.tmuxKeys.absent":
    "Tervin heeft geen actie voor deze tmux-toetsen. Na Ctrl-b zou tmux er iets mee doen en stuurt Tervin de toets naar het programma: {keys}",
  "settings.label.pasteOnClick": "Plakken met een klik",
  "settings.pasteOnClick.off": "Rechtsklikken opent het menu van het paneel.",
  "settings.pasteOnClick.middle":
    "Middenklikken plakt zoals Command-V, tenzij het programma in het paneel de muis gebruikt.",
  "settings.pasteOnClick.right":
    "Rechtsklikken plakt zoals Command-V, tenzij het programma in het paneel de muis gebruikt. Control-klik opent het menu van het paneel.",
  "settings.field.terminalPaddingX": "Ruimte naast terminaltekst",
  "settings.field.terminalPaddingY": "Ruimte boven en onder terminaltekst",
  "settings.terminalPadding.hint":
    "Van de rand van het paneel tot de tekst, in elk paneel. Links komt er 3 px bij, waar het kader van een opdracht staat, en onderaan 2 px. Meer ruimte laat minder kolommen en rijen over.",
  "settings.label.fullScreenPadding": "Marge rond programma's op volledig scherm",
  "settings.label.compactCommands": "Opdrachten die klaar zijn compact tonen",
  "settings.fontWeight.hint":
    "Het lettertype tekent de dikte die er het dichtst bij ligt. De meegeleverde JetBrains Mono heeft 400 en 500, en het vet wordt daaruit gemaakt.",
  "settings.minimumContrast.hint":
    "Terminaltekst die dichter bij zijn achtergrond ligt dan dit wordt lichter of donkerder getekend. 1 laat elke kleur zoals het programma haar koos; 4,5 is gebruikelijk voor gewone tekst.",
  "settings.label.terminalImage": "Afbeelding achter de terminal",
  "settings.terminalImage.hint":
    "Een PNG of JPEG van deze Mac, tot 20 MB. Tervin bewaart een kopie in zijn eigen map en tekent haar gedimd, achter de terminal en nergens anders.",
  "settings.field.terminalImageStrength": "Sterkte van de afbeelding",
  "settings.terminalImage.limit":
    "{limit}% is het meeste wat deze afbeelding met {palette} toelaat voordat tekst in de eigen kleuren van de terminal slecht te lezen is. Een paneel met een ander palet in zijn profiel heeft een eigen grens.",
  "settings.terminalImage.noRoom":
    "Niet getekend met {palette}: bij elke sterkte maakt deze afbeelding een van de kleuren slecht leesbaar. Een ander palet of een andere afbeelding heeft misschien ruimte.",
  "settings.terminalImage.failed": "Niet getekend, dus de terminal heeft zijn effen kleur. {why}",
  "settings.fullScreenPadding.hint":
    "Aan: een programma als vim of htop houdt de ruimte die hierboven staat. Uit geeft het het hele paneel, wat er ook is ingesteld. Het paneel krijgt een andere maat als het programma opent en sluit.",
  "settings.interfaceZoom.hint":
    "Het hele venster, ook de terminal. Command-plus en Command-min veranderen alleen het lettertype van de terminal.",
  "settings.interfaceZoom.failed": "De grootte van de interface kon niet veranderd worden: {reason}",
  "settings.field.keyVariable": "Naam van de variabele met de sleutel (optioneel)",
  "settings.field.name": "Naam",
  "settings.field.endpointUrl": "Adres",
  "settings.field.acpCommand": "Opdracht",
  "settings.placeholder.workspacePalette": "Palet van de werkruimte",
  "settings.nav.appearance": "Weergave",
  "settings.nav.appearance.line":
    "Het venster, de kleuren en het lettertype van de terminal, en hoe een paneel zich gedraagt.",
  "settings.nav.approvals": "Goedkeuringen",
  "settings.nav.approvals.line":
    "Tervin houdt de agent vast en vraagt het eerst aan jou als hij een van deze wil uitvoeren. Elk antwoord wordt vastgelegd in Geschiedenis.",
  "settings.nav.providers": "Modelaanbieders",
  "settings.nav.providers.line":
    "Welke aanbieder elke agent bedient, of de variabele met zijn sleutel is ingesteld, en wat een test meldt als je erop drukt.",
  "providers.cli.manages": "{binary} regelt zijn eigen aanmelding; Tervin leest die niet.",
  "providers.cli.unread":
    "Tervin heeft de PATH van je loginshell nog niet gelezen, dus het zocht niet naar {binary}.",
  "providers.cli.absent": "{binary} staat niet op de PATH van Tervin en niet op die van je loginshell.",
  "providers.cli.unproven": "Kon niet controleren of {binary} geïnstalleerd is: {reason}.",
  "providers.variable.set": "{name} is ingesteld in de omgeving van Tervin{namedBy}.",
  "providers.variable.notSet": "{name} is niet ingesteld in de omgeving van Tervin{namedBy}.",
  "providers.variable.namedBy": ", genoemd door profiel {profiles}",
  "providers.result.answered":
    "{host} bereikt, {models, plural, one {# model} other {# modellen}} genoemd, {time}.",
  "providers.result.answeredMore":
    "{host} bereikt, {models, plural, one {# model} other {# modellen}} genoemd in dit antwoord, {time}; de aanbieder zegt dat er meer zijn.",
  "providers.result.fromLoginShell": "De sleutel is uit je loginshell gelezen.",
  "providers.result.refused": "Niets antwoordt op {host}. Gecontroleerd {time}.",
  "providers.result.undecided": "Kon niet vaststellen wat er op {host} is: {reason}. Gecontroleerd {time}.",
  "providers.result.signedIn": "{command} meldt: aangemeld, {time}.",
  "providers.result.notSignedIn": "{command} meldt: niet aangemeld, {time}.",
  "providers.result.noKey": "Geen sleutel ingesteld. {binary} is ook niet op PATH gevonden.",
  "providers.result.unset":
    "{name} is niet ingesteld in je omgeving: niet in die van Tervin en niet in die van je loginshell. Er is niets verstuurd.",
  "providers.result.unusable": "{name} {where} {reason}, dus er is niets verstuurd.",
  "providers.result.unusable.tervin": "in de omgeving van Tervin",
  "providers.result.unusable.loginShell": "in je loginshell",
  "providers.result.couldNotCheckVariable": "Kon niet controleren of {name} is ingesteld: {reason}.",
  "providers.result.couldNotCheckCli": "Kon niet controleren met {command}: {reason}.",
  "providers.reading": "De aanbieders worden uit Tervin gelezen.",
  "providers.error": "De aanbieders konden niet gelezen worden: {error}",
  "providers.runtimes": "Bedient {ids}.",
  "providers.runtimes.none": "{name} bedient geen runtime die in deze build geregistreerd is.",
  "providers.ownConfiguration":
    "{names}: aanbieder gekozen in hun eigen configuratie; Tervin leest die niet.",
  "providers.local.notRun": "In dit venster is nog niet gezocht.",
  "providers.local.checked": "Gecontroleerd {time}.",
  "providers.local.none": "In deze build is geen modeladres geregistreerd.",
  "providers.local.answeredNamed":
    "{product} op {address} antwoordde met {models, plural, one {# model} other {# modellen}}.",
  "providers.local.answered": "{address} antwoordde met {models, plural, one {# model} other {# modellen}}.",
  "providers.local.refused": "Antwoordt niet: {names}.",
  "providers.local.undecided": "Kon niet vaststellen wat er op {address} is: {reason}.",
  "providers.local.unsetKey":
    "{variable} is niet ingesteld in de omgeving waarin Tervin gestart is, dus verzoeken aan {address} dragen geen sleutel.",
  "providers.button.request": "Test: GET {host}{path} met {variable}",
  "providers.button.requestLoginShell":
    "Test: GET {host}{path} met {variable}, uit je loginshell gelezen als de omgeving van Tervin die niet heeft",
  "providers.button.cli": "Test: {command}",
  "providers.button.pending": "Er wordt gewacht op het antwoord op de test van {name}.",
  "providers.refused": "De test is niet uitgevoerd: {error}",
  "settings.nav.isolation": "Standaard voor isolatie",
  "settings.nav.isolation.line":
    "Wat docker antwoordde, het niveau en de image waarmee een start hier begint, en een controle die alleen containers start als je erop drukt.",
  "settings.nav.integrations": "Integraties",
  "settings.nav.integrations.line":
    "Kies omgevingsvariabelen en test verbindingen met GitHub, Slack en zeven trackers.",
  "integrations.reading": "Integraties worden gelezen…",
  "integrations.notTested": "Niet getest",
  "integrations.connected": "Verbonden",
  "integrations.noAnswer": "Geen antwoord",
  "integrations.failed": "Mislukt",
  "integrations.unsetSlack": "{variable}. Geen webhook ingesteld.",
  "integrations.untested": "{variable}, niet getest",
  "integrations.sends": "Verstuurt: {fields}",
  "integrations.variable": "Naam van de omgevingsvariabele voor {name}",
  "integrations.save": "Bewaren",
  "integrations.saving": "Wordt bewaard…",
  "integrations.test": "Verbinding testen: stuurt naar {hosts}",
  "integrations.saveFirst": "Bewaar {variable} om het te testen.",
  "integrations.testing": "Wordt getest…",
  "integrations.board": "Synchronisatie van het Board",
  "integrations.board.none": "{trackers}. Geen verbonden.",
  "integrations.board.answered": "{name} antwoordde {time}",
  "integrations.board.rest": "Niet verbonden: {trackers}",
  "integrations.board.scope":
    "Een test vraagt om je account en bewaart de naam ervan en de tijd. Er wordt geen issue gelezen of geschreven.",
  "integrations.host": "Host van {name}",
  "integrations.hostFirst": "Bewaar de host van {name} om het te testen.",
  "integrations.mcp": "MCP-connectors",
  "integrations.mcp.count": "{n} geregistreerd",
  "integrations.mcp.none": "Er staat geen MCP-server in een configuratiebestand dat Tervin las.",
  "integrations.mcp.session": "{name}: {status} in {thread}",
  "settings.nav.notifications": "Meldingen",
  "settings.nav.notifications.line": "Wanneer een agent op je wacht, en wat macOS Tervin laat melden.",
  "notices.how": "Hoe een macOS-melding aankomt",
  "notices.length": "Een lange opdracht duurt minstens",
  "notices.length.line": "Kortere eindigen zonder melding, op macOS en op Slack.",
  "notices.seconds": "{n, plural, one {# seconde} other {# seconden}}",
  "notices.minutes": "{n, plural, one {# minuut} other {# minuten}}",
  "notices.sound.approval": "Geluid als een agent goedkeuring nodig heeft",
  "notices.sound.password": "Geluid als een opdracht om een wachtwoord vraagt",
  "notices.sound.threadEnd": "Geluid als een Thread eindigt",
  "notices.sound.longCommand": "Geluid als een lange opdracht eindigt",
  "notices.sound.program": "Geluid als een programma je iets meldt",
  "notices.dock": "Het Dock-icoon laten springen",
  "notices.dock.line": "Eén keer per melding, zolang Tervin op de achtergrond is.",
  "notices.quiet": "Stille uren",
  "notices.quiet.line":
    "macOS-meldingen wachten en komen aan het eind samen aan, zonder geluid. Wat op jou wacht wordt nog wel in Tervin getoond. Slack wordt niet opgehouden.",
  "notices.quiet.from": "Begin van de stille uren",
  "notices.quiet.until": "tot",
  "notices.quiet.to": "Einde van de stille uren",
  "notices.past": "Eerdere meldingen",
  "notices.past.line":
    "De laatste twintig van elke soort sinds Tervin openging. De lijst staat alleen in het geheugen, dus ze begint bij elke start leeg.",
  "notices.past.none": "Geen melding sinds Tervin openging.",
  "notices.past.muted": "gedempt",
  "notices.past.gone": "Waar die melding over ging is niet meer open.",
  "notices.past.nowhere": "Die melding ging niet over een paneel of een Thread.",
  "notices.past.back": "Terug naar eerdere meldingen",
  "notices.kind.approval": "Goedkeuring",
  "notices.kind.password": "Wachtwoord",
  "notices.kind.threadEnd": "Thread",
  "notices.kind.longCommand": "Opdracht",
  "notices.kind.program": "Programma",
  "notices.which": "Geluid van meldingen",
  "notices.which.line":
    "Voor de soorten die hierboven aan staan. Tervin speelt elk geluid behalve de macOS-standaard zelf af, en een Focus dempt die niet. Stille uren, dempen en de geluidsschakelaar in Systeeminstellingen dempen alles.",
  "notices.which.default": "macOS-standaard",
  "notices.which.own": "Je eigen bestand",
  "notices.which.play": "Afspelen",
  "notices.volume": "Volume van meldingen",
  "notices.volume.line":
    "Van het volume van deze Mac. macOS geeft Tervin geen volume voor zijn standaardgeluid.",
  "notices.mutes": "Gedempte projecten",
  "notices.mutes.line":
    "Geen macOS-banner, geluid of springend icoon vanuit de map van een project of zijn Git-worktrees. Wat op jou wacht wordt nog wel in Tervin getoond, en Slack volgt zijn eigen schakelaars. Bewaard op deze Mac, nooit in het project.",
  "notices.mutes.none": "Er is geen project gedempt.",
  "notices.mutes.add": "{project} dempen",
  "notices.mutes.remove": "Niet meer dempen",
  "notices.mutes.removeNamed": "{project} niet meer dempen",
  "notifications.slack": "Slack",
  "notifications.approval": "Goedkeuring gevraagd",
  "notifications.runFailed": "Run mislukt",
  "notifications.gateRefused": "Gate weigerde een opdracht",
  "notifications.threadEnd": "Thread geëindigd",
  "notifications.longCommand": "Lange opdracht klaar",
  "notifications.program": "Een programma wil je iets melden",
  "notifications.program.local": "De tekst van een programma blijft op deze Mac.",
  "notifications.noWebhook": "geen webhook ingesteld",
  "notifications.includeCommand": "De tekst van de opdracht meesturen naar Slack",
  "notifications.includeCommand.line": "Argumenten van een opdracht kunnen geheimen bevatten.",
  "notifications.sends": "Stuurt naar hooks.slack.com: {fields}",
  "notifications.log": "Verzendlog",
  "notifications.log.empty": "Er is nog niets naar Slack gestuurd.",
  "settings.nav.readouts": "Gegevens",
  "settings.nav.readouts.line":
    "Verborgen tot je ze aanzet. Elk staat ook in het opdrachtenpalet. Problemen en open beslissingen worden altijd getoond.",
  "settings.nav.agentTools": "Agenttools",
  "settings.nav.agentTools.line":
    "De agents die Tervin op deze machine vond, en de profielen waarmee ze starten.",
  "settings.nav.advanced": "Geavanceerd",
  "settings.nav.advanced.line":
    "Het toetsenbord, de shell-hook, Roles, hosts, de Ledger, macOS, en wat deze build is. Weergave, toetsen en hoe meldingen klinken staan ook in settings.toml in de configuratiemap van Tervin.",
  "settings.other": "Instellingen van een andere terminal",
  "settings.other.line":
    "Hoe iTerm2, Terminal of Alacritty is ingesteld, getoond voordat je er iets van overneemt.",
  "settings.other.hint":
    "Een bestand wordt gelezen als je hier op een knop drukt, en nooit geschreven. Alleen de regels die je aanvinkt worden overgenomen.",
  "settings.other.read": "Lezen",
  "settings.other.readNamed": "De instellingen van {app} lezen",
  "settings.other.choose": "Kies een bestand…",
  "settings.other.chooseNamed": "Kies een instellingenbestand van {app}",
  "settings.other.none":
    "Op de gewone plaats zijn geen instellingen van {app} gevonden. Je kunt een bestand kiezen.",
  "settings.other.partly": "{path}: {problem}",
  "settings.other.settings": "Instellingen van {app}",
  "settings.other.keys": "Toetsen van {app}",
  "settings.other.profiles": "Profielen van {app}, elk toegevoegd als terminalprofiel",
  "settings.other.offer": "{to}, van {from}",
  "settings.other.same": "Hetzelfde als nu.",
  "settings.other.twice": "Een eerdere regel stelt dit in.",
  "settings.other.unnamed": "Zonder naam",
  "settings.other.colours": "Kleuren",
  "settings.other.itsColours": "de kleuren ervan",
  "settings.other.colours.note": "Overgenomen van {app}.",
  "settings.other.colours.some": "Het bestand heeft {n} van de 16 kleuren. De andere zijn van Tervin zelf.",
  "settings.other.colours.space": "Sommige staan in een andere kleurruimte en worden als sRGB gelezen.",
  "settings.other.colours.background": "De achtergrond blijft die van Tervin zelf.",
  "settings.other.profile": "Terminalprofiel",
  "settings.other.profile.there": "Er is al een terminalprofiel zoals dit.",
  "settings.other.profile.size":
    "De tekengrootte is {size}, en een terminalprofiel neemt een heel getal van 9 tot 24.",
  "settings.other.command": "Opdracht",
  "settings.other.command.note":
    "Loopt elke keer dat een paneel vanuit dit profiel opent. Alleen samen met het profiel over te nemen.",
  "settings.other.command.there": "Het profiel is er al.",
  "settings.other.key.unread": "Tervin kan die toets niet lezen.",
  "settings.other.key.second":
    "Een andere toets voor dezelfde actie komt eerst, en Tervin heeft er één per actie.",
  "settings.other.key.chosen": "Je koos de toets voor die actie in Tervin.",
  "settings.other.key.yours": "Je gaf die toets in Tervin aan {name}.",
  "settings.other.key.twice": "Een eerdere regel heeft die toets.",
  "settings.other.command.covered":
    "Een deel ervan is afgedekt door de instelling Sleutels en wachtwoorden op het scherm, dus dit is niet ongelezen over te nemen.",
  "settings.other.key.took": "In plaats van de toets van Tervin voor {names}.",
  "settings.other.key.layer": "Dit neemt de toets af van {names}.",
  "settings.other.key.tmux": "tmux-toetsen, die er niet meer mee werken",
  "settings.other.left": "Niet overgenomen: {n}",
  "settings.other.leftList": "Wat Tervin niet overneemt van {app}",
  "settings.other.take": "Overnemen wat aangevinkt is",
  "settings.other.nothing": "Er is niets aangevinkt.",
  "settings.other.done": "Overgenomen: {n}. Paletten en terminalprofielen komen naast de jouwe.",
  "settings.other.profiles.unread":
    "Je terminalprofielen konden niet gelezen worden, dus er is er geen toegevoegd.",
  "settings.other.profiles.refused": "De terminalprofielen zijn niet bewaard.",
  "settings.sets": "Sets met instellingen",
  "settings.sets.line":
    "Kopieën met een naam van je weergave, terminalinstellingen en toetsen, om tussen te wisselen.",
  "settings.sets.hint":
    "Elke set staat ook in het opdrachtenpalet. Niet in een set: hoeveel Tervin uitlegt, de Ghostty-schakelaar, of terminals doorlopen en agents gepauzeerd worden, toetsen die je zelf maakte, en alles wat bewaakt wat een programma of agent mag.",
  "settings.sets.name": "Naam",
  "settings.sets.save": "De instellingen bewaren zoals ze nu zijn",
  "settings.sets.needsName": "Geef de set eerst een naam.",
  "settings.sets.nameTaken": "Er is al een set met de naam {name}.",
  "settings.sets.full": "Tervin bewaart hoogstens {n} sets. Verwijder er eerst een.",
  "settings.sets.gone": "Er is geen set met de naam {name} meer.",
  "settings.sets.saved": "Bewaard als {name}.",
  "settings.sets.none": "Nog geen sets.",
  "settings.sets.unread": "De sets konden niet gelezen worden.",
  "settings.sets.list": "Je sets met instellingen",
  "settings.sets.inUse": "In gebruik",
  "settings.sets.use": "Wisselen",
  "settings.sets.useNamed": "Wisselen naar {name}",
  "settings.sets.rename": "Hernoemen",
  "settings.sets.renameNamed": "{name} hernoemen",
  "settings.sets.renamed": "{name} heet nu {next}.",
  "settings.sets.delete": "Verwijderen",
  "settings.sets.deleted": "{name} verwijderd.",
  "settings.sets.same": "Niets verschilt van {name}.",
  "settings.sets.used": "Gewisseld naar {name}. Veranderde instellingen: {n}.",
  "settings.sets.history": "De wijzigingsgeschiedenis kan instellingen en toetsen terugzetten.",
  "settings.sets.palette": "Het terminalpalet ervan is er niet meer, dus het jouwe blijft.",
  "settings.sets.key": "De toets voor {name} is gelaten zoals hij is, omdat iets anders die toets nu heeft.",
  "settings.changes.press": "Zet alle {n} terug die met deze druk veranderden",
  "settings.changes.press.done": "Terugzetten wat samen veranderde: {n}.",
  "palette.settingsSet": "De instellingen {name} gebruiken",
  "settings.ghostty": "Ghostty-configuratie",
  "settings.ghostty.switch": "Mijn Ghostty-configuratie gebruiken",
  "settings.ghostty.hint":
    "Lettertype, de zestien kleuren van het thema, cursor, terminalgeschiedenis in regels, kopiëren, dimmen en toetsen, gelezen uit de eigen bestanden van Ghostty, die Tervin nooit schrijft. Wat je in Tervin instelt wint.",
  "settings.ghostty.none": "Er is geen Ghostty-configuratie gevonden.",
  "settings.ghostty.values": "Instellingen in je Ghostty-configuratie",
  "settings.ghostty.keys": "Toetsen uit je Ghostty-configuratie",
  "settings.ghostty.from": "Uit je Ghostty-configuratie: {line} ({at})",
  "settings.ghostty.inUse": "Van Ghostty",
  "settings.ghostty.otherMode": "Niet in gebruik: het is voor de andere van licht en donker",
  "settings.ghostty.tervins": "Ingesteld in Tervin, en dat wint",
  "settings.ghostty.take": "Die van Ghostty gebruiken",
  "settings.ghostty.takeNamed": "De waarde van Ghostty gebruiken voor {name}",
  "settings.ghostty.took": "In plaats van de toets van Tervin voor {names}",
  "settings.ghostty.unused": "Regels die Tervin niet gebruikt: {n}",
  "settings.ghostty.unusedList": "Regels van je Ghostty-configuratie die Tervin niet gebruikt",
  "settings.ghostty.keyTaken":
    "Je Ghostty-configuratie gebruikt deze toets voor {name}. Leg er hier een vast om hem terug te krijgen.",
  "settings.theme": "Thema",
  "settings.theme.line": "Geldt voor het venster rond de terminal.",
  "settings.theme.system": "Systeem",
  "settings.theme.dark": "Donker",
  "settings.theme.light": "Licht",
  "settings.theme.unreadable":
    "Deze machine antwoordde niet toen Tervin naar haar weergave vroeg, dus Systeem is donker.",
  "settings.terminalColours": "Terminalkleuren",
  "settings.terminalColours.line": "De terminal houdt zijn eigen palet.",
  "settings.terminalColours.follow": "Volgt het thema",
  "settings.terminalColours.dark": "Altijd donker",
  "settings.on": "Aan",
  "settings.off": "Uit",
  "settings.rules.title": "Jouw regels",
  "settings.rules.readOnly":
    "Regels die je hier toevoegt weigeren een opdracht telkens als die aan Tervin Rules wordt voorgelegd: door een agent die Tervin bewaakt, een stap van een workflow, een trigger of tervin ctl. Ingebouwde regels horen bij Tervin en zijn niet te verwijderen; een die vraagt is uit te zetten.",
  "settings.rules.none": "Er zijn geen regels ingesteld.",
  "settings.rules.readAsGit": "en elke schrijfwijze die Tervin als dezelfde git-opdracht leest",
  "settings.rules.whose.builtIn": "Ingebouwd",
  "settings.rules.whose.yours": "Van jou",
  "settings.rules.whose.project": "Project {name}",
  "settings.rules.try.title": "Een opdracht proberen",
  "settings.rules.try.line":
    "Wat Tervin Rules zou antwoorden als je hem hier uitvoerde. Er wordt niets uitgevoerd, vastgehouden of vastgelegd. Een agent vraagt hetzelfde met tervin ctl try-command.",
  "settings.rules.try.field": "Opdracht om te proberen",
  "settings.rules.try.go": "Proberen",
  "settings.rules.try.allow": "Zou uitgevoerd worden",
  "settings.rules.try.ask": "Zou het je vragen",
  "settings.rules.try.deny": "Zou geweigerd worden",
  "settings.rules.try.rule": "Beslist door de regel “{name}”.",
  "settings.rules.try.check": "Gevraagd door de controle {check} van Tervin.",
  "settings.rules.try.risk": "Tervin leest deze regel als risico {level}.",
  "settings.rules.try.expansion": "De regels lezen hem als: {line}",
  "settings.rules.project.title": ".tervin/policy.yaml",
  "settings.rules.project.absent":
    "Niet in dit project. Tervin schrijft het nooit. Een bestand dat hier gecommit is kan regels toevoegen die weigeren of vragen; een regel die toestaat vraagt jouw goedkeuring van het bestand.",
  "settings.rules.project.unusable": "Er is geen regel uit van kracht: {reason}",
  "settings.rules.project.inForce":
    "De regels erin die weigeren of vragen zijn van kracht binnen dit project. Een regel die toestaat is alleen van kracht zolang je precies deze bytes hebt goedgekeurd; elke wijziging aan het bestand laat de goedkeuring vervallen.",
  "settings.rules.project.needsApproval":
    "Het bevat {count, plural, one {# regel die toestaat zonder te vragen. Die is} other {# regels die toestaan zonder te vragen. Die zijn}} niet van kracht. Lees het bestand hieronder; goedkeuren keurt alleen deze bytes goed.",
  "settings.rules.project.approved":
    "Je keurde deze bytes goed, dus de regels erin die toestaan zijn hier van kracht.",
  "settings.rules.project.approve": "Dit bestand goedkeuren",
  "settings.rules.project.withdraw": "Goedkeuring intrekken",
  "settings.rules.remove": "Verwijderen",
  "settings.rules.add": "Weigerregel toevoegen",
  "settings.rules.form.name": "Naam van de regel",
  "settings.rules.form.match": "Past bij",
  "settings.rules.form.pattern": "Patroon",
  "settings.rules.form.reason": "Reden die de agent te horen krijgt",
  "settings.rules.form.reasonDefault": "Paste bij regel “naam”.",
  "settings.rules.form.effect":
    "Altijd weigeren. Regels die je hier toevoegt weigeren alleen; vragen en toestaan is in deze build niet vanuit het venster toe te voegen.",
  "settings.rules.kind.prefix": "Begint met",
  "settings.rules.kind.exact": "Precies",
  "settings.rules.kind.program": "Programma",
  "settings.rules.kind.regex": "Regex",
  "settings.rules.contract":
    "Een wijziging hier beslist over wat er daarna gevraagd wordt; een verzoek dat al op je wacht is nog steeds aan jou, behalve dat een goedkeuring van iets wat een weigerregel nu dekt het weigert. Een andere Tervin die al open is leest de wijziging als die weer start.",
  "settings.rules.category.deleting": "Bestanden verwijderen",
  "settings.rules.category.deleting.line":
    "rm met -r of -f, find -delete en git clean, in het project of erbuiten.",
  "settings.rules.category.git": "Force push of harde reset",
  "settings.rules.category.git.line":
    "Elke git push, omdat de opdracht niet altijd zegt wat ze overschrijft, en git reset --hard.",
  "settings.rules.category.installing": "Pakketten installeren",
  "settings.rules.category.installing.line":
    "npm install, pip install, brew install en opdrachten zoals die.",
  "settings.rules.category.publishing": "Pakketten publiceren",
  "settings.rules.category.publishing.line":
    "npm publish, cargo publish, docker push en opdrachten zoals die.",
  "settings.rules.category.sudo": "Opdrachten die sudo gebruiken",
  "settings.rules.category.sudo.line": "sudo en doas, als de opdracht die ze uitvoeren op de regel staat.",
  "settings.rules.category.ssh": "SSH-sleutels veranderen",
  "settings.rules.category.ssh.line": "ssh-keygen en ssh-add.",
  "settings.rules.category.network": "Netwerkverzoeken",
  "settings.rules.category.network.line": "curl, wget, ssh, scp en opdrachten zoals die, naar elke host.",
  "settings.rules.category.some": "Sommige hiervan staan hieronder uit.",
  "settings.rules.switch": "Vragen bij {name}",
  "settings.rules.off.title": "Hier niet meer naar vragen?",
  "settings.rules.off.warning":
    "Tervin laat deze dan lopen zonder jou te vragen: {names}. Dat geldt ook voor een agent, een stap van een workflow, een trigger en tervin ctl. Wat ze veranderen is misschien niet ongedaan te maken.",
  "settings.rules.off.rest":
    "Regels die weigeren blijven weigeren, en Tervin vraagt nog steeds naar al het andere dat het riskant vindt op dezelfde regel. Je kunt dit hier weer aanzetten.",
  "settings.rules.off.keep": "Blijven vragen",
  "settings.rules.off.confirm": "Niet meer vragen",
  "settings.rules.unread":
    "Tervin kon zijn regels niet lezen, dus er staan er geen in de lijst. De engine past nog steeds zijn eigen kopie toe. {reason}",
  "settings.rules.effect.allow": "Toestaan",
  "settings.rules.effect.ask": "Elke keer vragen",
  "settings.rules.effect.classified": "Vragen tenzij je het goedkeurde",
  "settings.rules.effect.deny": "Altijd weigeren",
  "settings.rules.disabled": "Uitgezet",
  "settings.observed.title": "Agents die buiten Tervin gestart zijn",
  "settings.observed.line":
    "Alleen waargenomen. Tervin legt hun opdrachten vast maar kan ze niet pauzeren of tegenhouden, dus deze regels gelden niet.",
  "settings.readout.tokens": "Tokengebruik",
  "settings.readout.tokens.line": "Te zien in de kop van het paneel van de agent waar het bij hoort.",
  "settings.readout.cost": "Kosten",
  "settings.readout.cost.line":
    "Toon in de terminal het geld dat een runtime meldt. Gebruik toont ook gedateerde schattingen voor tokenopgaven die daarvoor in aanmerking komen.",
  "settings.readout.load": "Belasting van de machine",
  "settings.readout.python": "Python-omgeving",
  "settings.readout.python.line":
    "Naast de branch van elk paneel: de virtuele omgeving of conda-omgeving die in de shell ervan actief is.",
  "settings.readout.node": "Node-versie",
  "settings.readout.node.line":
    "Naast de branch van elk paneel: de versie in de map van de node die de shell ervan zou starten. Tervin voert er geen programma voor uit, dus een node waarvan de map geen versie noemt toont niets.",
  "settings.readout.kube": "Kubernetes-context",
  "settings.readout.kube.line":
    "Naast de branch van elk paneel: de huidige context in het bestand dat de shell ervan aan kubectl geeft. Tervin opent dat bestand alleen voor deze naam.",
  "settings.tools.unread": "Tervin kon niet controleren welke agenttools geïnstalleerd zijn. {reason}",
  "settings.tools.checking": "Er wordt gecontroleerd welke agenttools geïnstalleerd zijn.",
  "settings.tools.none": "Tervin kent geen agenttools om naar te zoeken.",
  "settings.hostPlugins.reading": "claude, codex en muse worden gevraagd welke plugins ze hebben.",
  "settings.hostPlugins.unknotPane": "Een host die in een paneel gestart is draagt geen TERVIN_AGENT.",
  "settings.hostPlugins.unread": "Tervin kon de hosts niet vragen welke plugins ze hebben. {reason}",
  "settings.hostPlugins.readAt": "Plugins, zoals elke host ze noemde om {time}.",
  "settings.hostPlugins.notInstalled": "{binary} is niet op de login-PATH gevonden.",
  "settings.hostPlugins.unproven": "Kon niet zien of {binary} geïnstalleerd is: {reason}",
  "settings.hostPlugins.failed": "`{command}` is mislukt: {reason}",
  "settings.hostPlugins.timedOut": "`{command}` antwoordde niet binnen 10 s.",
  "settings.hostPlugins.noPlugins": "{binary} meldt geen plugins.",
  "settings.hostPlugins.cell": "{host} {version}",
  "settings.hostPlugins.cellDisabled": "{host} {version}, uitgezet",
  "settings.hostPlugins.from": " van {marketplace}",
  "settings.hostPlugins.skills": "Skills van {host}: {names}",
  "settings.hostPlugins.family": ", gelezen als {family}",
  "settings.hostPlugins.codexRemote":
    "Codex wordt gevraagd zonder zijn catalogus op afstand, die minuten kan kosten: een plugin die het bij OpenAI bewaart staat er niet bij.",
  "settings.hostPlugins.museSkills": "Skills van Muse in dit project: {names}",
  "settings.hostPlugins.museSkillsNone": "Muse noemt geen skills in dit project.",
  "settings.hostPlugins.museSaid": "Muse zegt: {said}",
  "settings.hostPlugins.held": "Muse houdt dit vast tot je het goedkeurt.",
  "settings.hostPlugins.activate": "Activeren op Muse",
  "settings.hostPlugins.museMarketplaces":
    "Muse zei niet welke marketplaces het heeft, dus installeren daarop wordt niet aangeboden.",
  "settings.hostPlugins.museTrust":
    "Muse houdt de hooks en MCP-servers van de plugin vast tot je ze goedkeurt; Tervin toont ze hier eerst.",
  "settings.hostPlugins.museActivate":
    "Elke goedkeuringsregel laat Muse een van de dingen hierboven uitvoeren. De regel ervoor stopt de run als dat sindsdien veranderd is.",
  "settings.hostPlugins.disabled": "Uitgezet",
  "settings.hostPlugins.install": "Installeren op {host}",
  "settings.hostPlugins.consent":
    "Uitvoeren typt deze regels één voor één in het paneel in focus, en elk wordt eerst aan Tervin Rules voorgelegd. Er wordt niets verstuurd voordat je op Uitvoeren drukt.",
  "settings.hostPlugins.codexTrust":
    "Codex houdt de hooks van de plugin als niet vertrouwd vast tot je ze in codex vertrouwt; Tervin slaat dat nooit over.",
  "settings.hostPlugins.run": "Uitvoeren",
  "settings.hostPlugins.cancel": "Annuleren",
  "settings.hostPlugins.noPane": "Er is geen paneel om dit in uit te voeren.",
  "settings.diagnostics": "Diagnose",
  "settings.diagnostics.line": "Logs, de daemon, de padindex en toolversies.",
  "settings.diagnostics.open": "Diagnose openen",
  "settings.skills": "Skills van het project",
  "settings.skills.none":
    "Tervin schrijft .tervin/skills/ alleen als je in Diagnose een goedgekeurde notitie tot skill maakt, en in dit project is er geen.",
  "settings.skills.some":
    "{n, plural, one {# skill} other {# skills}} in .tervin/skills/: {names}. Tervin voegt er alleen een toe als je een goedgekeurde notitie tot skill maakt.",
  "settings.skills.reading": ".tervin/skills/ wordt gelezen…",
  "settings.skills.open": "Diagnose openen",
  "settings.warden": "Warden",
  "settings.warden.reading": "Er wordt naar de Warden-CLI gezocht…",
  "settings.warden.line": "CLI {cli} · opslag {store}",
  "settings.warden.notFound": "Niet gevonden",
  "settings.warden.check": "Versie controleren",
  "settings.decisions": "Beslissingen",
  "settings.decisions.line":
    "Elke Eén keer toestaan, Weigeren en waargenomen opdracht, met de zegelcontrole en de export.",
  "settings.decisions.open": "Openen in Geschiedenis",
  "settings.field.scope": "Bereik",
  "settings.field.scrollbackLinesPerPane": "Regels terminalgeschiedenis per paneel",
  "settings.field.settings": "Instellingen",
  "template.newBranch": "De naam van de nieuwe branch. Die mag nog niet bestaan.",
  "template.base": "De branch om mee te beginnen. Leeg betekent de commit die nu uitgecheckt is.",
  "template.worktree.makes": "Openen maakt een Git-worktree in",
  "template.worktree.on": "op de nieuwe branch",
  "template.worktree.from": "vanaf",
  "template.worktree.head": "de commit die nu uitgecheckt is",
  "template.worktree.stays": "Tervin verwijdert die nooit.",
  "template.worktree.leftUnopened":
    "De worktree in {path} is gemaakt en is er nog. Er is niets in geopend en geen opdracht uitgevoerd, omdat het nakijken gesloten werd of het project eerst veranderde.",
  "template.worktree.elsewhere":
    "Er is geen opdracht uitgevoerd. In de nieuwe worktree leidt {path} naar een andere map dan je zag. Elke opdracht staat klaar in haar terminal.",
  "template.offered": "Niet uitgevoerd. Ze staat klaar in haar terminal, en jij drukt op Return.",
  "template.noShell": "De shell ervan startte niet.",
  "template.worktree.dirs":
    "Een paneel waarvan de map niet in die commit zit opent in de hoofdmap van de worktree.",
  "template.asksFirst":
    "Deze indeling vraagt iets voordat ze opent. Met je antwoorden erin wordt alles wat ze zou openen en uitvoeren hier eerst getoond.",
  "template.startsNothing": "Er wordt geen opdracht gestart.",
  "template.starts":
    "Elke opdracht hierboven wordt, behalve waar er iets anders staat, in haar eigen terminal uitgevoerd, nadat Tervin Rules haar gelezen heeft. Een tab die achter een andere opent start zijn opdrachten als je er voor het eerst heen gaat.",
  "template.open": "Openen",
  "template.openAndStart": "Openen en {n, plural, one {# opdracht} other {# opdrachten}} uitvoeren",
  "template.review": "Nakijken",
  "template.back": "Terug",
  "template.cancel": "Annuleren",
  "template.window": "Venster {n}",
  "template.windows": "{n} vensters",
  "template.asks": "vraagt om {names}",
  "template.in": "in",
  "template.runs": "Opent",
  "template.notStarted": "{command} is niet uitgevoerd in {title}. {reason}",
  "template.chosenGone":
    "De indeling die Nieuwe tab opent is er niet meer, dus dit is een terminal. Instellingen, Weergave zegt wat Nieuwe tab opent.",
  "template.opensIn": "Opent in",
  "template.opensIn.saved": "Dezelfde mappen",
  "template.opensIn.folder": "Een map die je kiest",
  "template.opensIn.worktree": "Een nieuwe Git-worktree",
  "template.kind.text": "Vraag om tekst",
  "template.kind.folder": "Vraag om een map",
  "template.kind.branch": "Vraag om een branch",
  "template.kind.host": "Vraag om een host",
  "template.kind.none": "Geen vraag",
  "template.everyWindow": "Elk venster, niet alleen dit",
  "template.editorHint":
    "Schrijf {example} in een opdracht om ernaar gevraagd te worden. Een indeling die iets vraagt toont je elke opdracht met je antwoorden erin, en voert ze uit als je op Openen drukt.",
  "commandFile.title": "Dit bestand uitvoeren?",
  "commandFile.where": "Bestand",
  "commandFile.target": "Leidt naar",
  "commandFile.internet": "macOS markeerde dit bestand als van internet.",
  "commandFile.internetFrom": "macOS markeerde dit bestand als van internet, gebracht door {app}.",
  "commandFile.hiddenText":
    "De tekst bevat tekens die niets tekenen of de leesvolgorde veranderen ({marks}). Elk staat benoemd op zijn plaats.",
  "commandFile.hiddenName":
    "Het pad van het bestand bevat tekens die niets tekenen of de leesvolgorde veranderen ({marks}), dus het wordt niet vanaf hier uitgevoerd.",
  "commandFile.what": "Uitvoeren opent een nieuwe tab in {cwd} en voert daar in",
  "commandFile.run": "Uitvoeren",
  "commandFile.cancel": "Annuleren",
  "commandFile.close": "Sluiten",
  "commandFile.notRun": "{path} is niet uitgevoerd. {reason}",
  "commandFile.tabEnded": "De shell van de nieuwe tab eindigde eerst.",
  "commandFile.remote":
    "Je standaardterminalprofiel opent een shell op een andere machine, en het bestand staat op deze.",
  "commandFile.denied": "Een verzoek over wat het bevat is niet goedgekeurd.",
  "commandFile.typed": "De nieuwe tab ervan had geen lege prompt meer.",
  "commandFile.noPrompt":
    "De shell van de nieuwe tab toonde binnen 20 seconden geen lege prompt. Hij vraagt misschien iets, of bevat een regel waar je aan begon.",
  "settings.app.editor": "Bestanden openen in",
  "settings.app.editor.line":
    "Waar een klik op het pad van een bestand in een paneel het opent, op de regel die de uitvoer noemt, en de kolom waar de editor er een aanneemt.",
  "settings.app.editor.panel": "Het bestandspaneel van Tervin",
  "settings.app.editor.own": "Mijn eigen opdracht",
  "settings.app.editor.missing":
    "Er is geen programma gevonden dat bestanden opent voor: {names}. Een app kan geïnstalleerd zijn zonder haar opdrachtregeltool.",
  "settings.app.editor.unproven": "Kon niet gecontroleerd worden: {names}. {reason}",
  "settings.app.editor.gone":
    "{name} is gekozen en er is geen programma voor gevonden dat bestanden opent, dus bestanden openen in het bestandspaneel van Tervin.",
  "settings.app.editor.command": "Jouw opdracht",
  "settings.app.editor.command.line":
    "Een programma en zijn argumenten, direct gestart en nooit via een shell. Schrijf {file}, {line} en {column} waar ze horen; zonder {file} is het bestand het laatste argument.",
  "settings.app.editor.save": "Deze opdracht gebruiken",
  "settings.app.web": "Webadressen openen in",
  "settings.app.web.line":
    "Kies een app voor een site: github.com, *.example.com voor elke site eronder, of github.com/acme voor één deel. De meest precieze regel wint. Zonder regel opent je standaardbrowser het.",
  "settings.app.web.site": "Site",
  "settings.app.web.add": "Kies een app…",
  "settings.app.web.opens": "Opent in {name}.",
  "settings.app.web.gone":
    "{name} staat niet meer in {app}. Een klik op een adres zegt dat en biedt je standaardbrowser aan.",
  "settings.app.web.remove": "Verwijderen",
  "settings.app.web.removeWhat": "De regel voor {site} verwijderen",
  "link.layout.unreadable":
    "Een link noemde een bewaarde indeling die niet gelezen kon worden. Er is niets geopend.",
  "link.busy":
    "Een link is niet geopend, omdat er iets anders open was. Sluit dat en gebruik de link opnieuw.",
  "settings.app.login": "Starten bij aanmelden",
  "settings.app.login.line": "macOS opent Tervin als je aanmeldt. Uit tot je het aanzet.",
  "settings.app.dock.stored": "Het verbergen is bewaard, en de volgende start probeert het opnieuw.",
  "settings.app.dock.keep": "Het icoon houden",
  "settings.app.icon": "App-icoon",
  "settings.app.icon.line":
    "Het Dock-icoon zolang Tervin loopt. Finder, en het Dock zolang Tervin gesloten is, houden het standaardicoon, omdat het bij de ondertekende app hoort.",
  "settings.app.icon.standard": "Standaard",
  "settings.app.icon.light": "Licht",
  "settings.app.icon.grey": "Grijs",
  "settings.app.icon.mono": "Zwart-wit",
  "settings.app.dock": "Het Dock-icoon verbergen",
  "settings.app.dock.line":
    "Tervin verdwijnt uit het Dock en de appwisselaar, en zijn menu's uit de menubalk. Het menubalkonderdeel haalt het venster terug, en Tervin opnieuw openen vanuit Finder of Spotlight ook.",
  "pane.link.openInEditor": "Openen in mijn editor",
  "settings.search": "Instellingen zoeken",
  "settings.search.results": "Gevonden instellingen",
  "settings.search.none": "Geen instelling past erbij. De namen en de uitleg op deze pagina zijn doorzocht.",
  "settings.search.one": "1 instelling. Return opent haar.",
  "settings.search.count": "{count} instellingen. Return opent de eerste.",
  "settings.field.terminalFont": "Lettertype van de terminal",
  "settings.label.terminalFont": "Lettertype van de terminal",
  "settings.field.terminalFontSize": "Tekengrootte van de terminal",
  "settings.field.terminalLineHeight": "Regelhoogte van de terminal",
  "settings.label.accessibility": "Toegankelijkheid",
  "settings.label.adapters": "Adapters",
  "settings.label.addAModelEndpoint": "Een modeladres toevoegen",
  "settings.label.addAnAcpAgent": "Een ACP-agent toevoegen",
  "settings.label.agentProfiles": "Agentprofielen",
  "settings.label.keepRunning": "Laten doorlopen als Tervin sluit",
  "settings.label.secretAddress": "Geheimen via een lokaal adres",
  "settings.label.mcpFile": "MCP-servers voor ACP-agents",
  "settings.label.routingRules": "Je routeringsregels",
  "settings.label.aliasesAndFunctions": "Aliassen en functies",
  "settings.label.allowExternalControl": "Externe besturing toestaan",
  "settings.label.audibleBell": "Hoorbare bel",
  "settings.label.auditLog": "Auditlog",
  "settings.label.blinkingCursor": "Knipperende cursor",
  "settings.label.bypasspermissions": "bypassPermissions",
  "settings.label.chrome": "Chrome",
  "settings.label.clipboardWritesFromPrograms": "Schrijven naar het klembord door programma's",
  "settings.label.completion": "Aanvulling",
  "settings.label.copyOnSelect": "Kopiëren bij selecteren",
  "settings.label.cursor": "Cursor",
  "settings.label.discoveredRuntimes": "Gevonden runtimes",
  "settings.label.lookAgain": "Opnieuw kijken",
  "settings.lookAgain.why":
    "Er is gezocht toen dit venster openging. Een agent die sindsdien gestart is staat nog niet in deze lijst.",
  "settings.lookAgain.busy": "Er wordt gekeken…",
  "settings.lookAgain.found":
    "Opnieuw gekeken: {observed} gevonden, {absent} niet gevonden, {unproven} konden niet gecontroleerd worden. {names}",
  "settings.label.externalControl": "Externe besturing",
  "settings.label.agentTeams": "De agentteams van Claude als splitsingen openen",
  "settings.label.ctlMode": "Wie externe besturing antwoord geeft",
  "settings.ctlMode.spawned": "Programma's die in een paneel van Tervin gestart zijn",
  "settings.ctlMode.sameUser": "Elk programma dat als jou loopt",
  "settings.label.flagCompletionFromHelp": "Opties aanvullen uit --help",
  "settings.label.followTheSystemLight": "De instelling licht/donker van het systeem volgen",
  "settings.label.foundOnThisMachine": "Gevonden op deze machine",
  "settings.label.globalHotkey": "Globale sneltoets",
  "settings.label.quickTerminalHotkey": "Snelle terminal",
  "settings.label.howMuchTervinExplains": "Hoeveel Tervin uitlegt",
  "settings.label.editorVim": "Vim-toetsen in de bestandseditor",
  "settings.label.fileAutosave": "Bestanden vanzelf bewaren",
  "settings.label.formatOnSave": "Opmaken bij bewaren",
  "settings.label.jumpToTheBottom": "Naar beneden springen als je typt",
  "settings.label.keyboard": "Toetsenbord",
  "settings.label.keyboardHintBar": "Balk met toetshulp",
  "settings.label.layout": "Indeling",
  "settings.label.ligaturesInTheInterface": "Ligaturen in de interface",
  "settings.label.emojiWidths": "Breedte van emoji",
  "settings.label.localFirst": "Lokaal eerst",
  "settings.label.mcpServer": "MCP-server",
  "settings.label.knowledge": "Projectkennis via MCP",
  "settings.label.serveKnowledge": "Agents projectnotities laten voorstellen en lezen",
  "settings.label.passages": "Projectbestanden via MCP",
  "settings.label.servePassages":
    "Agents de bestanden van een project laten doorzoeken en de gevonden regels laten lezen",
  "settings.label.mcpServers": "MCP-servers",
  "settings.label.orphanBindings": "Wijzigingen aan acties die er niet meer zijn",
  "settings.label.paneSupervisor": "Supervisor van de panelen",
  "settings.label.policyRules": "Regels van het beleid",
  "settings.label.projectInstructions": "Wat dit project agents al vertelt",
  "settings.label.promptEditing": "Prompts bewerken",
  "settings.label.reopenLastSession": "Laatste sessie heropenen",
  "settings.label.retentionWindow": "Bewaartermijn",
  "settings.label.runHelp": "De opdracht met --help uitvoeren als de shell niets aanbiedt",
  "settings.label.sealCheck": "Zegelcontrole",
  "settings.label.serveTheLedgerOver": "De Ledger via MCP aanbieden",
  "settings.label.show": "Tonen",
  "settings.label.signature": "Handtekening",
  "settings.label.terminalRenderer": "Renderer van de terminal",
  "settings.label.translucency":
    "Doorzichtigheid van het venster en vervaging van de achtergrond · niet aangeboden",
  "settings.label.unclassified": "Berichten die Tervin niet kon indelen",
  "settings.label.visualBell": "Zichtbare bel",
  "settings.label.whatThisTabReports": "Wat dit tabblad meldt",
  "settings.label.yourBindings": "Jouw koppelingen",
  "settings.placeholder.acpCommand": "gemini --acp",
  "settings.placeholder.endpointUrl": "http://127.0.0.1:1234",
  "settings.placeholder.keyVariable": "OPENAI_API_KEY",
  "settings.placeholder.name": "Naam",
  "settings.placeholder.work": "~/work",
  "settings.placeholder.workspace": "werkruimte",
  "settings.placeholder.workspaceFont": "lettertype van de werkruimte",
  "settings.title.tervinGates":
    "Deze runtime vraagt Tervin voordat hij iets doet, dus Tervin Rules beslissen.",
  "triggers.field.commandToRun": "Opdracht om uit te voeren",
  "triggers.field.pattern": "Patroon",
  "triggers.field.promptForTheThread": "Prompt voor de Thread",
  "triggers.field.sampleOutput": "Voorbeelduitvoer",
  "triggers.field.triggerName": "Naam van de trigger",
  "triggers.label.thisProjectSOwn": "De eigen triggers van dit project",
  "triggers.label.yourTriggers": "Jouw triggers",
  "triggers.placeholder.command": "cargo check --message-format short",
  "triggers.placeholder.prompt": "Deze build is mislukt. Zoek uit waarom.",
  "triggers.placeholder.sample": "error[E0308]: mismatched types",
  "settings.section.appearance": "Hoeveel Tervin over zichzelf uitlegt, en hoe het er daarbij uitziet.",
  "settings.section.keys": "De toetscombinatie die voor elke actie geldt, en welke de terminal zelf houdt.",
  "settings.section.shell": "De hook die van wat je typt Blocks maakt, en welke shells hier hem hebben.",
  "settings.label.variables": "Sets met variabelen",
  "settings.section.variables":
    "Sets met variabelen, met een naam, om een terminaltab mee te openen, met geheimen in je Sleutelhanger.",
  "settings.variables.hint":
    "Open er een van hier of vanuit het opdrachtenpalet. Ze start wat Nieuwe terminal start, je standaardterminalprofiel, met de set. Een paneel dat je ervan afsplitst krijgt de set niet.",
  "settings.variables.whoReads":
    "Elk programma dat je in die tab uitvoert kan deze allemaal lezen, ook de geheimen, en andere programma's van jou kunnen ze opzoeken zolang het loopt. Een opdracht die er een afdrukt zet haar in de uitvoer van het paneel, die Tervin vastlegt. De variabelen staan in variables.toml zoals je ze typt. Een geheim staat in je Sleutelhanger en wordt nooit meer getoond.",
  "settings.variables.new": "Nieuwe set",
  "settings.variables.name": "Naam",
  "settings.variables.plain":
    "Variabelen, NAAM=waarde op elke regel. Niet voor wachtwoorden: deze staan in een bestand",
  "settings.variables.line": "Regel {n} is geen NAAM=waarde.",
  "settings.variables.twice": "Regel {n} noemt een variabele die er al is.",
  "settings.variables.secret": "Naam van de variabele met het geheim",
  "settings.variables.secretName": "{name} (geheim)",
  "settings.variables.value": "Waarde",
  "settings.variables.replace": "Nieuwe waarde, of leeg om de huidige te houden",
  "settings.variables.addSecret": "Een geheim toevoegen",
  "settings.variables.takeOut": "Eruit halen",
  "settings.variables.save": "Bewaren",
  "settings.variables.cancel": "Annuleren",
  "settings.variables.open": "Een tab openen",
  "settings.variables.open.named": "Een tab openen met {name}",
  "settings.variables.edit": "Bewerken",
  "settings.variables.edit.named": "{name} bewerken",
  "settings.variables.delete": "Verwijderen",
  "settings.variables.delete.named": "{name} en de geheimen ervan verwijderen",
  "settings.section.terminals":
    "Een bewaarde manier om een terminal te openen: een shell, een SSH-host of tmux.",
  "settings.section.ledger":
    "Wat het opruimen bij de start raakt, wat een zegelcontrole je kan zeggen, en waar één trace te kopiëren is.",
  "settings.section.agents":
    "Bij de start op deze machine gevonden en niet met de hand ingesteld, en alles wat ACP spreekt is toe te voegen zonder nieuwe versie.",
  "launch.skills.named": "genoemd in de prompt; de host laadt haar, Tervin stuurt geen van haar bestanden",
  "thread.skills.toggle": "Skills",
  "thread.skills.reading": "De mappen met skills worden gelezen…",
  "settings.agentSkills.reading": "De mappen met skills worden gelezen…",
  "thread.skills.unread": "De mappen met skills konden niet gelezen worden: {reason}",
  "settings.agentSkills.unread": "De mappen met skills konden niet gelezen worden: {reason}",
  "thread.skills.unconfirmed":
    "Tervin heeft niet bevestigd waar deze host skills vandaan laadt, dus het beweert er geen.",
  "thread.skills.outside":
    "De skillmappen van het project zijn gelezen in {project}, niet in de map van deze Thread, dus alleen je eigen worden hier vergeleken.",
  "thread.skills.none": "Geen skill gevonden waar deze host volgens zijn documentatie kijkt.",
  "thread.skills.found": "gevonden op schijf in {dirs}",
  "thread.skills.reported": "gemeld door de host, en gevonden op schijf in {dirs}",
  "thread.skills.reportedMany":
    "bij naam gemeld door de host; {n} mappen dragen die naam, en welke het is zei hij niet",
  "thread.skills.reportedOnly": "gemeld door de host, niet op schijf gevonden",
  "thread.skills.elsewhere": "niet in een map die deze host leest",
  "settings.nav.agentSkills": "Skills",
  "settings.section.agentSkills":
    "Mappen met skills, gevonden waar elke host volgens zijn documentatie kijkt, gelezen en nooit uitgevoerd.",
  "settings.agentSkills.hint":
    "Elke rij noemt de map waarin ze gevonden is en de hosts die die map volgens hun documentatie lezen. Daar gevonden is niet geladen: vraag de host welke hij gebruikte.",
  "settings.agentSkills.asWritten": "De map en de frontmatter ervan, zoals geschreven",
  "settings.agentSkills.user": "Van jou, in ~/{dir}",
  "settings.agentSkills.project": "Van dit project, in {dir}",
  "settings.agentSkills.readBy": "volgens de documentatie gelezen door {hosts}",
  "settings.agentSkills.readByNone": "geen host die Tervin bevestigd heeft leest deze map",
  "settings.agentSkills.projectNotOffered":
    "Niet aangeboden bij een Role: toestemming voor de skills van een project is niet gebouwd. Een host kan ze uit het project laden, wat hier ook beslist wordt.",
  "settings.agentSkills.scripts":
    "{n, plural, one {# script. Tervin voert het niet uit.} other {# scripts. Tervin voert er geen uit.}}",
  "settings.agentSkills.other": "Een andere skill met de naam {name} staat in {folder}.",
  "settings.agentSkills.problems": "Niet als skill in de lijst",
  "settings.agentSkills.partial":
    "Deze lijst is niet volledig: een map hieronder bevat meer dan Tervin leest, of kon niet gelezen worden.",
  "settings.agentSkills.searched": "Gekeken in",
  "settings.agentSkills.state.absent": "is er niet",
  "settings.agentSkills.state.read": "gelezen",
  "settings.agentSkills.state.partial": "deels gelezen, voorbij de grens van Tervin",
  "settings.agentSkills.state.unreadable": "kon niet gelezen worden: {detail}",
  "settings.agentSkills.state.inside_project":
    "binnen dit project, dus één keer gelezen, als die van het project",
  "settings.section.bridge":
    "Wat er tussen Tervin en een runtime heen en weer gaat, en wat elke adapter zegt niet te kunnen dragen.",
  "settings.section.hosts":
    "De SSH-verbindingen waarvan Tervin weet, hier te bewerken en te wisselen vanuit ⌘K.",
  "settings.section.triggers": "Wat start zonder dat je het typt; alles gaat nog steeds langs Tervin Rules.",
  "settings.section.rules":
    "Hoe risico ingedeeld wordt, wat het beleid antwoordt, en de vastlegging van beide.",
  "settings.section.macos": "Wat Tervin op deze machine zelf van macOS gebruikt, en wat niet.",
  "settings.section.roles":
    "Waarmee een Task te starten is, per project bepaald, en wat er een verwijderen zou kosten.",
  "settings.section.boardRules":
    "Verplaats een Task die in een status komt naar een andere; een regel start of beëindigt nooit een Task.",
  "settings.section.routines":
    "Start op een tijd en op de dagen die je kiest de Tasks die klaar zijn voor een agent.",
  "settings.section.checks":
    "De opdrachten die dit project op de branch van een Task uitvoert als de agent klaar is.",
  "settings.section.reviewers":
    "Programma's waaraan Review een wijzigingenset kan geven, zoals je bestand met reviewers ze noemt, dat Tervin alleen leest.",
  "settings.section.reviewVoice":
    "De eigen opslag van je codereviewer: wat hij vastlegde, en de regels die hij uit je feedback voorstelt.",
  "settings.changes": "Wijzigingsgeschiedenis",
  "settings.changes.line":
    "De laatste wijzigingen aan je gewone instellingen, en een manier om er een terug te zetten.",
  "settings.changes.covers":
    "De laatste {n} wijzigingen aan weergave, indeling, gegevens, hoeveel Tervin uitlegt en sneltoetsen, bewaard op deze machine.",
  "settings.changes.leftOut":
    "Niet vastgelegd, en niet vanaf hier terug te zetten: regels en goedkeuringen, schrijven naar het klembord, plakgeschiedenis, het heropenen van de laatste sessie, triggers, meldingen, agents en hun toestemmingen, externe besturing, connectors, tokens, terminalprofielen, je eigen koppelingen en paletten, de twee sneltoetsen die een verzoek goedkeuren of de modus van een agent veranderen, en of de bestandsverkenner open is. Verander die waar ze zijn ingesteld.",
  "settings.changes.none": "Nog geen wijzigingen vastgelegd.",
  "settings.changes.unread":
    "De wijzigingsgeschiedenis kon niet gelezen worden, dus in dit venster worden wijzigingen niet vastgelegd.",
  "settings.changes.list": "Recente wijzigingen",
  "settings.changes.fromTo": "{before} naar {after}",
  "settings.changes.putBack": "Terugzetten",
  "settings.changes.putBackNamed": "{name} terugzetten, naar {value}",
  "settings.changes.movedOn": "Sindsdien weer veranderd. Het is nu {value}.",
  "settings.changes.done": "{name} staat weer op {value}.",
  "settings.changes.refused.movedOn":
    "{name} is sindsdien weer veranderd, naar {value}. Er is niets veranderd.",
  "settings.changes.refused.palette": "Het palet {value} is niet meer geïnstalleerd. Er is niets veranderd.",
  "settings.changes.refused.chord":
    "{value} voert nu {rivals} uit. Verander eerst die sneltoets, onder Toetsenbord. Er is niets veranderd.",
  "settings.changes.chord": "Sneltoets: {name}",
  "settings.changes.chord.none": "geen sneltoets",
  "settings.changes.chord.default": "de standaard ({value})",
  "settings.changes.empty": "leeg",
  "settings.changes.unset": "niet ingesteld in Tervin",
  "settings.changes.name.gridLigatures": "Ligaturen in het terminalraster",
  "settings.changes.name.hideSecrets": "Sleutels en wachtwoorden op het scherm",
  "settings.changes.name.shellSuggestions": "Suggesties uit de aanvullingen van de shell",
  "settings.changes.name.completions": "Wanneer aanvullingen getoond worden",
  "settings.changes.name.suggestionAcceptKey": "Toets die een suggestie overneemt",
  "settings.changes.name.graphemes": "Emoji gemeten per grafeemcluster",
  "settings.changes.name.blocksEnabled": "Blocks",
  "settings.changes.name.wordSeparators": "Tekens die een woord beëindigen",
  "settings.changes.name.tabBarPosition": "Plaats van de tabs",
  "settings.changes.name.explorerSide": "Kant van de bestandsverkenner",
  "settings.changes.name.explorerShowHidden": "Verborgen bestanden in de verkenner",
  "settings.changes.name.explorerShowIgnored": "Genegeerde bestanden in de verkenner",
  "settings.changes.name.newButtonAction": "Wat Nieuwe terminal en de knop + openen",
  "settings.section.about":
    "Wat deze build is, waar hij je gegevens bewaart, en waar hij het netwerk bereikt.",
  "settings.group.show": "{name} tonen",
  "settings.group.hide": "{name} verbergen",
  "settings.group.showLabel": "Tonen",
  "settings.advanced.more": "Meer geavanceerde instellingen",
  "settings.fold.terminal": "Lettertype van de terminal en meer",
  "settings.fold.terminal.line":
    "Palet, lettertype en grootte, cursor, terminalgeschiedenis, ligaturen, renderer, sessie, plakgeschiedenis, toegankelijkheid, indeling en prompts bewerken.",
  "settings.fold.approvals": "Meer instellingen voor goedkeuringen",
  "settings.fold.approvals.line":
    "Hoeveel Tervin uitlegt, schrijven naar het klembord door programma's, de regels van het beleid en het auditlog.",
  "settings.group.hideLabel": "Verbergen",
  "settings.retention.hint":
    "Ruimt bij de start transcripten van agents, bewaarde uitvoer en het auditlog op; nul zet het uit. De Ledger is uitgezonderd: de database weigert een verzegelde run te verwijderen.",
  "settings.retention.never": "Ruimt nooit op",
  "settings.retention.days": "{n, plural, one {# dag} other {# dagen}}",
  "settings.retention.unread":
    "Tervin kon het niet lezen. Een termijn die het niet kan lezen verwijdert niets.",
  "settings.retention.open": "Geschiedenis openen",
  "settings.retention.route":
    "Sluit Instellingen en opent Geschiedenis, waar de termijn naast de transcripten staat die hij opruimt.",
  "settings.seal.hint":
    "Noemt de eerste rij die niet klopt met de rij ervoor, of een laatste rij die niet het vastgelegde einde is. Knoeien valt op, maar er staat geen handtekening onder: wat deze database kan schrijven kan ook elke rij erin opnieuw verzegelen.",
  "settings.seal.unread": "De controle is niet afgemaakt: {reason}. Aan het zegel is niets veranderd.",
  "settings.export.hint":
    "Er is geen manier om de hele Ledger te exporteren; één trace is te kopiëren in Runs, als Markdown of als een in-toto-verklaring zonder handtekening. Het zegel laat knoeien opvallen, en bewijs is het ene woord waarmee het niet beschreven mag worden.",
  "settings.export.control": "Exporteren",
  "settings.aboutKeyboard.hint":
    "De toetscombinaties die gelden; het deel Toetsenbord heeft elke actie en daar verander je ze.",
  "settings.signature.refused":
    "Met opzet zonder handtekening. De controlesom doet het werk dat een handtekening zou doen.",
  "settings.signature.why":
    "Een Developer ID kost $99 per jaar, dus elke uitgave publiceert een controlesom en de installatieroutes weigeren een download die niet klopt. SECURITY.md zegt waar dat tegen beschermt en waartegen niet.",
  "settings.newer": "Controleren op een nieuwere versie",
  "settings.newer.hint":
    "Vraagt api.github.com naar de laatste uitgave van Tervin, één keer per dag zolang Tervin open is en als je op Nu controleren drukt. Er wordt niets over jou, deze Mac of deze versie verstuurd; GitHub ziet je netwerkadres.",
  "settings.newer.check": "Nu controleren",
  "settings.newer.checking": "Controleren…",
  "settings.newer.notChecked": "Nog niet gecontroleerd.",
  "settings.newer.newer": "Tervin {latest} is gepubliceerd. Deze build zegt {build}.",
  "settings.newer.same": "Geen nieuwere uitgave. De laatste is {latest}, en dat zegt deze build te zijn.",
  "settings.newer.ahead":
    "Geen nieuwere uitgave. Deze build zegt {build}, en dat is verder dan de laatste uitgave, {latest}.",
  "settings.newer.failed": "Kon niet controleren. {reason}",
  "settings.newer.asked": "Gevraagd {time}.",
  "settings.newer.numbers":
    "Alleen de versienummers worden vergeleken. Een build uit de broncode kan andere code bevatten dan zijn nummer zegt.",
  "settings.newer.steps": "Tervin installeert het niet. Om het te bouwen, in je checkout van Tervin:",
  "settings.newer.releases":
    "Stop Tervin daarna en open de nieuwe build. De uitgaven staan op https://github.com/QuintinBotes/tervin/releases.",
  "settings.newer.stops":
    "Threads gaan niet door als Tervin stopt: de agents die het op deze Mac startte verliezen hun verbinding ermee, en een die dat negeert kan doorlopen. De doorgestuurde poorten, gates, sidecars, reviews en partnerruns die het startte worden gestopt, en de shells in de panelen gaan door, tenzij terminals laten doorlopen uit staat. Een nieuwe build kan het proces dat ze vasthoudt misschien niet gebruiken. Hij noemt ze dan en vraagt het voordat hij er een beëindigt.",
  "settings.localFirst.hint":
    "Tervin stuurt als inhoud van een beurt alleen je prompt en de bijlagen die je kiest.",
  "settings.auditLog.hint":
    "Legt vast wat er gevraagd is, wat er beslist is, door wie, en wat er is uitgevoerd. Regels ouder dan de instelling voor de geschiedenis worden verwijderd.",
  "settings.policyRules.hint":
    "Goedkeuringen zijn van Tervin, welke agent er ook bezig is. Een goedkeuring hangt aan precies die actie: `rm -rf build` goedkeuren keurt nooit `rm -rf /` goed.",
  "settings.label.boardRules": "Boardregels",
  "settings.boardRules.hint":
    "Hoogstens 10 verplaatsingen per regel na één wijziging. Een regel die daar overheen gaat zet zichzelf uit en zegt dat hier.",
  "settings.label.routines": "Routines",
  "settings.routines.hint":
    "Zolang Tervin open is, start een routine die aan staat de Tasks van dit project die klaar zijn voor een agent, hoogstens 10 per keer, zonder dat iemand drukt. Elk kan betaalde tokens gebruiken. Wat jouw goedkeuring nodig heeft wacht op je.",
  "routines.unread":
    "Tervin kon de routines van dit project niet lezen, dus er staan er geen in de lijst. {problem}",
  "routines.unreadable": "{name} gaat nooit af: het schema kon niet gelezen worden. {why}",
  "routines.line": "{name}: start om {at} op {days} de Tasks die klaar zijn voor een agent, met {agent}.",
  "routines.name": "Naam",
  "routines.at": "Tijd, 24 uur",
  "routines.days": "Dagen",
  "routines.agent": "Agent",
  "routines.unmet": "{agent}: {why}",
  "routines.change": "Veranderen",
  "routines.change.off": "Een wijziging wordt uitgezet bewaard. Zet haar weer aan op haar rij.",
  "routines.change.named": "{name} veranderen",
  "roles.level.ask": "vraagt voor wijzigingen",
  "roles.level.plan": "alleen plannen",
  "settings.label.checks": "Controles",
  "settings.checks.hint":
    "Lopen in deze volgorde in de worktree van een Task elke keer dat de agent klaar is, tot de eerste die niet slaagt. Rules leest elke opdracht eerst, en een die goedkeuring nodig heeft wacht op je.",
  "settings.checks.noproject": "Het open project is nog niet gelezen, dus de controles ervan ook niet.",
  "settings.roleForm.instructions":
    "Opgenomen in de startprompt waarmee je instemt; de verzegelde prompt in de Ledger legt vast wat er liep.",
  "settings.roleForm.skillsNoneLeft": "Er is geen andere skill van jou gevonden om toe te voegen.",
  "settings.roleForm.skillsProject":
    "De skills van een project worden niet aangeboden: toestemming voor hun bytes is niet gebouwd.",
  "settings.roleForm.skillsLaunch":
    "Een start noemt elk in zijn prompt waar de host ze volgens zijn documentatie leest, en zegt anders waarom niet.",
  "settings.roles.hint":
    "Waarmee een Task gestart wordt: een naam, een tegel, een accent, en de tekst ervoor. Per project bepaald, en een start legt vast welke je koos.",
  "settings.roleForm.hint":
    "De vorm van de tegel is een van de vijf uit het ontwerp en de kleur is het accent van de Role. Hij staat naast de naam, dus hij is nooit het enige dat zegt welke Role dit is.",
  "settings.roles.held":
    "In gebruik bij {live, plural, one {# Task op het Board} other {# Tasks op het Board}} en {archived, plural, one {# gearchiveerde Task} other {# gearchiveerde Tasks}}, geteld toen deze lijst gelezen werd.",
  "settings.roles.unassign":
    "Verwijderen haalt haar weg bij {live, plural, one {# Task op het Board} other {# Tasks op het Board}} en {archived, plural, one {# gearchiveerde Task} other {# gearchiveerde Tasks}}. Elk houdt zijn branch, zijn status en zijn geschiedenis.",
  "settings.roles.unassigned":
    "{name} is weg. Ze is weggehaald bij {live, plural, one {# Task op het Board} other {# Tasks op het Board}} en {archived, plural, one {# gearchiveerde Task} other {# gearchiveerde Tasks}}.",
  "settings.roles.recount":
    "De lijst zei {live} op het Board en {archived} gearchiveerd; dit is wat het verwijderen telde.",
  "settings.roles.unbound":
    "Gemaakt voordat Roles per project waren, dus ze wordt in elk project aangeboden en Tasks in elk daarvan kunnen haar hebben. Haar hier bewaren bindt haar aan dit project.",
  "settings.clipboard.hint":
    "Een programma in een paneel kan met OSC 52 om het klembord vragen, en via SSH staat dat programma op een andere machine. Vragen noemt de host en de eerste regel in de strook met meldingen. Er is hier met opzet geen Toestaan: dat zou elk paneel en elke host tegelijk dekken. Altijd toestaan antwoord je over één genoemde machine, hieronder. De host is wat de shell via OSC 7 meldde, dus een ssh-sessie zonder shell-integratie wordt onthouden als deze machine en niet als zichzelf.",
  "settings.label.clipboardReadsFromPrograms": "Lezen van het klembord door programma's",
  "settings.clipboardReads.hint":
    "Tervin vraagt het elke keer, met de grootte en niet de tekst. Na een nee kan een paneel een minuut lang niet vragen. Een host mag vragen zodra je dat toelaat; zijn naam komt van de shell daar zelf, en een ssh die een script startte wordt gemist.",
  "settings.clipboardReads.asks": "mag vragen",
  "settings.acpAgent.hint":
    "Elke agent die het Agent Client Protocol spreekt krijgt hier een echte gate voor toestemming, omdat hij Tervin vraagt voordat hij iets doet. Geef de opdracht die hem in ACP-modus start.",
  "settings.registry.read": "Het ACP-register lezen van cdn.agentclientprotocol.com",
  "settings.registry.reading": "Het ACP-register wordt gelezen…",
  "settings.registry.head":
    "Gelezen {time} van {url}. Gepubliceerd door het ACP-project. Deze lijst lezen voert niets eruit uit en gaat niets eruit na.",
  "settings.registry.empty": "Het register noemt geen agents.",
  "settings.registry.unreadable":
    "{n, plural, one {Eén item kon niet gelezen worden, of was te groot, en staat niet in de lijst.} other {# items konden niet gelezen worden, of waren te groot, en staan niet in de lijst.}}",
  "settings.registry.version": "Gepubliceerde versie",
  "settings.registry.choose": "{kind} kiezen",
  "settings.registry.chooseFor": "{kind} kiezen voor {name}",
  "settings.registry.noDistribution": "Het register noemt geen manier om hem te starten.",
  "settings.registry.unknownKind": "Tervin kan deze distributie niet lezen:",
  "settings.registry.command": "Gepubliceerde opdracht:",
  "settings.registry.npx":
    "Als hij gestart wordt, laat deze opdracht npm {package} ophalen en met jouw rechten uitvoeren. `-y` slaat de eigen bevestiging van npm over, omdat de invoer van de agent het protocol is. npm kan een kopie uitvoeren die al op deze machine staat in plaats van er een op te halen.",
  "settings.registry.uvx":
    "Als hij gestart wordt, laat deze opdracht uv {package} ophalen en met jouw rechten uitvoeren. uv kan een kopie uitvoeren die al op deze machine staat in plaats van er een op te halen.",
  "settings.registry.needsEnv":
    "Dit item heeft omgevingsvariabelen nodig die het formulier Toevoegen niet kan dragen; stel het in via agents.toml.",
  "settings.registry.notTypable":
    "De opdracht van dit item is niet onveranderd in het opdrachtveld te typen; stel het in via agents.toml.",
  "settings.registry.notPinned":
    "Dit item noemt niet één versie van één pakket, dus Tervin kan niet zeggen wat de opdracht zou uitvoeren; stel het in via agents.toml.",
  "settings.registry.archive": "Gepubliceerd archief:",
  "settings.registry.noArchive": "Het register publiceert geen archief voor dit platform, {platform}.",
  "settings.registry.digest": "De SHA-256 die het register publiceerde:",
  "settings.registry.noDigest": "Het register publiceerde er geen SHA-256 voor.",
  "settings.registry.install": "Installeer het en typ dan het pad ervan hier. Tervin downloadt niets.",
  "settings.modelEndpoint.hint":
    "Alles wat het OpenAI-dialect spreekt op een adres waar Tervin nog niet zelf kijkt. Een model beantwoordt vragen en draagt context tussen agents over; het kan geen opdrachten uitvoeren of bestanden bewerken.",
  "settings.unclassified.hint":
    "Alles wat een runtime stuurde en geen adapter kon plaatsen wordt hier bewaard en geteld, niet weggelaten. Het bewaarde bericht is wat Tervin zag, niet wat het ervan maakte.",
  "settings.externalControl.hint":
    "Standaard uit. Aan biedt Tervin een lokale socket voor tervin ctl (panelen tonen, een Block lezen, tekst bij een prompt zetten, om een tab vragen, vastgehouden vragen om toestemming tonen en er een weigeren) en antwoordt het op twee AppleScript-opdrachten, new tab en run workflow; uit is er geen socket en weigeren beide opdrachten met woorden die deze schakelaar noemen. Tekst die bij een prompt gezet wordt, wordt getypt zonder Return en zonder besturingsteken. Een opdracht met --submit gaat als externe uitvoerder langs Tervin Rules, wordt hier aan je voorgelegd als ze goedkeuring nodig heeft, en komt hoe dan ook in het auditlog. De drie alleen-lezen eigenschappen (aantal panelen, projectmap, versie) antwoorden in beide gevallen en kunnen niets doen. Alles wat als jouw gebruiker loopt kan de socket bereiken zolang ze aan staat; de keuze hieronder beslist welke van die programma's antwoord krijgen.",
  "settings.ctlMode.spawned.why":
    "Alleen een programma dat in een paneel van Tervin gestart is, gecontroleerd bij elk verzoek, ook bij new tab en run workflow. Dit is een inperking, geen grens: een programma dat als jou loopt kan nog steeds in een paneel typen.",
  "settings.ctlMode.sameUser.why":
    "Tervin antwoordt elk programma dat je uitvoert, waar ook op deze Mac, zoals voordat deze keuze bestond, ook bij new tab en run workflow. Alleen een sidecar en de programma's die hij start kunnen onder zijn naam handelen.",
  "settings.agentTeams.why":
    "Standaard uit. Aan krijgt claude, gestart bij een prompt in een nieuw paneel, te horen dat het in tmux loopt en krijgt het de vervanger van Tervin daarvoor, zodat elk lid van een agentteam als splitsing opent, hoogstens vier. Je keurt elk lid goed voordat het start, elk één keer, wat je regels ook toestaan. Elke andere aanroep van tmux voert je eigen tmux uit. Claude Code opent alleen panelen met agentteams aan en teammateMode op auto in zijn instellingen. Zolang dit aan staat worden afbeeldingen, meldingen en kopieën ervan voor tmux verpakt en bereiken ze Tervin misschien niet. Een shell op een andere machine of in een container krijgt hier niets van.",
  "settings.agentTeams.needs":
    "Externe besturing staat uit, dus claude houdt zijn team in zijn eigen venster tot je die aanzet.",
  "settings.mcpServer.hint":
    "Standaard uit. Aan kan een agent die `tervin mcp` uitvoert lezen wat er op deze machine is uitgevoerd, wat elke agent-Thread het laatst deed, en controleren of de zegels van de Ledger nog kloppen. Het doet niets op je machine, en er is geen weg van een client naar een shell. Het stuurt geen uitvoer van opdrachten, geen inhoud van bestanden en geen omgeving, en elk antwoord wordt in de Ledger vastgelegd als externe tool, nooit als jou.",
  "settings.knowledge.hint":
    "Standaard uit, en alleen zolang de server hierboven aan staat. Aan kan een agent die `tervin mcp` uitvoert een notitie over zijn project voorstellen en de notities lezen die jij goedkeurde. Hij kan er geen goedkeuren via Tervin: dat doe jij in Diagnose, en geen agent krijgt een notitie te zien voordat jij dat gedaan hebt. Een agent die in een Worktree gestart is loopt als jou en zou er een in de eigen bestanden van Tervin als goedgekeurd kunnen markeren, dus die belofte geldt tegen agents in een Container of gVisor, zolang geen mount die je voor het project bewaarde de gegevensmap van Tervin bereikt. Het stuurt geen inhoud van bestanden, en elk antwoord wordt in de Ledger vastgelegd als externe tool, nooit als jou.",
  "settings.passages.hint":
    "Standaard uit, en alleen zolang beide schakelaars hierboven aan staan. Aan kan een agent die `tervin mcp` uitvoert de tekst doorzoeken van een project waarvoor je zoeken in Diagnose aanzette, en krijgt hij de regels die hij vindt: hoogstens 20 passages uit een bestand per keer, zoals ze waren toen ze het laatst geïndexeerd zijn. Dat is inhoud van bestanden, die naar de agent gaat die de server uitvoert, dus het heeft een eigen schakelaar. Uit antwoordt de zoekopdracht zonder tekst. Elke zoekopdracht wordt in de Ledger vastgelegd als externe tool, met de woorden ervan en hoeveel passages er gingen.",
  "settings.completions.key":
    "Tervin vraagt een shell wat de regel aanvult als je op ⌘E drukt, en op geen ander moment. Elke Tab is van je shell.",
  "settings.completions.tab":
    "Tab wacht hoogstens een seconde terwijl Tervin het vraagt aan een shell die het in deze map start, zonder netwerk. Twee antwoorden of meer openen het menu; anders krijgt je shell de Tab. Nog eens Tab in het menu geeft hem aan je shell, waarvan de eigen configuratie meer kan weten. Je aanvulscripts lopen bij elke zo'n Tab, en nog eens als je shell hem krijgt.",
  "settings.completions.typing":
    "Als je binnen een woord stopt met typen, vraagt Tervin het aan een shell die het in deze map start, zonder netwerk, en toont het de antwoorden onder de regel. Je aanvulscripts lopen zonder dat je een toets indrukt, en kunnen daar programma's uitvoeren. ↓ gaat de lijst in en Escape sluit haar; Return voert je regel uit tenzij je een rij koos.",
  "settings.completions.where":
    "Tab en typen blijven ongemoeid in programma's op volledig scherm, bij vragen om een wachtwoord, op een andere machine, en waar tekst na de cursor staat of je shell iets onder de regel tekende.",
  "settings.completion.hint": "Waar Tervin je shell niet om kon vragen.",
  "settings.mcpSessions.hint":
    "Servers die een sessie meldde terwijl ze liep, met de status die ze meldde. Niet gelezen uit mcp.json: een server die ingesteld en nooit gestart is staat niet op de brug.",
  "settings.adapters.hint":
    "Eén rij per runtime, en de MCP-ondersteuning die de adapter opgeeft: een bewering van de adapter, geen waarneming.",
  "settings.bypass.refused":
    "Met opzet afwezig. Met één klik elke controle uitzetten is niet te rijmen met zeggen dat je acties te beoordelen zijn.",
  "settings.bypass.why":
    "Tervin haalt haar uit de moduslijst van elke agent, zegt dat in die sessie, en weigert haar onder elke schrijfwijze: bypass-permissions, bypass_all.",
  "settings.discoveredRuntimes.hint":
    "Elke agent die Tervin herkent, of er nu een uitgebreide adapter voor is of niet.",
  "settings.breaker.none": "Geen om te gebruiken",
  "settings.breaker.link":
    "Tervin vraagt `cb` alleen waar een sessie van circuit-breaker open is, en dan geldt de weigering ervan, wat je regels ook toestaan. De plugin zet `cb` op geen PATH: link de eigen bin/cb van circuit-breaker in een map die erop staat, of elke actie onder een open sessie wordt geweigerd.",
  "settings.breaker.evals":
    "De eigen evals scoorden de kant met plugin slechter in drie van de vijf gevallen en beter in geen (gemiddeld verschil -0.147), en zijn sindsdien niet opnieuw gescoord.",
  "settings.foundAgents.hint":
    "Gelezen uit je shell-aliassen en configuratiemappen, en niets wordt vanzelf overgenomen.",
  "settings.agentProfiles.hint":
    "Eén profiel per installatie of account, en het bepaalt volledig welk account loopt: shell-aliassen gelden niet, en een CLAUDE_CONFIG_DIR uit de omgeving wordt gewist en nooit overgenomen.",
  "settings.keepRunning.hint":
    "Uit tot je het aanzet. Een nieuwe Codex-Thread die je in een eigen worktree start gaat dan door nadat je Tervin stopt, tot je hem weer opent of er een dag voorbij is. Elke andere Thread eindigt met Tervin, zoals nu.",
  "settings.keepRunning.asks":
    "Zolang Tervin gesloten is antwoordt het niets: wat de agent vraagt wacht, en wordt je voorgelegd als je Tervin opent. Wat Codex zonder vragen doet gaat door zonder dat iemand kijkt: opdrachten die zijn sandbox toelaat, en tools van je eigen MCP-servers, die buiten die sandbox lopen.",
  "settings.keepRunning.risk":
    "Het risico: elk programma dat als jou loopt kan misschien bij de agent komen terwijl Tervin gesloten is, en goedkeuren wat hij vraagt. De controles van Tervin maken dat moeilijker en voorkomen het niet.",
  "settings.keepRunning.limits":
    "Het is niet gezien dat Tervin dit met een echte beurt van Codex deed, of over een update van een geïnstalleerde app heen. Een nieuwere Tervin op de plaats van deze gaat met de agent door. Een in een andere map kan er niet mee doorgaan en hem niet stoppen. Open geen oudere zolang er een agent bewaard wordt: die kan hem misschien alleen stoppen, of weet niet dat hij er is.",
  "settings.keepRunning.switch": "{name} laten doorlopen als Tervin sluit",
  "settings.keepRunning.secret":
    "Dit profiel gebruikt een geheim via een lokaal adres, en dat adres sluit met Tervin.",
  "settings.keepRunning.none":
    "Geen van je agentprofielen kan bewaard worden: alleen Codex kan dat, via zijn app-server.",
  "settings.secretAddress.hint":
    "Laat een agent met een geheim van een site lezen, zonder dat Tervin hem het geheim geeft. Elk geheim is voor één site. Uit tot je er hier een instelt.",
  "settings.secretAddress.route":
    "{profile} krijgt een vervanger als {name}, en een adres op deze Mac als {address_env}. Verzoeken aan dat adres gaan naar {host}.",
  "settings.secretAddress.name": "Variabele van het geheim",
  "settings.secretAddress.host": "Site waar het heen gaat",
  "settings.secretAddress.address": "Variabele voor het adres",
  "settings.secretAddress.value": "Het geheim zelf",
  "settings.secretAddress.valueFor": "Het geheim zelf, voor {host}",
  "settings.secretAddress.add": "Een geheim toevoegen",
  "settings.secretAddress.row": "{host}, voor {profile}",
  "settings.secretAddress.last": "Laatst gebruikt: {method} om {time} door {thread}. {outcome}.",
  "settings.secretAddress.noOutcome": "Nog geen antwoord",
  "settings.secretAddress.unused": "Niet gebruikt sinds Tervin openging.",
  "settings.secretAddress.allows":
    "Tervin stuurt het geheim alleen naar {host}, via HTTPS, als Authorization: Bearer, en alleen om te lezen (GET en HEAD). Sommige sites veranderen iets bij een leesactie, en Tervin kan dat niet zien.",
  "settings.secretAddress.hold": "Vasthouden tot Tervin sluit",
  "settings.secretAddress.held":
    "Tervin houdt het geheim in het geheugen. {n, plural, one {Eén Thread kan} other {# Threads kunnen}} het nu gebruiken.",
  "settings.secretAddress.forget": "Het geheim vergeten",
  "settings.secretAddress.remove": "Verwijderen",
  "settings.secretAddress.partial":
    "Tervin geeft onder elke naam een vervanger door. Een kopie van de waarde elders kan nog steeds gevonden worden, en een agent kan misbruiken wat het geheim toelaat. Alleen een Thread die je in het berichtveld start of hervat mag het gebruiken. Het profiel veranderen vergeet de geheimen ervan; een ander toevoegen niet.",
  "settings.mcp.hint":
    "Tervin geeft deze aan agents die ACP spreken als een sessie begint. Claude Code en Codex lezen hun eigen configuratie en melden zich zelf aan. Hier wordt niets gevraagd of geopend tot je erop drukt.",
  "settings.mcp.none": "Er staan geen servers in {path}.",
  "settings.mcp.kind": "Soort",
  "settings.mcp.kind.stdio": "programma",
  "settings.mcp.kind.http": "HTTP",
  "settings.mcp.kind.sse": "SSE, de oudere soort",
  "settings.mcp.off": "uit in mcp.json",
  "settings.mcp.tokenFrom": "Het token ervan wordt gelezen uit {name}.",
  "settings.mcp.check": "Controleren",
  "settings.mcp.checkFor": "{name} controleren",
  "settings.mcp.checking": "{name} wordt gevraagd…",
  "settings.mcp.answers": "{name} antwoordt, en vraagt geen aanmelding.",
  "settings.mcp.answersSignedIn": "{name} antwoordt met je aanmelding.",
  "settings.mcp.isOlder": "{name} spreekt de oudere soort SSE en mcp.json zegt HTTP.",
  "settings.mcp.setOlder": "Als SSE opschrijven",
  "settings.mcp.olderSet": "{name} staat opgeschreven als SSE.",
  "settings.mcp.signedInAt": "Aangemeld bij {issuer}, {time}.",
  "settings.mcp.again": "De aanmelding is geweigerd. Druk op Controleren om opnieuw aan te melden.",
  "settings.mcp.unsaved":
    "Je Sleutelhanger nam het vernieuwde token niet aan. Het werkt tot Tervin sluit, en dan meld je je opnieuw aan.",
  "settings.mcp.signOut": "Afmelden",
  "settings.mcp.signOutOf": "Afmelden bij {name}",
  "settings.mcp.signingOut": "Wordt afgemeld…",
  "settings.mcp.signedOut.yes": "De tokens zijn hier verwijderd en bij de dienst beëindigd.",
  "settings.mcp.signedOut.notOffered":
    "De tokens zijn hier verwijderd. De dienst biedt geen manier om ze te beëindigen, dus ze verlopen vanzelf.",
  "settings.mcp.signedOut.failed":
    "De tokens zijn hier verwijderd. De dienst bevestigde niet dat ze beëindigd zijn.",
  "settings.mcp.signedOut.nothing": "Er waren geen tokens.",
  "settings.mcp.left": "Aangemeld, en niet meer in mcp.json:",
  "settings.mcp.remove": "Verwijderen",
  "settings.mcp.removing": "{name} wordt verwijderd…",
  "settings.mcp.removed": "{name} is uit mcp.json. Een agent die nu loopt houdt hem tot hij eindigt.",
  "settings.mcp.saving": "mcp.json wordt geschreven…",
  "settings.mcp.waiting": "Er wordt op je gewacht in de browser. Dit eindigt na vijf minuten.",
  "settings.mcp.cancel": "De aanmelding annuleren",
  "settings.mcp.signedIn": "Aangemeld bij {name}. Een agent heeft hem vanaf zijn volgende sessie.",
  "settings.mcp.sheet.title": "Aanmelden bij {name}",
  "settings.mcp.sheet.server": "Het token gaat naar",
  "settings.mcp.sheet.issuer": "Aangemeld door",
  "settings.mcp.sheet.opens": "Je browser opent",
  "settings.mcp.sheet.exchanges": "Ingewisseld bij",
  "settings.mcp.sheet.registers": "Tervin registreert bij",
  "settings.mcp.sheet.scopes": "Het vraagt om",
  "settings.mcp.sheet.noScopes": "niets bij naam, dus de dienst beslist",
  "settings.mcp.sheet.kept":
    "De server noemde deze adressen, en niemand hier heeft gecontroleerd wie erachter zit. Het token staat in je Sleutelhanger. Een agent krijgt een adres op deze Mac in plaats van het token, en kan gebruiken wat de aanmelding toelaat.",
  "settings.mcp.sheet.needsId":
    "Client-id, dat deze dienst nodig heeft. Registreer daar http://127.0.0.1/callback, met elke poort",
  "settings.mcp.sheet.ownId": "Client-id, als je er zelf een hebt",
  "settings.mcp.sheet.idFirst": "Geef eerst een client-id.",
  "settings.mcp.sheet.signIn": "De browser openen en aanmelden",
  "settings.mcp.close": "Sluiten",
  "settings.mcp.addOne": "Een server toevoegen…",
  "settings.mcp.form": "Een MCP-server toevoegen",
  "settings.mcp.add": "Aan mcp.json toevoegen",
  "settings.mcp.added": "{name} staat in mcp.json. Een agent heeft hem vanaf zijn volgende sessie.",
  "settings.mcp.name": "Naam",
  "settings.mcp.command": "Programma",
  "settings.mcp.args": "Argumenten, één per regel",
  "settings.mcp.envFrom": "Variabelen die het krijgt, bij naam",
  "settings.mcp.url": "Adres",
  "settings.mcp.tokenEnv": "Variabele met het token ervan, als het er een nodig heeft",
  "settings.mcp.willRun":
    "Een agent die ACP spreekt start dit programma met jouw toegang, vanaf zijn volgende sessie.",
  "settings.mcp.willReach":
    "Een agent die ACP spreekt kan deze server vanaf zijn volgende sessie gebruiken, als hij servers via HTTP aanneemt. Een die dat niet kan krijgt te horen dat hij is weggelaten.",
  "settings.mcp.hidden":
    "Dat item bevat iets wat deze velden niet kunnen tonen, zoals een verborgen teken of een leeg argument, dus het is niet ingevuld.",
  "settings.mcp.choose": "Kiezen uit een lijst…",
  "settings.mcp.unreviewed":
    "Niemand bij Tervin heeft een van deze servers beoordeeld. Gebruiken vult het formulier in, en er wordt niets toegevoegd tot je daar op Toevoegen drukt.",
  "settings.mcp.from.app": "Vastgelegd in Tervin, elk van de eigen pagina van zijn uitgever:",
  "settings.mcp.from.files":
    "Genoemd in de bestanden van je andere tools. Gebruiken toont dat ene item, zonder de waarden van de variabelen en headers ervan:",
  "settings.mcp.from.noFiles": "De bestanden van je andere tools noemen geen servers.",
  "settings.mcp.from.registry":
    "Uit een register waarvan je het adres typt. Tervin stelt er geen voor. Lezen stuurt het verzoek en de woorden waarop je zoekt, en verder niets.",
  "settings.mcp.publisher": "Van {name}:",
  "settings.mcp.use": "Gebruiken",
  "settings.mcp.useNamed": "{name} gebruiken",
  "settings.mcp.registry.address": "Adres van het register",
  "settings.mcp.registry.words": "Zoeken op, als je wilt",
  "settings.mcp.registry.read": "Dit register lezen",
  "settings.mcp.registry.reading": "Het register wordt gelezen…",
  "settings.mcp.registry.head": "{n, plural, one {Eén server} other {# servers}}, zoals vermeld op",
  "settings.mcp.registry.more": "Het register heeft meer dan deze pagina. Zoek om het in te perken.",
  "settings.mcp.registry.noWay": "Niets hier dat Tervin als één programma of adres kan opschrijven.",
  "settings.routing.off": "{n} uit",
  "settings.routing.default": "standaard {runtime}",
  "settings.routing.refused":
    "Dat is wat Tervin geladen heeft, en niet wat het bestand nu zegt, dat niet te gebruiken is: {problem}",
  "settings.routing.open": "Het bestand openen",
  "settings.routing.outside": "{reason} Het is {path}. Druk nog eens op Het bestand openen om het te openen.",
  "settings.projectInstructions.hint":
    "Instructiebestanden die deze repository al bevat, met of de runtime die je kiest elk ervan zal volgen.",
  "settings.terminalProfileForm.hint":
    "Laat het programma leeg om je loginshell te gebruiken; argumenten hebben een programma nodig om ze aan te geven.",
  "settings.terminalProfiles.hint":
    "Eén profiel per benoemde terminal: programma, argumenten, map, omgeving, uiterlijk. Een thema dat je hier instelt kleurt alleen dat paneel en laat het venster zelf met rust.",
  "settings.helpCompletion.hint":
    "Lees --help voor opdrachten waarvoor je shell geen aanvullingen heeft. Standaard uit, omdat het het programma uitvoert om de opties te lezen.",
  "settings.aliases.hint":
    "Uit je shell gelezen zodat een alias uitgeschreven wordt voordat het risico ervan wordt ingedeeld, en je ziet wat er echt loopt.",
  "settings.supervisor.hint":
    "Welk proces de pseudoterminals van je panelen heeft: een eigen proces op de achtergrond, de daemon, of dit venster waar dat niet kon. De daemon laat panelen doorlopen na een gecrasht venster, elk paneel zegt op eigen bewijs of zijn sessie terugkwam, en een paneel waarvan de daemon weg is wordt nooit als geëindigd gemeld: niets nam waar dat het eindigde.",
  "settings.pauseAgents": "Agents in rust pauzeren",
  "settings.pauseAgents.hint":
    "Voor een agent in een paneel die zegt wanneer zijn beurt eindigt, zoals Claude Code. Nooit terwijl hij werkt of op je wacht. Hij en zijn MCP-servers doen dan niets tot je erheen gaat of typt.",
  "settings.pauseAgents.never": "Nooit",
  "settings.pauseAgents.after": "{n} min",
  "settings.keepTerminals": "Terminals die doorlopen",
  "settings.label.keepTerminals": "Terminals laten doorlopen als Tervin stopt",
  "settings.keepTerminals.hint":
    "Een eigen proces van Tervin houdt ze vast, dus ze gaan door als je stopt, bijwerkt of crasht. Het start met Tervin en nooit bij het aanmelden. Als er zeven dagen niets mee verbindt, eindigt het met de terminals erin.",
  "settings.keepTerminals.next":
    "Geldt bij de volgende start. Uit eindigen nieuwe terminals met Tervin, en blijven bewaarde tot je ze stopt.",
  "settings.keepTerminals.needsRestore":
    "Laatste sessie heropenen staat uit, dus geen paneel zou erop terugkomen.",
  "settings.keepTerminals.none": "Er wordt geen terminal bewaard.",
  "settings.keepTerminals.attach": "Elke andere terminal kan ze tonen: tervin attach.",
  "settings.label.attachPrefix": "Prefixtoets van tervin attach",
  "settings.attachPrefix.hint":
    "Zoals ctrl+a. Leeg is het die uit je tmux.conf, en anders Ctrl-b. Een toets die je met --prefix geeft gaat voor beide.",
  "settings.keepTerminals.unnamed": "Terminal",
  "settings.keepTerminals.tab": "tab {n}",
  "settings.keepTerminals.notShown": "niet in dit venster",
  "settings.keepTerminals.otherVersion":
    "Een andere versie van Tervin houdt deze vast, dus deze versie kan haar niet tonen.",
  "settings.keepTerminals.readAgain": "Opnieuw lezen",
  "settings.keepTerminals.stop": "Stoppen",
  "settings.keepTerminals.stopOne": "{name} stoppen",
  "settings.keepTerminals.stopping": "Wordt gestopt…",
  "settings.keepTerminals.sure": "Stoppen, met wat erin loopt",
  "settings.keepTerminals.keep": "Behouden",
  "settings.shellIntegration.hint":
    "Optioneel: hiermee wordt elke opdracht een Block met de precieze tekst, exitstatus, duur en werkmap ervan. Tervin voegt één afgebakende regel toe en maakt eerst een reservekopie van het bestand.",
  "settings.orphanBindings.hint":
    "Acties die deze versie van Tervin niet heeft: geen ervan koppelt nu iets, en er een verwijderen verandert alleen wat er bewaard is.",
  "settings.customBindings.hint":
    "Een actie op een toetscombinatie of een reeks van twee; doorlaten wordt alleen aangeboden bij acties die kunnen zeggen of er iets gebeurde.",
  "settings.hotkey.hint":
    "Eén toetscombinatie, vastgehouden door het besturingssysteem, die Tervin naar voren haalt en weer wegzet.",
  "settings.quickHotkey.hint":
    "Een tweede toetscombinatie die één shell opent aan een rand van het scherm, over elk programma heen, en weer wegzet. Het venster van de werkruimte wordt niet aangeraakt.",
  "settings.renderer.hint":
    "WebGL houdt een doorlopend buildlog op volle beeldsnelheid; de DOM-renderer is trager en even correct.",
  "settings.promptEditing.hint":
    "Alleen het berichtveld; een terminalpaneel krijgt elke toets altijd onveranderd. ⌘⏎ verstuurt in elke modus, een gewone ⏎ is een nieuwe regel.",
  "settings.layout.hint": "Waar de tabbalk en de bestandsverkenner staan.",
  "settings.screenReader.hint":
    "De regels die de terminal tekent worden overgenomen in een live region die een schermlezer kan lezen; dat dekt alleen het raster.",
  "settings.accessibility.hint":
    "Het venster van de werkruimte draagt rollen en namen, en het aantal wachtenden is een live region; het terminalraster wordt anders gelezen, met de schakelaar hieronder.",
  "settings.graphemes.hint":
    "Bereikt panelen die na de wijziging geopend worden. zsh en bash meten een samengestelde emoji teken voor teken, dus met dit aan kan de cursor een cel of meer verkeerd staan terwijl je een opdracht bewerkt die er een bevat.",
  "settings.ligatures.toggle": "Tekent => en != als één teken, waar het lettertype die heeft.",
  "settings.ligatures.hint":
    "De eigen tekst van Tervin met vaste tekenbreedte, en het terminalraster met een eigen schakelaar. Het raster voegt een vaste lijst reeksen samen (=> != === -> en zulke), dus een ligatuur die je lettertype voor iets anders heeft wordt niet getekend.",
  "settings.keyHints.hint":
    "Een rij boven de statusbalk die de geldende koppelingen noemt, met wat er past en hoeveel er weggelaten zijn.",
  "settings.audibleBell.hint": "Speelt een korte toon op het uitvoervolume van je systeem.",
  "settings.visualBell.hint":
    "Markeert even de rand van het paneel, en de tab als hij klonk in een paneel waar je niet bent.",
  "settings.editorVim.hint":
    "In het zijpaneel dat vanuit de bestandsboom opent. Escape verlaat een modus, en in de normale modus sluit het het zijpaneel en houdt het je bewerking. :w is Bewaren.",
  "settings.guessTyping": "Bij een trage verbinding meteen tonen wat je typt",
  "settings.guessTyping.hint":
    "In een paneel waarvan de shell op een andere machine staat. Letters zijn onderstreept tot die ze getoond heeft. Alleen getekend als gezien is dat die toont wat je typt, dus niet bij een vraag om een wachtwoord, en niet op een snelle verbinding.",
  "settings.fileAutosave.hint":
    "In het bestandspaneel, een seconde nadat je stopt met typen en alleen zolang het bestand in beeld is. Een bestand dat op schijf veranderd is, of dat niet te schrijven is, wordt nooit vanzelf bewaard.",
  "settings.formatOnSave.hint":
    "In het bestandspaneel, door de taalserver die je voor het project aanzette, voor elk bewaren. Hij heeft zes seconden. Zonder antwoord wordt het bestand bewaard zoals het is, en het zijpaneel zegt dat.",
  "settings.scrollOnInput.hint":
    "Een toets brengt het beeld terug naar het lopende einde; uitvoer trekt het beeld nooit mee.",
  "settings.translucency.refused":
    "Geweigerd, niet vergeten: het vraagt een schakelaar bij het compileren die deze build niet heeft.",
  "settings.translucency.why":
    "Beide vragen een doorzichtig venster, en dat is op macOS een private API die Tauri voor de hele build meecompileert achter macOSPrivateApi. De vervanging, de terminal laten vervagen in een ondoorzichtig venster, zou de achtergrond van Tervin tonen en niet je bureaublad.",
  "settings.terminalFont.hint":
    "De tekens van powerlevel10k en starship hebben een Nerd Font nodig; zonder tonen prompts vakjes.",
  "settings.disclosure.hint":
    "Geen niveau haalt een bevestiging voor de veiligheid weg of verandert wat een agent mag doen.",
  "settings.chrome.hint":
    "Dezelfde indeling en letters met een andere set kleuren. Het terminalvlak blijft donker in beide, dus de kleuren van een programma verschuiven niet.",
  "settings.chrome.systemDeciding": "het systeem kiest",
  "triggers.project.hint":
    "Gecommit in de repository in .tervin/triggers.toml en daaruit gelezen. Tervin schrijft .tervin/ niet, dus ze staan hier in de lijst en je verandert ze daar. Ze letten al op de uitvoer van dit project, omdat vinden niets uitvoert; wat wacht op het antwoord over die map is de opdracht die een trigger uitvoert en de Thread die hij start.",
  "triggers.editing.hint": "Niets hier is van kracht tot de set bewaard is.",
  "triggers.own.hint":
    "Een reguliere expressie over de uitvoer van elk open paneel, regel voor regel vergeleken. Het vinden zelf voert niets uit en verstuurt niets: wat een treffer doet kies je hieronder per trigger.",
  "connections.layouts.hint":
    "Opstellingen van panelen met een naam, die je kunt heropenen. Een bewaarde opdracht wordt aangeboden en Return is aan jou, tenzij de opstelling je iets vraagt: dan zie je elke opdracht, en Openen voert ze uit.",
  "connections.wsl.hint": "Distributies van het Windows Subsystem for Linux.",
  "connections.multiplexers.hint": "Bestaande sessies. Aankoppelen gebruikt de sessie en start geen nieuwe.",
  "connections.shells.hint":
    "Je geïnstalleerde shells. Tervin start ze als loginshell, dus je prompt, aliassen en plugins blijven zoals ze zijn.",
  "connections.saved.hint":
    "Je eigen namen voor de verbindingen die je gebruikt. De naam is van Tervin: ze verandert ~/.ssh/config niet, en er wordt niets geheims bewaard.",
  "palette.text.hint": "Waarmee het terminalvlak gelezen wordt als een programma helemaal geen kleur noemt.",
  "palette.ansi.hint":
    "Programma's kiezen een vak, geen kleur, dus deze zestien bepalen hoe ls, git en een prompt-framework eruitzien.",
  "plan.revision": "voorgesteld {at}",
  "plan.proposedBy.fallback": "De agent",
  "plan.save.busy": "Wordt bewaard…",
  "plan.save.why": "Schrijf dit terug naar {path}, over wat de agent schreef heen",
  "plan.save.done": "Plan bewaard in {path}.",
  "plan.save.matches": "Het bestand is gelijk aan dit plan.",
  "plan.save.notYet": "Dit plan staat nog niet in het bestand.",
  "plan.rendered": "Opgemaakt lezen",
  "plan.rendered.why": "Opgemaakt lezen, in de markdownweergave van Tervin",
  "plan.pane": "Het paneel waarin het loopt",
  "plan.pane.why":
    "Toon het paneel waarin deze Thread werkt, en bied hier de weg terug aan. Tervin legt het paneel per Thread vast en niet per stap, dus dit is het paneel van het hele plan en niet van één stap.",
  "plan.takeSteps": "{n, plural, one {De # stap eruit halen} other {De # stappen eruit halen}}",
  "plan.takeSteps.why":
    "{n, plural, one {Van het # genummerde punt een stap maken die} other {Van de # genummerde punten stappen maken die}} je kunt verplaatsen en overslaan. Ze worden jouw herziening, niet het plan van de agent.",
  "plan.backToDocument": "Het document bewerken",
  "plan.backToDocument.why": "Terug naar het plan als document, met elke verplaatsing er al in",
  "plan.onDisk": "Op schijf in",
  "plan.document.note":
    "Een document en geen lijst met stappen: hier is niets te verplaatsen of over te slaan, en de markdown hieronder staat er zoals de agent hem schreef.",
  "plan.document.asWritten": "Zoals de agent het schreef",
  "plan.document.asStands": "Het plan zoals het nu is",
  "plan.steps.label": "Stappen",
  "plan.state.observedSuffix": " · waargenomen",
  "plan.step.skipped": "overgeslagen",
  "plan.step.included": "opgenomen",
  "plan.step.skip": "Overslaan",
  "plan.step.include": "Opnemen",
  "plan.dragHint": "Sleep een stap om te verplaatsen.",
  "plan.refused.staysOnRecord": "en hij blijft vastgelegd",
  "plan.guidance.ended":
    "Deze Thread is geëindigd, dus er kan niets naar terug gestuurd worden. Het plan is nog wel uit te voeren: bewerk het hier en start een nieuwe Thread.",
  "plan.guidance.waiting.document":
    "De agent wacht. Keur het goed, of bewerk het plan hierboven en stuur de herziening terug.",
  "plan.guidance.waiting.steps":
    "De agent wacht. Keur het goed, herzie de stappen, of draag het over vanuit de kop van de Thread.",
  "plan.guidance.working": "De agent is voorbij dit plan en is bezig. Er is niets goed te keuren.",
  "plan.guidance.idle.document":
    "De agent is gestopt en hier wordt niets vastgehouden. Bewerk het plan hierboven en stuur de herziening terug als prompt.",
  "plan.guidance.idle.steps":
    "De agent is gestopt en hier wordt niets vastgehouden. De stappen herzien stuurt ze terug als prompt.",
  "plan.sending": "Versturen…",
  "plan.approve": "Goedkeuren en doorgaan",
  "plan.approve.why": "Zeg de agent dat hij met dit plan verder kan",
  "plan.approve.notWaiting": "De agent wacht nu niet op een beslissing",
  "plan.sendRevision": "Herzien plan versturen",
  "plan.sendRevision.why": "Stuur het herschikte plan terug naar de agent",
  "plan.sendRevision.nothingEdited": "Verplaats, bewerk of sla eerst een stap over",
  "plan.newThread": "In een nieuwe Thread uitvoeren",
  "plan.newThread.why":
    "Zet dit plan in het berichtveld als prompt van een nieuwe Thread. Er wordt niets verstuurd tot je op Versturen drukt.",
  "plan.newThread.done":
    "Het plan staat in het berichtveld, dat nu een nieuwe Thread start. Er is nog niets verstuurd.",
  "tasks.title": "Gecommit in deze repo",
  "tasks.couldNotRead": "Kon niet gelezen worden",
  "tasks.sequences.dir": ".tervin/workflows/",
  "tasks.notice.noPane": "Er is geen paneel om een reeks in uit te voeren.",
  "tasks.state.runsNothing": "in de lijst, voert niets uit",
  "tasks.state.consented": "toegestaan",
  "tasks.state.stale": "verouderd, bytes veranderd",
  "tasks.state.notEnabled": "in de lijst, niet ingeschakeld",
  "tasks.openInWorkflows": "Openen in Workflows",
  "tasks.fillInWorkflows": "Invullen in Workflows",
  "tasks.run": "Uitvoeren",
  "tasks.cancel": "Annuleren",
  "tasks.unused.keys":
    "{keys} {n, plural, one {is een sleutel} other {zijn sleutels}} waar deze build niets mee doet",
  "tasks.unused.arguments":
    "{names} {n, plural, one {is gedeclareerd} other {zijn gedeclareerd}} en door geen opdracht gebruikt",
  "tasks.unused.adoptedByNothing": ". Gelezen en in de lijst gezet, en door niets overgenomen.",
  "tasks.detail.reading": "De opdrachten die deze reeks zou versturen worden gelezen…",
  "tasks.detail.unfilled":
    "{names} {n, plural, one {heeft} other {hebben}} geen waarde en geen standaard, dus deze reeks kan niet vanaf hier gestart worden.",
  "tasks.run.unfilled": "Deze reeks heeft waarden zonder standaard.",
  "tasks.run.unread": "De opdrachten die deze reeks zou versturen zijn niet gelezen.",
  "tasks.consent.noCommandLine":
    "Dit bestand bevat geen opdrachtregel: niets om uit te voeren, niets om mee in te stemmen.",
  "tasks.consent.stale":
    "De .tervin/ van dit project veranderde nadat je instemde. Lees de nieuwe regels en stem opnieuw in: Projectmap openen, hierboven.",
  "tasks.consent.unasked":
    "De .tervin/ van dit project is niet ingeschakeld, dus hier is niets te starten. Projectmap openen, hierboven.",
  "tasks.consent.notRead":
    "De regels hierboven zijn die van het bestand. Wat deze reeks zou versturen is niet gelezen, dus Uitvoeren wordt niet aangeboden.",
  "tasks.consent.inFlight": "Er wordt niets verstuurd zolang “{name}” nog bezig is.",
  "tasks.consent.hole":
    "Een waarde zonder standaard blijft als gat in de opdracht staan, dus deze reeks kan niet vanaf hier gestart worden.",
  "tasks.consent.unreadable":
    "De regels die deze reeks zou versturen konden niet gelezen worden, dus er is niets mee te starten. De regels hierboven zijn die van het bestand.",
  "tasks.consent.reading":
    "De opdrachten worden gelezen. Er is niets te starten voordat ze op het scherm staan.",
  "tasks.consent.unobserved":
    "Een reeks stopt bij de eerste stap die niet slaagt, en het paneel in focus kan niet melden wat een stap deed, dus er wordt niets naartoe verstuurd.",
  "tasks.consent.ready":
    "Dit zijn de eigen regels van het bestand, met gaten en al. Elk wordt aan Tervin Rules voorgelegd, bij de prompt van het paneel in focus getypt en verstuurd, en de run stopt bij de eerste stap die niet slaagt.",
  "tasks.triggers.inForce": "{n} van kracht",
  "tasks.trigger.fromProject": "uit .tervin/",
  "tasks.trigger.fromProject.why":
    "Gecommit in .tervin/triggers.toml van dit project. Tervin leest die map en schrijft er nooit in, dus deze is hier en in Instellingen niet te bewerken.",
  "tasks.trigger.neverMatched": "Heeft niets gevonden sinds dit venster openging",
  "tasks.trigger.lastMatched": "Laatste treffer {at}",
  "tasks.background.count": "{n} in deze sessie",
  "tasks.background.running": "{n} bezig",
  "tasks.reindex.why": "Vervangt de index die @pad-aanvulling en het zoeken van bestanden lezen.",
  "tasks.reindex.failed": "De bestandsindex kon niet opnieuw gebouwd worden: {error}",
  "impact.dependents":
    "{n, plural, one {# plek hangt} other {# plekken hangen}} af van {what}, binnen drie stappen.",
  "impact.dependents.atLeast":
    "Minstens {n, plural, one {# plek hangt} other {# plekken hangen}} af van {what}.",
  "impact.dependents.inferred":
    "{n, plural, one {# plek hangt} other {# plekken hangen}} misschien af van {what}, sommige gevonden op naam.",
  "impact.dependents.none": "Er is niets gevonden dat afhangt van {what}.",
  "impact.tests": "{n, plural, one {# test voert} other {# tests voeren}} het uit.",
  "impact.tests.atLeast": "Minstens {n, plural, one {# test voert} other {# tests voeren}} het uit.",
  "impact.tests.inferred":
    "{n, plural, one {# test voert} other {# tests voeren}} het misschien uit, sommige gevonden op naam.",
  "impact.tests.none": "Er is geen test gevonden die het uitvoert.",
  "impact.what.file": "dit bestand",
  "impact.what.one": "{name}",
  "impact.what.more": "{name} en nog {n}",
  "impact.read.none_seen": "Proofmesh, over commit {commit}:",
  "impact.read.other_file":
    "Proofmesh, over commit {commit}, las een andere versie van dit bestand dan die bewerkt wordt:",
  "impact.read.not_compared":
    "Proofmesh, over commit {commit}; Tervin kon niet zien of het dit bestand las zoals het bewerkt wordt:",
  "impact.list.dependents": "Hangt ervan af",
  "thread.event.claim": "Proofmesh-controle van de agent: {verdict}",
  "recipe.read": "Het recept lezen",
  "recipe.reading": "Het recept wordt uit je Proofmesh gelezen…",
  "recipe.lead":
    "De agent maakte dit klaar zodat Proofmesh het één keer uitvoert, in een kopie van de bestanden van snapshot. Goedkeuren bindt alles ervan:",
  "recipe.expires": "Proofmesh houdt het vast tot {at}.",
  "recipe.state": "Proofmesh zegt dat dit recept {state} is, dus het is hier niet goed te keuren.",
  "recipe.run": "Goedkeuren en uitvoeren",
  "recipe.running": "Wordt goedgekeurd en uitgevoerd…",
  "recipe.asYou":
    "Beide opdrachten zijn van jou: Tervin Rules wordt over elk gevraagd, en elk is een rij van jou in de Ledger.",
  "recipe.unsandboxed":
    "Tervin voert het zonder container uit: Proofmesh begrenst dan alleen de tijd en de uitvoer. De opdracht loopt als gewoon proces op deze Mac, met je bestanden en netwerk, wat de binding ook zegt.",
  "review.deletion.used":
    "Proofmesh, over commit {commit}: {n, plural, one {# plek gebruikt} other {# plekken gebruiken}} {name}, dat dit verwijdert:",
  "review.deletion.used_unnamed":
    "Proofmesh, over commit {commit}: iets gebruikt {name}, dat dit verwijdert, al noemt het geen plek: {why}",
  "review.deletion.unused":
    "Proofmesh, over commit {commit}: niets wat het kan zien gebruikt {name}, dat dit verwijdert.",
  "review.deletion.unknown":
    "Proofmesh, over commit {commit}, kon niet zeggen of iets {name} gebruikt, dat dit verwijdert.",
  "impact.list.tests": "Tests die het uitvoeren",
  "impact.list.more": "en nog {n}",
  "impact.list.inferred": "(gevonden op naam)",
  "impact.list.limits": "Wat het zegt niet te kunnen zien",
  "impact.mainCheckout":
    "Proofmesh leest de hoofdcheckout van het project, nooit de eigen worktree van een agent, en kan wijzigingen gelezen hebben die niemand gecommit heeft; alleen dit bestand is vergeleken. Het verandert niets aan wat Tervin Rules beslissen.",
  "unknot.map": "volgens unknot {version} op {commit}",
  "unknot.noCommit": "onbekende commit",
  "unknot.stale": "verouderd: kaart van {mapped}, HEAD op {head}; `unknot map` vernieuwt haar",
  "unknot.reaches": "Raakt, volgens de kaart van Unknot",
  "unknot.reading": "de kaart van Unknot wordt gelezen",
  "unknot.outside": "De kaart van Unknot heeft geen knoop op dit pad.",
  "unknot.importer": "geïmporteerd door {id}",
  "unknot.importers": "geïmporteerd door {n} modules",
  "unknot.hub": "plaats {rank} van de eerste {listed} op inkomende {edge_type}",
  "unknot.cut": "{n} getoond, afgekapt door de grens van Unknot",
  "unknot.confidence": "zekerheid {value}",
  "unknot.mcp":
    "binnen een Unknot-run worden MCP-servers buiten mcp.allowed_servers van Unknot geweigerd door de hooks van Unknot",
  "unknot.verdict":
    "De goedkeuring van wijzigingen door Unknot staat los hiervan: `unknot approve {slice} --role <role> --as <you>` in een paneel waarin je typt; deze slice is {state} volgens unknot",
  "unknot.override": "Goedkeuren tegen Unknot in",
  "unknot.bundle.ledger": "De eerste leesactie legt het rapport van Unknot vast in de Ledger.",
  "unknot.bundle.read": "De bewijsbundel van Unknot lezen",
  "unknot.bundle.title": "De bewijsbundel van Unknot",
  "unknot.bundle.broker": "geverifieerd door de broker van Unknot",
  "unknot.bundle.human": "mens",
  "unknot.bundle.diff": "diff.patch",
  "unknot.bundle.uncertainties": "uncertainties.md",
  "unknot.bundle.recovery": "recovery.md",
  "unknot.architecture": "Architectuur, volgens Unknot",
  "unknot.hubs": "Hubs op inkomende {type}",
  "unknot.cycleLink": " → ",
  "unknot.cycles": "Cycli",
  "unknot.cycleCut": "Unknot kapte deze lijst met cycli af.",
  "unknot.none": "Geen gemeld",
  "unknot.diagnose": "unknot diagnose uitvoeren (legt een run vast in .unknot/)",
  "unknot.ran": "Laatste diagnose om {time}",
  "unknot.finding": "{id} · {kind} · {risk} · prioriteit {priority}, {source}",
  "unknot.unknown": "onbekend",
  "unknot.explain": "Uitleggen",
  "unknot.noAnswer": "kan niet antwoorden",
  "unknot.alternatives": "Alternatieven",
  "unknot.accept": "unknot accept {id} --rationale \"\"",
  "unknot.fill": "Een paneel vullen met {command}",
  "unknot.slice": "{state} volgens unknot",
  "unknot.campaign": "Plannen vanuit een Unknot-campagne",
  "unknot.campaigns": "Campagnes",
  "unknot.write": "Het Spec-bestand schrijven",
  "unknot.file": "{n, plural, one {De # voorgestelde Task} other {De # voorgestelde Tasks}} aanmaken",
  "unknot.filed": "Plan aangemaakt",
  "unknot.created": "{n, plural, one {# Task} other {# Tasks}} aangemaakt op het Board.",
  "unknot.diagnosing": "unknot diagnose loopt en legt een run vast in .unknot/…",
  "unknot.bundle.reading": "De bewijsbundel van Unknot wordt gelezen…",
  "unknot.specs.loading": "De Spec-bestanden van het project worden gelezen…",
  "unknot.specs.busy": "Er wordt gewacht tot de lopende bewerking van Specs klaar is.",
  "approvalCard.heading": "Agent wacht op goedkeuring",
  "approvalCard.headingObserved": "Actie van agent waargenomen",
  "approvalCard.stages": "Hoe {agent} de opdracht opsplitste",
  "approvalCard.stage.incomplete": "(niet alles ervan)",
  "approvalCard.stage.resolution": "{agent} noemt het:",
  "approvalCard.stage.prefix": "{agent} stelt voor altijd toe te staan:",
  "approvalCard.stage.noRule": ". Tervin schrijft geen zo'n regel.",
  "approvalCard.waited": "{agent} · wacht {age}",
  "approvalCard.age.now": "minder dan 1 min",
  "approvalCard.age.minutes": "{n} min",
  "approvalCard.age.hours": "{n} u",
  "approvalCard.command": "Opdracht die {agent} wil uitvoeren",
  "approvalCard.commandObserved": "Opdracht die {agent} uitvoerde",
  "approvalCard.rule": "Past bij je regel {rule}.",
  "approvalCard.where": "Waar",
  "approvalCard.host": "Op {host}",
  "approvalCard.more": "Meer antwoorden",
  "approvalCard.position": "Verzoek {n} van {total} in dit paneel",
  "approvalCard.recorded": "Je antwoord wordt vastgelegd in Geschiedenis.",
  "approvalCard.paused": "{agent} staat stil tot je antwoordt.",
  "tokenLimit.title": "Tokenlimiet",
  "tokenLimit.field": "Tokens",
  "tokenLimit.hint":
    "Bij dit aantal tokens pauzeert de agent van de Task en vraagt hij het jou. Elke token die zijn runtime meldt telt mee, ook die uit de cache, en een agent die er geen meldt wordt nooit gestopt. Laat het leeg voor geen limiet.",
  "tokenLimit.notANumber": "Een heel getal boven nul, zoals 50.000.",
  "tokenLimit.save": "Bewaren",
  "tokenLimit.raise": "De limiet verhogen",
  "tokenLimit.raise.above": "Zet hem boven de {used} die al gebruikt zijn.",
  "tokenLimit.stop": "De agent stoppen",
  "tokenLimit.stop.reason": "Gestopt bij de tokenlimiet van zijn Task.",
  "tokenLimit.card": "{used} van {limit} tokens gebruikt",
  "tokenLimit.card.none": "Limiet {limit} tokens, geen gemeld",
  "approvalCard.keysHeld": "Typen in dit paneel wordt vastgehouden tot je antwoordt.",
  "paneHead.split": "Paneel splitsen",
  "paneHead.close": "Paneel sluiten",
  "paneHead.broadcast": "Uitzenden",
  "paneHead.broadcast.why":
    "Wat je in een deelnemend paneel typt gaat naar elke deelnemer. Een paneel dat er bij het aanzetten buiten bleef, of dat sindsdien geopend is, doet niet mee, en een paneel in een andere tab ook niet, tenzij je het toevoegde.",
  "paneHead.keyPrefix": "{chord} wacht",
  "paneHead.keyPrefix.why":
    "{chord} begint een reeks toetsen. Escape annuleert haar. Een toets die er niet bij hoort gaat naar het paneel, na de toetsen die hier vastgehouden worden.",
  "paneHead.focused": "in focus",
  "paneHead.zoomed": "Ingezoomd · {n} verborgen",
  "paneHead.zoomed.waiting": "{n} wachtend",
  "paneHead.zoomed.why":
    "Dit paneel vult zijn tab. {n, plural, one {Het andere paneel is verborgen en loopt} other {De andere # panelen zijn verborgen en lopen}} door; nog eens Zoom pane toont ze.",
  "paneHead.rename": "Dubbelklik om dit paneel te hernoemen.",
  "paneHead.runsIn.python": "py {name}",
  "paneHead.runsIn.python.why":
    "De Python-omgeving die de shell van dit paneel bij zijn laatste prompt meldde.",
  "paneHead.runsIn.node": "node {name}",
  "paneHead.runsIn.node.why":
    "De versie in de map van de node die de shell van dit paneel zou starten. Tervin voerde hem niet uit.",
  "paneHead.runsIn.kube": "k8s {name}",
  "paneHead.runsIn.kube.why":
    "De huidige context in het bestand dat de shell van dit paneel aan kubectl geeft, gelezen bij de laatste prompt in welk paneel ook. Een wijziging buiten Tervin blijkt bij de volgende, en --context op een opdracht gaat ervoor.",
  "paneHead.runsIn.none":
    "De shell van het paneel in focus meldde geen Python-omgeving, geen Node-versie die Tervin kan lezen en geen Kubernetes-context.",
  "paneHead.branchOutside":
    "Er wordt geen branch getoond: deze map ligt buiten het open project, en Tervin leest git alleen daarbinnen.",
  "glyph.running": "Bezig",
  "glyph.waitingApproval": "Wacht op goedkeuring",
  "glyph.waitingAnswer": "Wacht op een antwoord",
  "glyph.observed": "Waargenomen",
  "glyph.queued": "In de wachtrij",
  "glyph.merging": "Wordt gemerged",
  "glyph.finished": "Klaar",
  "glyph.failed": "Mislukt",
  "glyph.stopped": "Gestopt",
  "glyph.exit": "exit {code}",
  "glyph.done": "Klaar",
  "glyph.cancelled": "Geannuleerd",
  "glyph.notReviewed": "Niet beoordeeld",
  "glyph.accepted": "Geaccepteerd",
  "glyph.found": "Gevonden",
  "glyph.notFound": "Niet gevonden",
  "glyph.couldNotCheck": "Kon niet controleren",
  "card.feed": "Opdrachten die klaar zijn",
  "card.copy": "Uitvoer kopiëren",
  "card.checkpoint.title":
    "Checkpoint {sha}, gemaakt vlak nadat deze opdracht klaar was: deze kopie van de repo zoals ze toen was. Opent het in Review, waar het teruggezet kan worden.",
  "card.copied": "De uitvoer van {command} gekopieerd",
  "card.copiedCommands": "{n, plural, one {# opdracht gekopieerd} other {# opdrachten gekopieerd}}",
  "card.copiedOutputs": "De uitvoer van {n} opdrachten gekopieerd",
  "card.copiedBoth":
    "{n, plural, one {# opdracht en de uitvoer ervan gekopieerd} other {# opdrachten en hun uitvoer gekopieerd}}",
  "card.copyEmpty": "Er is geen uitvoer om te kopiëren, dus er is niets gekopieerd.",
  "card.menu": "Acties voor {command}",
  "card.menu.footer":
    "Terugzetten typt de opdracht bij de prompt van dit paneel. Er wordt geen Return meegestuurd; de toetskoppelingen van je shell gelden.",
  "card.menu.copyCommand": "Opdracht kopiëren",
  "card.menu.copyBoth": "Opdracht en uitvoer kopiëren",
  "card.menu.bookmark": "Bladwijzer",
  "card.menu.put": "Terugzetten bij de prompt",
  "card.menu.putSudo": "Terugzetten met sudo",
  "card.menu.find": "Zoeken in deze uitvoer",
  "card.menu.filter": "Alleen gevonden regels tonen",
  "card.filter.name": "De uitvoer van {command} doorzoeken",
  "card.filter.query": "Tekst om te vinden",
  "card.filter.case": "Hoofdlettergevoelig",
  "card.filter.invert": "Omkeren",
  "card.filter.invert.name": "Regels die er niet bij passen",
  "card.filter.only": "Alleen gevonden",
  "card.filter.context": "Regels eromheen",
  "card.filter.prev": "Vorige gevonden regel",
  "card.filter.next": "Volgende gevonden regel",
  "card.filter.clear": "Wissen",
  "card.filter.reading": "De opgeslagen uitvoer wordt gelezen",
  "card.filter.searching": "Er wordt gezocht",
  "card.filter.invalid": "Nog geen volledige reguliere expressie",
  "card.filter.aside":
    "Elke regel wordt getoond zolang het eigen zoeken van het paneel bij deze opdracht is.",
  "card.filter.stopped": "Dit patroon liep 2 seconden en is gestopt. Elke regel wordt getoond.",
  "card.filter.failed": "De uitvoer kon niet doorzocht worden: {detail}",
  "card.filter.count":
    "{n, plural, one {# regel past erbij} other {# regels passen erbij}} van {total}, {hidden} verborgen",
  "card.filter.at": "Treffer {at}:",
  "card.filter.unread":
    "{n, plural, one {De eerste regel is} other {De eerste # regels zijn}} niet gelezen, dus niet geteld.",
  "card.filter.more": "{n, plural, one {Nog # gevonden regel tonen} other {Nog # gevonden regels tonen}}",
  "card.filter.window":
    "Regels {from} tot {to} van {total} zijn getekend. Ga naar een treffer om de andere te zien.",
  "card.menu.save": "Bewaren in een bestand…",
  "card.menu.select": "Selecteren",
  "card.menu.deselect": "Uit de selectie halen",
  "card.bookmarked": "Met bladwijzer",
  "card.selected": "Geselecteerd",
  "card.selection": "{n, plural, one {# opdracht geselecteerd} other {# opdrachten geselecteerd}}",
  "card.selection.commands": "Opdrachten kopiëren",
  "card.selection.outputs": "Uitvoer kopiëren",
  "card.selection.both": "Beide kopiëren",
  "card.selection.clear": "Selectie wissen",
  "card.put.running":
    "In dit paneel loopt een opdracht, dus er is geen prompt om hem bij te zetten. Er is niets getypt.",
  "card.put.noShell": "Dit paneel heeft geen shell die dit venster kan bereiken, dus er is niets getypt.",
  "app.notice.noEarlierBookmark":
    "Geen eerdere opdracht met bladwijzer in dit paneel. Geschiedenis toont elke bladwijzer.",
  "app.notice.noLaterBookmark": "Geen latere opdracht met bladwijzer in dit paneel.",
  "card.copyFailed":
    "De opgeslagen uitvoer van {command} kon niet gelezen worden, dus er is niets gekopieerd: {detail}",
  "card.fold.more": "{n, plural, one {Nog # regel tonen} other {Nog # regels tonen}}",
  "card.fold.full": "De volledige uitvoer tonen ({size})",
  "card.fold.fewer": "Minder regels tonen",
  "card.fold.showing": "De laatste {shown} van {total} regels worden getoond",
  "card.fold.showingLast": "De laatste {shown} regels worden getoond",
  "card.earlier": "{n, plural, one {# eerdere regel tonen} other {Eerdere regels tonen, # hierboven}}",
  "card.stored.failed":
    "De opgeslagen uitvoer kon niet gelezen worden, dus dit is wat er op het scherm stond: {detail}",
  "card.stored.aboveFailed":
    "{n, plural, one {# regel} other {# regels}} hierboven {n, plural, one {kon} other {konden}} niet uit de opgeslagen uitvoer gelezen worden: {detail}",
  "card.ended": "Geëindigd, nog geen status gemeld",
  "card.stillRunning": "Loopt nog",
  "card.interrupted": "Onderbroken",
  "card.unknown": "Geen exitstatus gemeld",
  "card.unrecorded": "Er is niets over deze opdracht bij het venster aangekomen. Getekend vanaf het scherm.",
  "card.trimmed":
    "De eerste regels waren al uit de terminalgeschiedenis voordat deze kaart gemaakt werd. Geschiedenis heeft de opgeslagen uitvoer.",
  "card.source.replay": "Uitvoer die de supervisor van de panelen opnieuw afspeelde",
  "card.source.restore": "Teruggezet uit de vorige sessie",
  "card.source.before": "Afgedrukt voor de eerste prompt",
  "card.source.unpaired": "Uitvoer die bij geen opdracht hoort die Tervin vastlegde",
  "card.agent.ran": "{agent} voerde dit uit",
  "card.agent.someone": "De agent",
  "card.agent.excerpt": "Zoals de agent het meldde. Het kan onvolledig zijn.",
  "card.group": "Opdrachten die {agent} in dit paneel uitvoerde, buiten een opdracht die Tervin vastlegde",
  "typedCompletions.name": "Aanvullingen voor het woord dat getypt wordt",
  "typedCompletions.keys": "↓ om te kiezen, esc om te sluiten",
  "typedCompletions.keysMarked": "↵ typt het zonder Return, esc om te sluiten",
  "typedCompletions.count": "{count} in totaal",
  "typedCompletions.quoting": "{count} andere hebben aanhalingstekens nodig",
  "describe.noPrompt":
    "Tervin ziet geen prompt in het paneel in focus: er leest misschien een programma, of de shell ervan zegt niet waar zijn prompt is. Tervin typt de regel daar niet. Kopieer hem.",
  "describe.fullScreen":
    "Een programma op volledig scherm gebruikt het paneel in focus en zou de regel als eigen toetsen lezen, dus Tervin typt hem daar niet. Kopieer hem.",
  "describe.password":
    "Het paneel in focus leest invoer die het niet toont, zoals een wachtwoord, dus Tervin typt daar niet. Kopieer de regel.",
  "describe.taken": "Het paneel in focus staat niet meer bij een prompt, dus er is niets getypt.",
  "describe.copy": "Kopiëren",
  "describe.copied": "De regel is gekopieerd.",
  "describe.notCopied": "De regel kon niet gekopieerd worden.",
  "aliasOffer.row": "is een alias voor {expansion}",
  "aliasOffer.sentence": "{name} is een alias voor",
  "aliasOffer.type": "In de regel zetten",
  "aliasOffer.gone": "De regel of de alias is niet meer wat er getoond werd, dus er is niets veranderd.",
  "optionHelp.name": "Opties op deze regel",
  "optionHelp.source": "In de woorden van {program} --help",
  "optionHelp.unsaid":
    "De shell van dit paneel noemt zijn functies en aliassen niet, dus een die hier onder die naam gemaakt is wordt niet gezien.",
  "optionHelp.none": "geen hulp gevonden",
  "optionHelp.noneFor": "Geen hulp gevonden voor {options}.",
  "optionHelp.off":
    "Tervin leest de eigen hulp van een programma alleen met de schakelaar --help aan in Instellingen, Shell-integratie.",
  "optionHelp.notRun":
    "Er is geen programma uitgevoerd: Tervin voert --help alleen uit voor een naam op je PATH waarvan je shell de opties niet aanvult.",
  "optionHelp.rest": "Wat na een aanhalingsteken of een operator staat wordt niet gelezen.",
  "completionMenu.filter": "Aanvullingen filteren",
  "completionMenu.noMatch": "Geen van de {count} aanvullingen past bij wat je hier typte.",
  "completionMenu.tab": "Nog eens Tab laat het aan je shell over.",
  "card.correction": "Bedoelde je",
  "card.correction.title":
    "Typt dit bij de prompt. Er wordt geen Return meegestuurd; de toetskoppelingen van je shell gelden.",
  "card.correction.busy":
    "Er staat al tekst bij deze prompt, of er loopt een opdracht, dus er is niets getypt. Maak de regel leeg en druk er nog eens op.",
  "card.evicted":
    "{n, plural, one {# oudere opdracht staat} other {# oudere opdrachten staan}} in Geschiedenis",
  "paneHead.agentCommands": "{n, plural, one {# opdracht loopt} other {# opdrachten lopen}}",
  "decisions.gate.enforced_allow": "Toegestaan",
  "decisions.gate.enforced_deny": "Geweigerd",
  "decisions.gate.enforced_unanswered": "Niet beantwoord",
  "decisions.gate.observed": "Waargenomen",
  "decisions.gate.ungated": "Niet gevraagd",
  "decisions.gate.unreadable": "Onleesbaar",
  "glyph.connected": "Verbonden",
  "glyph.ownedHere": "Van dit venster",
  "glyph.lost": "Kwijt",
  "glyph.unreachable": "Niet bereikbaar",
  "launchpad.title": "Launchpad",
  "launchpad.where":
    "Launchpad toont de open issues en pull requests van deze repository, en maakt van een issue een Task. Open het vanuit het palet of vanuit een wijzigingenset.",
  "launchpad.reading": "De open issues en pull requests worden via gh gelezen.",
  "launchpad.sentence":
    "Open op github.com/{repo}, zoals gh het las. Maak een Task leest dat issue via gh en zet het op het Board. Het verandert niets op GitHub en start geen agent.",
  "launchpad.more": "GitHub kan er meer hebben dan de {n} van elk die gelezen worden.",
  "launchpad.issues": "Issues",
  "launchpad.pulls": "Pull requests",
  "launchpad.none": "Geen open.",
  "launchpad.take": "Maak een Task",
  "launchpad.takeOne": "Maak een Task van #{n}",
  "launchpad.held": "Op {key}",
  "launchpad.voice": "Review Voice vragen wat jouw review nodig heeft",
  "launchpad.voice.sentence":
    "Voert review-voice uit met de aanmelding van je gh. Het doorzoekt je hele GitHub-account op pull requests die om jou vragen, aan jou toegewezen zijn of die jij beoordeelde, en toont die in de repositories die .review-voice/config.yaml van dit project noemt. Dat bestand kan het ook je teams, CODEOWNERS en pull requests laten lezen waar niemand je over vroeg. Het start geen review.",
  "launchpad.voice.title": "Heeft jouw review nodig, volgens review-voice",
  "launchpad.voice.none": "Het noemt er geen.",
  "launchpad.voice.more":
    "{reached} niet bereikt in deze ronde, {outside} zoekresultaten buiten de repositories die het noemt.",
  "launchpad.voice.cut": "Het zegt dat zijn zoekopdracht onvolledig kan zijn.",
  "launchpad.voice.asking": "review-voice wordt gevraagd",
  "launchpad.took": "#{n} is {key} op het Board.",
  "mergeQueue.title": "Mergewachtrij",
  "mergeQueue.reading": "De mergewachtrij wordt gelezen.",
  "mergeQueue.unread": "De mergewachtrij kon niet gelezen worden: {why}",
  "mergeQueue.empty":
    "Er staat niets in de wachtrij. Goedkeuren en mergen merget een Task meteen waar niets ervoor staat, hij in geen set zit en zijn branch de nieuwste commit van het doel heeft. Elke andere wacht hier.",
  "mergeQueue.how":
    "Branches worden één voor één gemerged, en een set in één keer. Buiten een set wordt elke branch op de vorige gerebased, tot één commit gemaakt en {checks}, en dan wordt die commit gemerged. Terugsturen of Afwijzen haalt een Task eruit.",
  "mergeQueue.checks.none": "niet gecontroleerd, omdat dit project geen controles heeft",
  "mergeQueue.checks.one": "gecontroleerd met de 1 controle van het project",
  "mergeQueue.checks.many": "gecontroleerd met de {n} controles van het project",
  "mergeQueue.next": "Volgende mergen",
  "mergeQueue.first": "Wordt hierna in {target} gemerged.",
  "mergeQueue.now": "Wordt nu in {target} gemerged.",
  "mergeQueue.behind": "In de wachtrij achter {key}.",
  "mergeQueue.behind.paths": "In de wachtrij achter {key}. Beide raken {path}.",
  "mergeQueue.behind.more": "In de wachtrij achter {key}. Beide raken {path} en nog {n}.",
  "mergeQueue.stopped.override":
    "Volgende mergen probeert het opnieuw. Goedkeuren en mergen in het oordeel merget het zoals het is, zonder deze controles, waar de branch ervan de nieuwste commit van het doel heeft.",
  "mergeQueue.stopped.candidate":
    "Volgende mergen probeert het opnieuw. Goedkeuren en mergen in het oordeel begint opnieuw vanaf de kandidaat van Orbit, en deze controles lopen opnieuw.",
  "mergeQueue.breaker": "circuit-breaker, gevraagd voor de merge: {words}.",
  "mergeQueue.voice": "review-voice: {words}.",
  "mergeQueue.lane": "Arena-lane {lane}, door jou gekozen. {then}",
  "mergeQueue.check": "{name}: {said}, zoals Tervin het waarnam.",
  "mergeQueue.with": "Merget samen met {key}, alles of niets.",
  "mergeQueue.waits": "Goedgekeurd. Wacht op {keys} uit zijn set.",
  "mergeQueue.stopped.set":
    "Volgende mergen probeert de hele set opnieuw. Haal de set uit elkaar om elk apart te mergen.",
  "mergeSet.title": "Samen mergen",
  "mergeSet.how":
    "Kies Tasks in Review die de wachtrij samen merget of helemaal niet. Tervin weet niet of Tasks los van elkaar staan. Kijken toont wat het ervan ziet.",
  "mergeSet.look": "Kijken",
  "mergeSet.looking": "Er wordt gekeken",
  "mergeSet.dependency": "Het Board legde vast dat {key} op {on} wacht.",
  "mergeSet.dependency.none":
    "Het Board legde geen directe afhankelijkheid tussen ze vast. Alleen Tasks die uit één tasks.md geïmporteerd zijn kunnen er een hebben.",
  "mergeSet.shared": "{keys} wijzigden elk {path}.",
  "mergeSet.shared.none": "Er is geen overlap gezien: geen bestand is door meer dan een ervan gewijzigd.",
  "mergeSet.trial":
    "Om {at} geprobeerd op {target}, hun commits na elkaar gemerged zonder conflict. Er is niets verplaatst.",
  "mergeSet.trial.conflict": "Om {at} geprobeerd; {key} was niet te mergen na {after}: conflict in {files}.",
  "mergeSet.uncommitted": "Niet in die proef: wijzigingen die in geen commit zitten, op {keys}.",
  "mergeSet.then":
    "Een set wacht tot elke Task goedgekeurd is. De controles van het project lopen dan één keer, op alles samen in een verse checkout, en alles wordt gemerged of niets.",
  "mergeSet.make": "Een set maken",
  "mergeSet.break": "Uit elkaar halen",
  "mergeSet.approved": "{key}: goedgekeurd",
  "mergeSet.unapproved": "{key}: nog niet goedgekeurd",
  "mergeSet.left": "{key}: niet meer in Review",
  "mergeSet.deleted": "{key}: van het Board verwijderd",
  "mergeQueue.approved":
    "Goedgekeurd, en in de mergewachtrij. Er is nog niets gemerged. De eerste in de wachtrij start nu; Volgende mergen start elke daarna. Een Task in een set wacht op de rest van zijn set.",
  "mergeQueue.approve.waits": "Al goedgekeurd: hij staat in de mergewachtrij hieronder",
  "verdict.approve.reading": "De wijziging van deze Task wordt gelezen",
  "verdict.approve.unread":
    "De wijziging van deze Task kon hier niet gelezen worden, dus er is nog niets goed te keuren. {why}",
  "verdict.approve.elsewhere":
    "De checkout van deze Task veranderde terwijl Review hem las. Vernieuw Review.",
  "verdict.change.title": "Gecommit op de branch van deze Task",
  "verdict.change.below":
    "Hieronder eerst wat de branch van de Task gecommit heeft sinds hij het mergedoel verliet, en daar gaat Goedkeuren over, daarna de wijzigingen in zijn checkout die niet gecommit zijn, die geen merge meeneemt.",
  "verdict.change.none":
    "Deze Task heeft geen checkout, dus er is geen eigen wijziging om te tonen. Een diff hieronder is van een andere wijzigingenset.",
  "verdict.on_host":
    "Het werk staat nog op {host}. Druk op Branch ophalen op de kaart van de Task, lees het hier, en keur het dan goed.",
  "verdict.gate.observed":
    "De gate is waargenomen, niet goedgekeurd. Tervin zag iets wat de agent van deze Task deed en kon het niet tegenhouden.",
  "diagnostics.daemon": "Daemon",
  "diagnostics.daemon.connected":
    "De daemon op {socket} houdt de panelen van dit venster vast, dus ze overleven een herstart van het venster.",
  "diagnostics.daemon.window": "Dit venster houdt zijn eigen panelen vast: {reason}",
  "diagnostics.daemon.lost":
    "Dit venster kan de daemon niet bereiken: {reason}. Het weet niet of de processen in die panelen nog lopen.",
  "diagnostics.daemon.asking": "De daemon op {socket} wordt naar zijn panelen gevraagd.",
  "diagnostics.daemon.unreachable": "De daemon op {socket} antwoordde dit venster niet: {reason}",
  "diagnostics.daemon.notAttached":
    "{n, plural, one {# paneel leeft} other {# panelen leven}} in de daemon en {n, plural, one {is} other {zijn}} niet door dit venster aangekoppeld.",
  "diagnostics.renderer": "Renderer",
  "diagnostics.renderer.none": "Er tekent nog geen paneel.",
  "diagnostics.renderer.fellBack": "Overgestapt op {to} nadat een sessie niet meer reageerde.",
  "diagnostics.renderer.idle": "In rust, niets te meten.",
  "diagnostics.renderer.frames":
    "{n, plural, one {# beeld} other {# beelden}} in de laatste seconde, {late} te laat.",
  "diagnostics.renderer.panes": "{n, plural, one {# paneel} other {# panelen}} in dit venster.",
  "diagnostics.daemon.pending":
    "De omgeving heeft nog niet geantwoord, dus er wordt niets gezegd over wie de panelen vasthoudt.",
  "diagnostics.index": "Bestandsindex",
  "diagnostics.index.held":
    "{files, plural, one {# bestand} other {# bestanden}} en {directories, plural, one {# map} other {# mappen}} onder {root}, nagelopen in {ms} ms.",
  "diagnostics.index.truncated":
    "Het nalopen stopte bij de grens, dus bestanden daarna staan niet in de index.",
  "diagnostics.index.reading": "De bestandsindex wordt gelezen…",
  "diagnostics.index.unread": "De bestandsindex kon niet gelezen worden: {detail}",
  "diagnostics.index.rebuilding": "Het project wordt opnieuw nagelopen…",
  "diagnostics.tools.reading": "De loginshell wordt gevraagd…",
  "diagnostics.tools.unread": "De versies konden niet gelezen worden: {detail}",
  "diagnostics.tasks": "Werk op de achtergrond",
  "diagnostics.tasks.running": "{n} bezig",
  "diagnostics.tasks.none": "In deze sessie liep er niets op de achtergrond.",
  "diagnostics.search": "Zoeken in het project",
  "diagnostics.search.line":
    "Zoek in de woorden van de bestanden van dit project. Aan leest Tervin de tekstbestanden van het project in een index op deze machine; uit leest het er geen en vergeet het wat het las. De tekst ervan verlaat deze machine alleen naar een embedder die je hieronder voor dit project kiest, en naar een buiten deze machine pas nadat je de mappen gezien hebt die ernaartoe zouden gaan.",
  "diagnostics.search.switch": "{project} doorzoeken",
  "diagnostics.search.on": "Aan",
  "diagnostics.search.off": "Uit",
  "diagnostics.search.reading": "Er wordt gelezen of zoeken aan staat…",
  "diagnostics.search.unread": "De zoekindex kon niet gelezen worden: {detail}",
  "diagnostics.search.never": "Nog niet geïndexeerd.",
  "diagnostics.search.indexed":
    "{files, plural, one {# bestand} other {# bestanden}}, {chunks, plural, one {# passage} other {# passages}}, {skipped} overgeslagen als binair of te groot. Gelezen {when}.",
  "diagnostics.search.truncated":
    "Het nalopen stopte bij de grens voor grootte of diepte, dus een deel van het project staat niet in de index.",
  "diagnostics.search.running": "De bestanden van het project worden gelezen…",
  "diagnostics.search.reindex": "Opnieuw indexeren",
  "diagnostics.search.query": "Woorden om in dit project te vinden",
  "diagnostics.search.find": "Zoeken",
  "diagnostics.search.none": "Niets in de index past erbij.",
  "diagnostics.search.lines": "{path}:{start}–{end}",
  "diagnostics.search.transcripts": "De agent-Threads van {project} in deze zoekindex opnemen",
  "diagnostics.search.transcripts.hint":
    "Prompts, antwoorden en de opdrachten die ze uitvoerden, alleen in dit venster: tervin mcp biedt nooit een transcript aan, en er gaat er geen naar een embedder.",
  "diagnostics.search.embedder.answered": "{model} op {host}, antwoordde {when}",
  "diagnostics.search.embedder.chosen": "{model} op {host}",
  "diagnostics.search.embedder.local": "Op deze machine: de tekst van het project blijft op deze machine.",
  "diagnostics.search.embedder.remote": "Op afstand: krijgt de tekst van {folders}, waar je ja op zei.",
  "diagnostics.search.embedder.address": "Adres van de embedder",
  "diagnostics.search.embedder.model": "Embeddingmodel",
  "diagnostics.search.embedder.key": "Variabele met de sleutel (optioneel)",
  "diagnostics.search.embedder.useLocal": "Op deze machine gebruiken",
  "diagnostics.search.embedder.useRemote": "Als embedder op afstand gebruiken…",
  "diagnostics.search.embedder.stop": "Niet meer gebruiken",
  "diagnostics.search.consent.title": "De tekst van dit project naar {host} sturen?",
  "diagnostics.search.consent.body":
    "Tervin stuurt {host} de tekst van elk bestand dat in dit project geïndexeerd is, in de mappen hieronder, en de woorden van elke zoekopdracht. Een map die er later bij komt wordt niet verstuurd tot je hier ja zegt.",
  "diagnostics.search.consent.root": "Bestanden in de hoofdmap van het project",
  "diagnostics.search.consent.none":
    "Er is nog niets geïndexeerd, dus er zijn geen mappen om te tonen. Indexeer eerst opnieuw.",
  "diagnostics.search.consent.cancel": "Annuleren",
  "diagnostics.search.consent.send": "Deze mappen versturen",
  "diagnostics.search.mode.fused": "Op woorden en betekenis, samengevoegd.",
  "diagnostics.search.mode.fts": "Op woorden.",
  "diagnostics.search.mode.ftsWhy": "Op woorden: {reason}",
  "diagnostics.requests": "Verzoeken",
  "diagnostics.requests.line":
    "Wat Tervin zelf van deze Mac verstuurde sinds het geopend is. Alleen in het geheugen bewaard, en weg als Tervin stopt. Groottes zijn van de inhoud alleen, zonder headers of versleuteling, en wat verstuurd is wordt geteld zodra er een antwoord begint. Een verzoek dat een server op dezelfde host doorstuurt is één rij.",
  "diagnostics.requests.unseen":
    "Niet in deze lijst: wat agents, shells en de programma's die Tervin vraagt zelf versturen, het opzoeken van namen, links die je in je browser opent, en een tervin-opdracht die in een terminal getypt is. Wat op deze Mac blijft is weggelaten.",
  "diagnostics.requests.filter": "Verzoeken tonen voor",
  "diagnostics.requests.all": "Alles",
  "diagnostics.requests.refresh": "Vernieuwen",
  "diagnostics.requests.copy": "Kopiëren",
  "diagnostics.requests.copied": "{n, plural, one {# verzoek gekopieerd.} other {# verzoeken gekopieerd.}}",
  "diagnostics.requests.reading": "De verzoeken worden gelezen…",
  "diagnostics.requests.unread": "De verzoeken konden niet gelezen worden: {detail}",
  "diagnostics.requests.none": "Tervin heeft niets van deze Mac verstuurd sinds het geopend is.",
  "diagnostics.requests.table": "Verzoeken, nieuwste eerst",
  "diagnostics.requests.when": "Wanneer",
  "diagnostics.requests.what": "Waarvoor",
  "diagnostics.requests.where": "Waarheen",
  "diagnostics.requests.ended": "Hoe het eindigde",
  "diagnostics.requests.sent": "Bytes verstuurd",
  "diagnostics.requests.received": "Bytes gelezen",
  "diagnostics.requests.asked": "vroeg {name} om {to} te bereiken",
  "diagnostics.requests.askedUnknown":
    "vroeg {name}; Tervin weet niet welke host het bereikte, als het er een bereikte",
  "diagnostics.requests.page": "{to}, voor de pagina",
  "diagnostics.requests.proxied": "{to}, of de proxy die in de omgeving van Tervin is ingesteld",
  "diagnostics.requests.unread.address": "een adres dat Tervin niet kon lezen",
  "diagnostics.requests.notCounted": "niet geteld",
  "diagnostics.requests.ended.open": "wacht op een antwoord",
  "diagnostics.requests.ended.answered": "beantwoord",
  "diagnostics.requests.ended.noConnection": "geen verbinding",
  "diagnostics.requests.ended.timedOut": "geen antwoord op tijd",
  "diagnostics.requests.ended.failed": "geëindigd zonder antwoord",
  "diagnostics.requests.ended.cutOff": "het antwoord stopte halverwege",
  "diagnostics.requests.ended.stopped": "gestopt",
  "diagnostics.requests.ended.asked": "niet gezien door Tervin",
  "diagnostics.requests.more": "De nieuwste {shown} van {n}. Kies één soort om alle verzoeken ervan te zien.",
  "diagnostics.requests.gone":
    "{label}: {n, plural, one {# ouder verzoek staat} other {# oudere verzoeken staan}} niet meer in de lijst. Tervin houdt van elke soort de nieuwste {kept}.",
  "diagnostics.knowledge": "Projectnotities",
  "diagnostics.knowledge.line":
    "Wat agents over dit project moeten weten. Goedgekeurde notities worden in {path} geschreven, en een Task die je start begint met dat bestand. Geen agent krijgt een notitie te zien die je niet goedkeurde, tenzij een agent die de eigen bestanden van Tervin kan schrijven haar daar goedkeurt: een die als jou buiten een container loopt, of in een container die je een mount van de gegevensmap van Tervin gaf.",
  "diagnostics.knowledge.reading": "De notities over dit project worden gelezen…",
  "diagnostics.knowledge.unread": "De notities konden niet gelezen worden: {detail}",
  "diagnostics.knowledge.written": "{path} geschreven.",
  "diagnostics.knowledge.proposed": "Voorgesteld",
  "diagnostics.knowledge.approved": "Goedgekeurd",
  "diagnostics.knowledge.refused": "{n, plural, one {# geweigerd} other {# geweigerd}}",
  "diagnostics.knowledge.reason": "Geweigerd: {reason}",
  "diagnostics.knowledge.byYou": "Door jou geschreven",
  "diagnostics.knowledge.byProgram":
    "Voorgesteld door een programma dat zich {name} noemt, een naam die Tervin niet kan nagaan",
  "diagnostics.knowledge.approve": "Goedkeuren",
  "diagnostics.knowledge.refuse": "Weigeren",
  "diagnostics.knowledge.takeBack": "Terugnemen",
  "diagnostics.knowledge.why": "Waarom",
  "diagnostics.knowledge.keep": "Annuleren",
  "diagnostics.knowledge.draft": "Een notitie voor de agents op dit project",
  "diagnostics.knowledge.add": "Notitie toevoegen",
  "diagnostics.knowledge.promote": "Tot skill maken",
  "diagnostics.knowledge.skillName": "Naam van de skillmap, a-z, 0-9 en streepjes",
  "graph.preview.open": "De graph openen",
  "graph.views.label": "Wat Graph toont",
  "graph.views.agents": "Agents",
  "graph.views.code": "Code",
  "graph.code.sources": "Waaruit een kaart gelezen kan worden",
  "graph.code.cargo.read": "De Cargo-workspace lezen",
  "graph.code.cargo.show": "De Cargo-workspace tonen",
  "graph.code.cargo.name": "Cargo-workspace",
  "graph.code.cargo.does":
    "Voert cargo metadata --no-deps --offline uit met de cargo die je omgeving kiest, vanuit je thuismap. Niets in deze repository kiest het programma.",
  "graph.code.node.read": "De package.json-workspace lezen",
  "graph.code.node.show": "De package.json-workspace tonen",
  "graph.code.node.name": "package.json-workspace",
  "graph.code.node.does":
    "Leest package.json, pnpm-workspace.yaml en tsconfig.json als gegevens. Voert niets uit.",
  "graph.code.graph_file.read": "graphify-out/graph.json lezen",
  "graph.code.graph_file.show": "graphify-out/graph.json tonen",
  "graph.code.graph_file.name": "graphify-out/graph.json",
  "graph.code.graph_file.does":
    "Leest een graaf die graphify schreef, als gegevens. graphify wordt niet uitgevoerd.",
  "graph.code.proofmesh.read": "De snapshot van Proofmesh lezen",
  "graph.code.proofmesh.show": "De snapshot van Proofmesh tonen",
  "graph.code.proofmesh.name": "Snapshot van Proofmesh",
  "graph.code.proofmesh.does":
    "Voert proofmesh export uit met de proofmesh op deze Mac naar een tijdelijke map, leest de imports die het tussen bestanden vond, en verwijdert de map. Het project moet geïndexeerd zijn met proofmesh index.",
  "graph.code.reading": "Wordt gelezen. Er wordt niets getekend tot er antwoord is.",
  "graph.code.drawn": "Hieronder getekend.",
  "graph.code.listing": "De hoofdmap van dit project wordt bekeken.",
  "graph.code.unlisted": "De hoofdmap van dit project kon niet gelezen worden: {detail}",
  "graph.code.readBy": "{name}, gelezen {time} door {program}",
  "graph.code.readFrom": "{name}, gelezen {time} uit {file}",
  "graph.code.notDrawn": "{n} {what}, niet getekend",
  "graph.code.outside": "Buiten dit project genoemd en niet geopend: {paths}",
  "graph.code.external": "{n, plural, one {# afhankelijkheid} other {# afhankelijkheden}} niet getekend",
  "graph.code.trail": "Waar je op de kaart bent",
  "graph.code.up": "Omhoog naar {name}",
  "graph.code.ignored": "genegeerd door git",
  "graph.code.listingLevel": "{name} wordt gelezen.",
  "graph.code.unlistedLevel": "{name} kon niet gelezen worden: {detail}",
  "graph.code.emptyLevel": "Niets in deze map.",
  "graph.code.imports": "{n, plural, one {# importverband} other {# importverbanden}}",
  "graph.code.others": "Hiertussen, niet getekend: {list}.",
  "graph.code.graphify": "graphify {version}",
  "graph.code.graphifyUnversioned": "graphify, versie niet vastgelegd",
  "graph.code.builtAt": "gebouwd op {commit}",
  "graph.code.builtAtHead": "gebouwd op HEAD",
  "graph.code.builtUnrecorded": "gebouwd op een commit die het niet vastlegde",
  "graph.code.written": "geschreven {when}",
  "graph.code.head": "HEAD is {sha}",
  "graph.code.headUnobserved": "HEAD niet waargenomen in dit venster",
  "graph.code.noModuleEdges":
    "Cargo en package.json weten geen van beide welke module welke gebruikt. Verbanden tussen modules komen uit een graafbestand dat een andere tool schreef.",
  "graph.code.overlay.label": "Threads op deze kaart",
  "graph.code.overlay.node":
    "{name}, {n, plural, one {# Thread} other {# Threads}}. Elk bestand staat op het pad dat de agent gebruikte.",
  "graph.code.overlay.thread": "{title} ({runtime}): {did}",
  "graph.code.overlay.count": "{verb} {n, plural, one {# bestand} other {# bestanden}}",
  "graph.code.overlay.file": "{verb} {path} om {time}",
  "graph.code.verb.read": "las",
  "graph.code.verb.asked": "vroeg te lezen",
  "graph.code.verb.proposed": "stelde een wijziging voor aan",
  "graph.code.verb.changed": "wijzigde",
  "graph.code.overlay.outside":
    "{n, plural, one {# bestand} other {# bestanden}} buiten deze kaart, geplaatst op het pad dat de agent gebruikte.",
  "graph.code.overlay.offLevel":
    "{n, plural, one {# bestand} other {# bestanden}} in dit project op geen knoop op dit niveau.",
  "graph.code.overlay.unplaced":
    "Van {title} is geen plaats vastgelegd, dus een bestand in een eigen checkout staat niet op deze kaart.",
  "graph.code.overlay.notIncluded": "{title} doet niet mee: dit venster heeft de gebeurtenissen ervan niet.",
  "graph.code.overlay.cut":
    "{title}: alleen de nieuwste leesacties zijn geladen, dus wat het eerst gelezen is staat niet op deze kaart.",
  "graph.view.label": "Weergave van Graph",
  "graph.view.trace": "Trace",
  "graph.view.trace.tip": "Eén kolom per Thread, in de volgorde waarin er iets in gebeurde",
  "graph.view.threads": "Threads",
  "graph.view.threads.tip": "Eén cirkel per Thread, omkaderd per Task waaruit hij gestart is",
  "graph.view.roles": "Roles",
  "graph.view.roles.tip": "Eén cirkel per bewaarde Role, met de Threads die zo gestart zijn",
  "graph.reset": "Weergave herstellen",
  "graph.reset.from": "Weergave herstellen, vanaf {zoom}%",
  "graph.inspector.label": "Inspecteur",
  "graph.inspector.open": "Openen",
  "graph.inspector.trail": "Hele spoor",
  "graph.follow": "{name} wordt gevolgd in elk paneel",
  "graph.follow.back": "Graph",
  "graph.replay.toast":
    "Wordt afgespeeld uit de vastgelegde trace. Er wordt geen model aangeroepen en geen bestand geschreven.",
  "graph.inspector.runtime": "Runtime",
  "graph.inspector.state": "Staat",
  "graph.inspector.role": "Role",
  "graph.inspector.role.none": "Geen Role vastgelegd",
  "graph.inspector.task": "Task",
  "graph.inspector.task.none": "Geen verzegelde Run noemt een Task",
  "graph.inspector.unreported": "niet gemeld door deze runtime",
  "graph.inspector.finish": "Reden van einde",
  "graph.inspector.finish.running": "loopt nog",
  "graph.inspector.ledger": "Ledger",
  "graph.inspector.ledger.pending": "nog open",
  "graph.inspector.command": "Opdracht",
  "graph.inspector.result": "Resultaat",
  "graph.inspector.exit": "Exitcode",
  "graph.inspector.subagent": "Subagent",
  "graph.inspector.tokens": "Tokens",
  "graph.inspector.tokens.in": "{n} in",
  "graph.inspector.tokens.out": "{n} uit",
  "graph.inspector.tokens.totals": "{totals}, laatste beurt {ago} geleden",
  "graph.inspector.elapsed": "Verstreken",
  "graph.inspector.cost": "Kosten",
  "graph.inspector.cost.usd": "${usd}",
  "graph.caption.progress": "bezig",
  "graph.track.cut":
    "{title}: alleen de nieuwste toolaanroepen zijn geladen; de oudste staan niet in deze graaf",
  "graph.meter": "{tokens} tok laatste beurt, {ago} geleden",
  "graph.meter.undated": "{tokens} tok laatste beurt",
  "graph.inspector.handoffs": "Overdrachten",
  "graph.inspector.handoffs.none": "geen vastgelegd",
  "graph.inspector.handoffs.packet": "begon met een pakket dat Tervin maakte",
  "graph.gate.refused": "geweigerd",
  "graph.gate.allowed": "toegestaan",
  "graph.gate.observed": "waargenomen",
  "graph.gate.open": "beslissing open",
  "graph.gate.unanswered": "geen oordeel vastgelegd",
  "graph.inspector.action": "Actie",
  "graph.inspector.verdict": "Oordeel",
  "graph.inspector.authority": "Beslist door",
  "graph.inspector.answered": "Beantwoord in",
  "graph.inspector.deadline": "Termijn",
  "graph.inspector.flag": "Vlag",
  "graph.inspector.agents": "Agents",
  "graph.inspector.mode": "Standaardmodus",
  "graph.inspector.filter": "Agents filteren op Role",
  "graph.flag.stalled": "{name} gaf {for} geen uitvoer. Er is niets mislukt.",
  "graph.flag.stalled.tool":
    "{name} gaf {for} geen uitvoer. Er is niets mislukt; hij wacht op een tool die op niets wacht.",
  "graph.flag.bottleneck":
    "{tag} staat al {for} open, {n} keer zo lang als de langste aanroep die klaar kwam.",
  "graph.flag.bottleneck.only":
    "{tag} staat al {for} open, en geen aanroep in deze Thread kwam klaar om het mee te vergelijken.",
  "graph.flag.waiting":
    "{role} heeft een open beslissing. Werk achter deze Role gaat niet verder tot je antwoordt.",
  "graph.role.agents": "{n, plural, one {# agent} other {# agents}}",
  "graph.role.waiting": "{n} wachtend",
  "graph.role.handoffs": "{n, plural, one {# overdracht} other {# overdrachten}}",
  "graph.meter.roles": "{tokens} tok laatste beurt, {k} van {m} melden dit",
  "graph.alerts.label": "Vlaggen",
  "graph.alerts.trace": "{n, plural, one {# knoop vraagt aandacht} other {# knopen vragen aandacht}}",
  "graph.alerts.threads": "{n, plural, one {# Thread vraagt aandacht} other {# Threads vragen aandacht}}",
  "graph.alerts.roles": "{n, plural, one {# Role vraagt aandacht} other {# Roles vragen aandacht}}",
  "graph.filter.trace": "Alleen gemarkeerd",
  "graph.filter.trace.on": "{n} gemarkeerd getoond",
  "graph.filter.trace.tip": "Dim elke knoop die Tervin niet gemarkeerd heeft",
  "graph.filter.waiting": "Alleen wachtend",
  "graph.filter.waiting.on": "Wachtende getoond",
  "graph.filter.threads.tip": "Dim elke Thread die niet op je wacht",
  "graph.filter.roles.tip": "Dim elke Role waarvan niets op je wacht",
  "graph.legend.label": "Roles",
  "graph.note.trace": "Een kolom per Thread, in de volgorde waarin er iets in gebeurde.",
  "graph.note.threads": "Een kader is een Spec, en een lijn is een overdracht die Tervin vastlegde.",
  "graph.note.roles": "Een lijn telt de overdrachten die tussen de Threads van twee Roles zijn vastgelegd.",
  "graph.inspector.request": "Verzoek, {verdict}",
  "graph.readout.live": "live, {span} tot nu toe",
  "graph.readout.at": "{at} van {span}",
  "graph.track.gap": "Vastgelegd vanaf {time}; eerdere gebeurtenissen heeft dit venster niet bewaard",
  "agents.role.on": "Threads getoond die gestart zijn als {name}",
  "agents.role.clear": "Elke Thread tonen",
  "usage.note": "Schattingen gebruiken de tarieven voor korte context. Langere verzoeken kunnen meer kosten.",
  "usage.agents": "Agents in dit venster",
  "usage.agents.about":
    "Elke Thread toont de laatste cijfers voor tokens en kosten die hij heeft, met de tijd van elke opgave. Een volledig lopend totaal voor één model uit de lijst is te schatten als de runtime geen geld meldt. Een Thread van een eerdere start telt mee zodra zijn tijdlijn geopend is.",
  "usage.column.agent": "Agent",
  "usage.column.reports": "Opgaven",
  "usage.column.tokens": "Tokens",
  "usage.column.cost": "Kosten",
  "usage.cell.noCost": "geen kosten gemeld",
  "usage.cell.estimated": "{usd} geschat met prijzen van {date}",
  "usage.reports": "{n, plural, one {# opgave} other {# opgaven}}",
  "usage.reports.newest": "de nieuwste {at}",
  "usage.at": "om {time}",
  "usage.at.untimed": "op een tijd die niet te lezen was",
  "usage.cost.none": "Geen agent in dit venster heeft kosten gemeld.",
  "usage.cost.some":
    "{usd} gemeld door {priced} van {agents, plural, one {# agent} other {# agents}} in dit venster.",
  "usage.cost.all":
    "{usd} gemeld door {agents, plural, one {de ene agent} other {alle # agents}} in dit venster.",
  "usage.work": "Per Task, branch en pull request",
  "usage.work.about":
    "Wat agents in dit project meldden, uit de agentgeschiedenis die op deze Mac bewaard is. Een gesprek telt één keer, hoe vaak het ook hervat is: een lopend totaal met zijn grootste opgave, en alleen opgaven van één beurt worden opgeteld. Een pull request is de laatste die GitHub voor de branch van een Task meldde, en is weggelaten waar de Task op meer dan één liep.",
  "usage.work.reading": "Er wordt gelezen wat agents meldden…",
  "usage.work.unread": "Wat agents meldden kon niet gelezen worden: {problem}",
  "usage.work.none":
    "Geen gesprek in de geschiedenis die op deze Mac bewaard is kon voor dit project geteld worden.",
  "usage.work.tasks": "Task",
  "usage.work.branches": "Branch",
  "usage.work.pullRequests": "Pull request",
  "usage.work.conversations": "Gesprekken",
  "usage.work.notLinked": "Niet gekoppeld",
  "usage.work.more": "{titles} en nog {n}",
  "usage.work.all": "gemeld door {n, plural, one {de agent} other {alle # gesprekken}}",
  "usage.work.some": "onvolledig: {reported} van {n} gesprekken gemeld",
  "usage.work.partial":
    "onvolledig: {partial, plural, one {# gesprek kan} other {# gesprekken kunnen}} meer gebruikt hebben dan gemeld",
  "usage.work.somePartial":
    "onvolledig: {reported} van {n} gesprekken gemeld, en {partial} daarvan kunnen meer gebruikt hebben",
  "usage.work.unplaced":
    "{n, plural, one {# Thread is} other {# Threads zijn}} hier niet geteld, omdat het project ervan niet is vastgelegd.",
  "usage.work.shared":
    "{n, plural, one {# gesprek liep} other {# gesprekken liepen}} ook buiten dit project, of waar het project niet is vastgelegd, en {n, plural, one {is} other {zijn}} hier niet geteld: wat er gemeld is valt niet te verdelen.",
  "usage.work.forked":
    "{n, plural, one {# gesprek} other {# gesprekken}} die hier geteld {n, plural, one {is, is} other {zijn, zijn}} vertakt, naar een nieuwe sessie gegaan, of doorgegaan vanuit een Thread die niet meer in de geschiedenis staat. Of het latere lopende totaal het eerdere bevat is niet bekend, dus de twee zijn niet opgeteld: alleen het grootste telt, en het cijfer is als onvolledig gemarkeerd.",
  "usage.work.unreadable":
    "{n, plural, one {# bewaarde Thread kon} other {# bewaarde Threads konden}} niet gelezen worden.",
  "usage.work.unreadableLinks":
    "{n, plural, one {# vastlegging van een Task of pull request kon} other {# vastleggingen van Tasks of pull requests konden}} niet gelezen worden, dus er is hier niets aan gekoppeld.",
  "usage.gates": "Resultaten van gates",
  "usage.gates.all":
    "{n, plural, one {De ene run} other {Alle # runs}} in de Ledger van deze machine, naar wat er tussen elk en het uitvoeren stond.",
  "usage.gates.newest":
    "De nieuwste {n} runs in de Ledger van deze machine, naar wat er tussen elk en het uitvoeren stond. Oudere runs staan in Geschiedenis.",
  "usage.gates.count": "{count} van {n}",
  "usage.gates.unknown":
    "Een gate die deze build niet kent telt als onleesbaar, nooit als een van de gates hierboven.",
  "usage.board": "Op het board van dit project",
  "usage.board.about":
    "De laatste 30 dagen in lokale tijd, vandaag tot nu toe meegerekend. Een rij die geen project noemt wordt apart geteld, wanneer ze ook geschreven is, omdat ze in geen project te plaatsen is.",
  "usage.board.reading": "Het Board wordt gelezen…",
  "usage.board.unread": "Het Board kon niet gelezen worden: {problem}",
  "usage.verdicts": "Uitkomsten van oordelen",
  "usage.verdicts.total":
    "{n, plural, one {# oordeel} other {# oordelen}} vastgelegd in deze periode. Dit zijn beslissingen die nog bewaard zijn: een Task die teruggestuurd en daarna goedgekeurd is telt bij elk één keer, en de oordelen van een verwijderde Task gaan mee weg.",
  "usage.verdicts.none": "Geen oordeel vastgelegd in deze periode.",
  "usage.verdicts.approve": "Goedkeuren",
  "usage.verdicts.sendBack": "Terugsturen",
  "usage.verdicts.reject": "Afwijzen",
  "usage.verdicts.unreadable":
    "{n, plural, one {# oordeel op dit Board kon niet gelezen worden en staat} other {# oordelen op dit Board konden niet gelezen worden en staan}} bij geen uitkomst.",
  "usage.verdicts.unscoped":
    "{n, plural, one {# oordeel over een Task die geen project noemt telt niet mee, wanneer het ook gegeven is: het is} other {# oordelen over Tasks die geen project noemen tellen niet mee, wanneer ze ook gegeven zijn: ze zijn}} in geen project te plaatsen.",
  "usage.waits": "Hoe lang gates wachtten",
  "usage.waits.about":
    "De reviewgates van het Board, elk in de periode waarin het gevraagd is. Een vraag om toestemming van een agent hoort er niet bij.",
  "usage.waits.median":
    "Mediane wachttijd {wait}, over {answered} beantwoorde van {requests, plural, one {# gateverzoek} other {# gateverzoeken}} in deze periode.",
  "usage.waits.noMedian":
    "{requests, plural, one {# gateverzoek} other {# gateverzoeken}} in deze periode, geen met een beantwoorde wachttijd, dus er is geen mediaan.",
  "usage.waits.none": "In deze periode is geen gate gevraagd.",
  "usage.waits.open": "{n, plural, one {# staat} other {# staan}} nog open.",
  "usage.waits.negative":
    "{n, plural, one {# is beantwoord voordat het gevraagd werd en telt} other {# zijn beantwoord voordat ze gevraagd werden en tellen}} in geen mediaan mee.",
  "usage.waits.unreadable":
    "{n, plural, one {# gate op dit Board kon} other {# gates op dit Board konden}} niet gelezen worden.",
  "usage.waits.unscoped":
    "{n, plural, one {# gate noemt geen project en telt niet mee, wanneer hij ook gevraagd is: hij is} other {# gates noemen geen project en tellen niet mee, wanneer ze ook gevraagd zijn: ze zijn}} in geen project te plaatsen.",
  "verdicts.title": "Oordelen",
  "verdicts.reading": "De oordelen van het Board worden gelezen…",
  "verdicts.none":
    "Voor het Board van dit project is geen oordeel bewaard. Een oordeel geef je in Review, over een Task die daar wacht.",
  "verdicts.noneListed": "Geen oordeel op het Board van dit project kon getoond worden.",
  "verdicts.total":
    "{n, plural, one {# oordeel} other {# oordelen}} op het Board van dit project, nieuwste eerst.",
  "verdicts.capped": "De nieuwste {shown} van {n} oordelen op het Board van dit project.",
  "verdicts.unreadable":
    "{n, plural, one {# oordeel kon niet gelezen worden en staat} other {# oordelen konden niet gelezen worden en staan}} niet in de lijst.",
  "verdicts.unscoped":
    "{n, plural, one {# oordeel gaat over een Task die geen project noemt en staat} other {# oordelen gaan over Tasks die geen project noemen en staan}} niet in de lijst.",
  "verdicts.search": "Oordelen doorzoeken",
  "verdicts.search.placeholder": "Zoek op Task, uitkomst, notitie of wie",
  "verdicts.matching": "{k} van {n} passen erbij",
  "verdicts.noMatch": "Geen oordeel past bij deze zoekopdracht.",
  "verdicts.noMatch.capped": "Geen van de nieuwste {shown} oordelen past bij deze zoekopdracht.",
  "verdicts.outcome.approve": "Goedgekeurd",
  "verdicts.outcome.sendBack": "Teruggestuurd",
  "verdicts.outcome.reject": "Afgewezen",
  "verdicts.who.person": "Jij",
  "verdicts.note.none": "geen notitie",
  "verdicts.column.task": "Task",
  "verdicts.column.outcome": "Oordeel",
  "verdicts.column.note": "Notitie",
  "verdicts.column.who": "Door",
  "verdicts.column.when": "Wanneer",
  "usage.cycles": "Hoe lang Tasks duurden",
  "usage.cycles.about":
    "Elke Task van zijn eerste stap naar In progress tot zijn eerste stap naar Done, in de periode waarin hij voor het eerst klaar was.",
  "usage.cycles.median":
    "Mediaan {time} van eerste start tot eerste einde, over {n, plural, one {# Task} other {# Tasks}} voor het eerst klaar in deze periode. Terugsturen zet de klok niet terug.",
  "usage.cycles.none": "Geen Task kwam in deze periode voor het eerst klaar.",
  "usage.cycles.noMedian":
    "{n, plural, one {# Task kwam} other {# Tasks kwamen}} in deze periode voor het eerst klaar, geen na een start, dus er is geen mediaan.",
  "usage.cycles.unstarted":
    "{n, plural, one {# kwam klaar zonder eerst gestart te zijn en heeft} other {# kwamen klaar zonder eerst gestart te zijn en hebben}} geen tijd.",
  "usage.cycles.unreadable":
    "{n, plural, one {# Task op dit Board heeft} other {# Tasks op dit Board hebben}} een stap die niet gelezen kon worden.",
  "usage.cycles.unscoped":
    "{n, plural, one {# Task noemt geen project en telt niet mee: hij is} other {# Tasks noemen geen project en tellen niet mee: ze zijn}} in geen project te plaatsen.",
  "usage.routines": "Wat routines deden",
  "usage.routines.about":
    "Naar de datum waarop een routine afging of gemist werd. Hoeveel van wat ze startte op je wachten of mislukt zijn wordt nu gelezen, en een verzoek blijft een herstart niet bewaard.",
  "usage.routines.none": "In deze periode is geen routine afgegaan.",
  "usage.routines.some":
    "{n, plural, one {# routine ging af of miste} other {# routines gingen af of misten}} een datum in deze periode.",
  "usage.routines.count":
    "{fired} afgegaan, {missed} gemist; {launched} gestart, waarvan {held} op je wachten en {failed} mislukt; {refused} geweigerd, {notStarted} niet gestart",
  "usage.routines.unfinished":
    "{n, plural, one {# keer afgaan heeft} other {# keer afgaan hebben}} geen vastgelegd einde en {n, plural, one {telt} other {tellen}} niet als afgegaan.",
  "usage.routines.unread":
    "{n, plural, one {# gestarte Thread kon} other {# gestarte Threads konden}} niet gelezen worden, dus of {n, plural, one {hij wacht of mislukt is} other {ze wachten of mislukt zijn}} is niet bekend.",
  "usage.notDrawn": "Nog niet getekend",
  "usage.notDrawn.days": "Kosten en tokens per dag",
  "usage.notDrawn.days.why":
    "Niet elke bewaarde gebruiksopgave zegt of de aantallen een lopend totaal zijn of die van één beurt, en een lopend totaal zegt niet waar het stond toen een dag begon, dus deze opgaven zijn niet betrouwbaar per dag op te tellen.",
  "usage.notDrawn.waits": "Hoe lang vragen om toestemming van agents wachtten",
  "usage.notDrawn.waits.why":
    "De wachttijd van goedkeuringen is niet vastgelegd: geen antwoord hangt aan het moment waarop het verzoek gesteld werd.",
  "usage.notDrawn.where":
    "Waarom elk niet berekend wordt, en wat dat zou veranderen, staat in specs/011-overview-insights/review-gate.md.",
  "app.profile.label": "Agentprofiel",
  "innerTabs.new": "Nieuwe tab in deze splitsing",
  "grill.busy": "Er loopt nog iets anders bij deze Spec.",
  "orbit.pill.waiting_on_you": "Wacht op jou",
  "orbit.retry": "Overzicht opnieuw lezen",
  "orbit.recording": "Het oordeel wordt vastgelegd",
  "waiting.label": "Wacht op jou",
  "clipboardRead.mayAsk": "Die host laten vragen",
  "menu.version": "Versie {version}",
  "menu.welcome": "Welkom bij Tervin",
  "welcome.title": "Welkom bij Tervin",
  "workspace.label": "Projectmap",
  "workspace.truncated":
    "Het zoeken stopte bij zijn grens, dus dit is een deel van wat er staat en niet alles.",
  "workspace.member.savedCommands": "Opgeslagen opdrachten",
  "workspace.tag.offInFile": "uit in het bestand",
  "workspace.tag.found": "gevonden · niet ingeschakeld",
  "ledger.seal.checkRunning": "de doorloop is bezig",
  "ledger.row.does":
    "Typt dit bij de prompt van het paneel in focus. Er wordt geen Return meegestuurd; de toetskoppelingen van je shell gelden.",
  "ledger.fill.noPane": "Geen paneel heeft de focus, dus er is geen plek voor de opdracht.",
  "ledger.fill.noShell":
    "Het paneel in focus heeft geen shell die dit venster kan bereiken, dus er is niets getypt.",
  "deck.group.waiting": "Wacht op jou",
  "deck.providerGated": "gate van de aanbieder",
  "agents.group.waiting": "Wacht op jou",
  "agents.pinned.none": "Nog geen Threads van agents.",
  "agents.terminal": "Terminal openen",
  "thread.interrupt.failed": "De beurt is niet onderbroken en loopt dus nog: {reason}",
  "thread.profile.label": "Agentprofiel",
  "thread.send.type": "In het paneel typen",
  "thread.export.copy": "Kopiëren als Markdown",
  "debug.jump": "Naar beneden springen",
  "palette.label": "Opdrachtenpalet",
  "windowMove.tab.new": "Tab naar nieuw venster verplaatsen",
  "windowMove.pane.new": "Paneel naar nieuw venster verplaatsen",
  "assistant.sheet.legend": "Kies een Thread die loopt",
  "search.label": "Overal zoeken",
  "search.mode.regex": "Reguliere expressie",
  "keys.label": "Toetsenoverzicht",
  "pane.copy.joined": "Kopiëren met regels samengevoegd",
  "review.files": "{n, plural, one {# bestand} other {# bestanden}}",
  "review.checkout.project": "Je projectmap",
  "connections.field.workingDirectory": "Werkmap",
  "hostRead.emptyFile": "Dit bestand is leeg.",
  "palette.title.terminalPalette": "Terminalpalet",
  "settings.sets.deleteNamed": "{name} verwijderen",
  "settings.readout.versions": "Versies van tools",
  "settings.label.pasteHistory": "Plakgeschiedenis",
  "settings.label.shellIntegration": "Shell-integratie",
  "settings.label.terminalPalette": "Terminalpalet",
  "settings.label.terminalProfiles": "Terminalprofielen",
  "triggers.title.offInFile": "Het gecommitte bestand zette deze trigger uit.",
  "settings.changes.name.inlineSuggestions": "Suggesties in de regel",
  "settings.changes.name.commandColours": "Kleuren in opdrachten",
  "settings.changes.name.optionAsMeta": "Option als Meta",
  "settings.secretAddress.profile": "Agentprofiel",
  "settings.mcp.removeNamed": "{name} verwijderen",
  "plan.save": "Naar het bestand bewaren",
  "tasks.notEnabled.stale":
    "De .tervin/ van dit project is veranderd sinds hij werd ingeschakeld, dus er kan niets uit gestart worden tot hij opnieuw gelezen is.",
  "tasks.notEnabled.unasked":
    "De .tervin/ van dit project is niet ingeschakeld, dus er kan niets uit gestart worden tot de opdrachtregels gelezen zijn.",
  "tasks.openDirectory": "Projectmap openen",
  "tasks.step.notClassified": "niet ingedeeld",
  "tasks.run.inFlight": "“{name}” is nog niet klaar.",
  "tasks.run.unobserved": "Dit paneel kan niet melden wat een stap deed.",
  "tasks.triggers.reading": "Je triggers worden gelezen…",
  "unknot.replayed": "Dit plan was al verwerkt. De Tasks ervan staan op het Board.",
  "card.menu.unbookmark": "Bladwijzer verwijderen",
  "card.filter.regex": "Reguliere expressie",
  "card.saved": "{bytes} bytes geschreven naar {path}.",
  "diagnostics.tools": "Versies van tools",
  "diagnostics.requests.ended.notStarted": "niet gestart",
  "graph.meter.none": "geen tokens gemeld",
  "usage.cell.noTokens": "geen tokens gemeld",
};

export const READ: LanguageFile["READ"] = {};
