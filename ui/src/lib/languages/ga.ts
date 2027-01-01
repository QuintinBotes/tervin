// Written by scripts/languages.mjs. The words may be edited by hand; ui/src/lib/languages/README.md says how.
import type { LanguageFile } from "../language";

export const LINES: LanguageFile["LINES"] = {
  "app.rail.label": "Stádas an spáis oibre",
  "app.resize.label": "Athraigh leithead na gcolún",
  "app.profile.label": "Próifíl an ghníomhaire",
  "app.profile.default": "Úsáideann Thread nua an phróifíl seo",
  "app.tabClose.label": "Deimhnigh sula ndúntar cluaisín",
  "app.tabClose.running":
    "{n, plural, one {Tosaíodh ordú amháin sa chluaisín seo agus níl sé críochnaithe:} two {Tosaíodh # ordú sa chluaisín seo agus níl siad críochnaithe:} few {Tosaíodh # ordú sa chluaisín seo agus níl siad críochnaithe:} many {Tosaíodh # n-ordú sa chluaisín seo agus níl siad críochnaithe:} other {Tosaíodh # ordú sa chluaisín seo agus níl siad críochnaithe:}}",
  "app.tabClose.conversation":
    "{n, plural, one {Taispeánann pána anseo comhrá.} two {Taispeánann # phána anseo comhrá.} few {Taispeánann # phána anseo comhrá.} many {Taispeánann # bpána anseo comhrá.} other {Taispeánann # pána anseo comhrá.}} Má dhúnann tú ceann acu, ní stopann sé gníomhaire ar bith agus ní bhaineann sé Thread ar bith.",
  "app.tabClose.endsInTmux":
    "Cuireann tmux deireadh lena bhfuil ag rith ann. Chun é a fhágáil ag rith, dícheangail an seisiún i Naisc ina ionad sin.",
  "tmux.new": "Seisiún nua",
  "tmux.new.name": "Ainm seisiúin tmux nua",
  "tmux.new.placeholder": "Ainm, nó fág folamh",
  "tmux.new.why":
    "Tosaigh seisiún tmux ar an Mac seo, i bhfillteán an phána atá in úsáid, agus oscail é mar chluaisíní. Leanann sé ag rith nuair a dhúnann Tervin.",
  "tmux.host": "Seisiúin tmux ar {host}",
  "tmux.host.button": "tmux",
  "tmux.host.button.why": "Liostaigh na seisiúin tmux ar an óstach seo, chun ceann a oscailt mar chluaisíní.",
  "tmux.host.why":
    "Ritheann sé tmux list-sessions ar {host} trí ssh, uair amháin in aghaidh gach brú. Ní thosaítear rud ar bith ansin. I seisiún a osclaíonn tú, coinníonn an tmux sin a gclóscríobhann tú ina loga teachtaireachtaí ar feadh tamaill, focal faire san áireamh.",
  "tmux.host.ask": "Fiafraigh de {host}",
  "tmux.host.asking": "Ag fiafraí…",
  "tmux.host.none": "Níl aon seisiún ag tmux ar {host}.",
  "tmux.host.windows": "fuinneoga: {n}",
  "tmux.host.attached": "ceangailte",
  "tmux.host.ours": "Á choinneáil ag Tervin: oscail é ó chárta an Task nó ó ró na blaoisce",
  "tmux.host.live": "{session} ar {host}, oscail mar chluaisíní",
  "tmux.host.lost": "Ceangail arís ó Naisc, leis an gcnaipe tmux in aice leis an óstach.",
  "tmux.notTyped":
    "Ní féidir le Tervin a dheimhniú gur shroich a gclóscríobh tú ag leid fholaithe i {session}: {reason}. Níor seoladh arís é, agus níor seoladh a gclóscríobh tú díreach ina dhiaidh. Brúigh Control-U chun an líne a ghlanadh, ansin clóscríobh arís é.",
  "tmux.ended":
    "Níor chuir Tervin deireadh le rud ar bith sa seisiún. Má tá tmux á rith fós, ceangail arís ó Naisc.",
  "place.tab": "cluaisín {tab}, pána {pane}",
  "place.tabAlone": "cluaisín {tab}",
  "place.float": "pána ar snámh {pane} os cionn chluaisín {tab}",
  "place.dock.left": "pána {pane} dugaithe ar chlé",
  "place.dock.right": "pána {pane} dugaithe ar dheis",
  "place.dock.bottom": "pána {pane} dugaithe ag an mbun",
  "place.inSpace": "{place}, sa spás “{space}”",
  "space.strip": "Spásanna",
  "space.named": "Spás {n}",
  "space.rename": "Ainm an spáis seo",
  "space.waiting": "{n} ag feitheamh",
  "space.help": "Déchliceáil chun athainmniú. Scaoil cluaisín anseo chun é a bhogadh go dtí an spás seo.",
  "innerTabs.label": "Cluaisíní sa scoilt seo",
  "innerTabs.columns": "Colúin",
  "innerTabs.new": "Cluaisín nua sa scoilt seo",
  "innerTabs.toWaiting": "Téigh go pána anseo atá ag feitheamh leat",
  "innerTabs.none": "Níl aon chluaisín in aice leis an bpána seo ina scoilt.",
  "innerTabs.noNeighbour": "Níl aon scoilt eile sa chluaisín seo le dul inti.",
  "space.none": "Tá spás amháin ann. Déanann Spás nua ceann eile.",
  "space.taken": "Tá spás darb ainm “{name}” ann cheana.",
  "space.tmux":
    "Is é tmux a leagann amach an cluaisín seo, mar sin ní féidir le pána é a fhágáil. Bog an cluaisín iomlán go dtí an spás.",
  "aside.float": "Ar snámh",
  "aside.dock": "Dugaithe",
  "aside.bar":
    "Tarraing chun é a bhogadh. Ag an imeall clé, deas nó íochtair dugann sé; os cionn ainm cluaisín téann sé sa chluaisín.",
  "aside.toFloat": "Cuir ar snámh",
  "aside.toDock": "Dugaigh ar dheis",
  "aside.back": "Cuir ar ais sa chluaisín",
  "aside.resize": "Athraigh méid an phána seo",
  "aside.onlyPane":
    "Is é seo an t-aon phána ina chluaisín, mar sin ní bheadh rud ar bith fágtha faoi. Scoilt an cluaisín ar dtús, nó dugaigh an pána.",
  "aside.onlyTab":
    "Is é seo an t-aon chluaisín anseo, mar sin ní bheadh rud ar bith fágtha in aice leis an bpána dugaithe. Oscail cluaisín eile nó scoilt an ceann seo ar dtús.",
  "aside.noOther": "Níl aon phána ar snámh ná dugaithe anseo.",
  "app.notice.ctlSpaceRefused":
    "D'iarr {actor} {verb}, rud a d'athródh an spás a bhfuil tú ag féachaint air. Níor athraíodh rud ar bith.",
  "palette.space.go": "Téigh go spás: {name}",
  "palette.space.move": "Bog an cluaisín go spás: {name}",
  "palette.space.moveNew": "Bog an cluaisín go spás nua",
  "palette.space.rename": "Athainmnigh an spás seo",
  "palette.space.prompt":
    "Glacann an spás an t-ainm seo. Athainmníonn Return é; dúnann Escape gan athainmniú.",
  "palette.space.placeholder": "Ainm nua don spás seo",
  "layout.nothingToUndo": "Níl aon scoilt, bogadh, athrú méide ná dúnadh fágtha le cealú.",
  "layout.nothingToRedo": "Níl aon athrú leagain amach le hathdhéanamh.",
  "layout.changedSince":
    "Tá na pánaí athraithe ó shin, mar sin ní féidir dul go dtí an t-athrú leagain amach sin agus caitheadh amach é.",
  "layout.closeIsGone":
    "Ní féidir an dúnadh sin a chealú. Tá deireadh lena phróiseas, agus coinnítear a raibh ar phána dúnta ar feadh nóiméid amháin, don cheann deireanach a dúnadh.",
  "tmux.arranges":
    "Is é tmux a leagann amach an cluaisín seo, agus níl aon bhealach ag Tervin é sin a iarraidh air. Oibríonn scoilteadh, babhtáil, súmáil, athrú méide, dúnadh agus bogadh go cluaisín eile den seisiún anseo.",
  "tmux.held": "{size}, socraithe ag tmux",
  "tmux.held.why":
    "Coinníonn tmux an fhuinneog seo ag {size}, mar go dtaispeánann cliant eile í nó go ndeir a rogha window-size é sin. Tarraingíonn Tervin í ag an méid sin agus ní dhéanann sé níos lú í do dhuine ar bith eile. Líonann sí an cluaisín arís a luaithe a ligeann tmux di.",
  "tmux.held.divider":
    "Níor athraíodh méid ar bith. Coinníonn tmux an fhuinneog seo ag {size}, mar go dtaispeánann cliant eile í nó go ndeir a rogha window-size é sin.",
  "tmux.shared": "méid roinnte",
  "tmux.shared.why":
    "Taispeánann cliant eile an fhuinneog seo freisin, agus ní dhéanann tmux níos mó ansin í ná mar a tharraingítear anseo í. Dícheangail an seisiún anseo chun í a scaoileadh.",
  "tmux.unobserved":
    "Is é tmux a ritheann an pána seo, agus is féidir le haon rud eile atá ceangailte leis ordú a thosú ann.",
  "app.tabClose.ends":
    "Má dhúnann tú an cluaisín cuirtear deireadh lena bhlaoscanna. Ní chuireann sé deireadh le ceann a choinníonn tmux.",
  "app.tabRename.help":
    "Return chun athainmniú, Escape chun cealú. Le hainm folamh leantar teideal an phána féin arís.",
  "app.tabGroup.help":
    "Return chun an cluaisín a chur sa ghrúpa seo, Escape chun cealú. Tógann ainm folamh as a ghrúpa é.",
  "app.tabTitle.typed": "Clóscríobhadh an t-ainm seo, mar sin ní cead d'aon chlár sa chluaisín é a athrú.",
  "app.tabPicked": "Roghnaithe",
  "app.tabPinned": "Pionnáilte",
  "app.tabMuted": "balbhaithe",
  "app.tabMuted.some": "balbhaithe go páirteach",
  "app.tabMuted.tab":
    "Tá an cluaisín seo balbhaithe: gan meirge, fuaim ná preabadh macOS. Taispeántar fós a bhfuil ag feitheamh leat.",
  "app.tabMuted.project":
    "Tá a thionscadal balbhaithe: gan meirge, fuaim ná preabadh macOS. Taispeántar fós a bhfuil ag feitheamh leat.",
  "app.tabMuted.some.why":
    "Tá pána anseo i dtionscadal balbhaithe: gan meirge, fuaim ná preabadh macOS uaidh.",
  "app.folderColour": "Dath an fhillteáin: {colour} ({folder})",
  "app.notice.tabPulls": "Níor sábháladh an lasc, mar sin fanann sí mar a bhí: {reason}",
  "app.notice.folderColour": "Níor sábháladh dath an fhillteáin, mar sin níor athraigh rud ar bith: {reason}",
  "app.tabClose.confirm":
    "{n, plural, one {Dún an cluaisín} two {Dún # chluaisín} few {Dún # chluaisín} many {Dún # gcluaisín} other {Dún # cluaisín}}",
  "app.tabClose.unobserved":
    "Níor breathnaíodh an bhfuil rud ar bith fós ag rith {n, plural, one {sa chluaisín seo} two {sna cluaisíní seo} few {sna cluaisíní seo} many {sna cluaisíní seo} other {sna cluaisíní seo}}.",
  "sideTab.search": "Cuardaigh cluaisíní",
  "sideTab.shown": "{shown} as {n} cluaisín",
  "sideTab.hiddenWaiting":
    "{n, plural, one {Tá # chluaisín nach dtaispeántar do d'iarraidh} two {Tá # chluaisín nach dtaispeántar do d'iarraidh} few {Tá # chluaisín nach dtaispeántar do d'iarraidh} many {Tá # gcluaisín nach dtaispeántar do d'iarraidh} other {Tá # cluaisín nach dtaispeántar do d'iarraidh}}",
  "sideTab.old": "sean",
  "sideTab.old.why": "Léadh ag {time}, agus ní ó shin: {reason}",
  "sideTab.readAt": "Léadh ag {time}.",
  "sideTab.unread": "níor léadh git",
  "sideTab.detached": "dícheangailte",
  "sideTab.noBranch": "gan bhrainse",
  "sideTab.clean": "gan athruithe",
  "sideTab.files":
    "{n, plural, one {athraíodh # chomhad} two {athraíodh # chomhad} few {athraíodh # chomhad} many {athraíodh # gcomhad} other {athraíodh # comhad}}",
  "sideTab.lines": "línte curtha leis: {added}, bainte: {removed}",
  "sideTab.linesNotCounted": "Níor comhaireadh na línte.",
  "sideTab.moreAgents": "+{n} eile",
  "sideTab.pull.open": "oscailte",
  "sideTab.pull.draft": "dréacht",
  "sideTab.pull.closed": "dúnta",
  "sideTab.pull.merged": "cumaiscthe",
  "sideTab.pull.unread": "níor léadh an pull request",
  "sideTab.pull.old": "Níor léadh arís é: {reason}",
  "settings.label.sideTabs": "Cluaisíní taoibh",
  "settings.sideTab.folder": "Fillteán",
  "settings.sideTab.branch": "Brainse",
  "settings.sideTab.changes": "Línte athraithe",
  "settings.sideTab.agent": "Gníomhaire",
  "settings.sideTab.pull": "Pull request",
  "settings.sideTab.pull.hint":
    "Taispeántar iad seo nuair atá Cluaisíní ar chlé nó ar dheis. Fiafraíonn Pull request de github.com trí do gh féin, le hainmneacha an stóir agus an bhrainse. Tá sé múchta go dtí go gcuireann tú ar siúl é.",
  "settings.changes.name.sideTabFolder": "Fillteán sna cluaisíní taoibh",
  "settings.changes.name.sideTabBranch": "Brainse sna cluaisíní taoibh",
  "settings.changes.name.sideTabChanges": "Línte athraithe sna cluaisíní taoibh",
  "settings.changes.name.sideTabAgent": "Gníomhaire sna cluaisíní taoibh",
  "tabMenu.pin": "Pionnáil an cluaisín",
  "tabMenu.unpin": "Díphionnáil an cluaisín",
  "tabMenu.pinSeveral": "Pionnáil {n} cluaisín",
  "tabMenu.unpinSeveral": "Díphionnáil {n} cluaisín",
  "tabMenu.mute": "Balbhaigh an cluaisín",
  "tabMenu.unmute": "Díbhalbhaigh an cluaisín",
  "tabMenu.muteSeveral": "Balbhaigh {n} cluaisín",
  "tabMenu.unmuteSeveral": "Díbhalbhaigh {n} cluaisín",
  "tabMenu.groupSeveral": "Grúpáil {n} cluaisín…",
  "tabMenu.closeSeveral": "Dún {n} cluaisín",
  "tabMenu.closeOthers": "Dún na cluaisíní eile",
  "tabMenu.folder": "Dath do {folder}…",
  "tabMenu.folderColour": "{folder}: {colour}",
  "tabMenu.folderNone": "{folder}: gan dath",
  "settings.label.tabStripHidden": "Folaigh stiall na gcluaisíní",
  "settings.tabStripHidden.hint":
    "Deir an barra taoibh ansin cé mhéad cluaisín atá ann agus cé acu atá do d'iarraidh, agus liostaíonn a roghchlár iad agus tugann sé an stiall ar ais.",
  "settings.label.tabCloseSide": "Cnaipe dúnta",
  "settings.tabCloseSide.left": "Ar chlé ón ainm",
  "settings.tabCloseSide.right": "Ar dheis ón ainm",
  "hiddenTabs.count":
    "{n, plural, one {# chluaisín} two {# chluaisín} few {# chluaisín} many {# gcluaisín} other {# cluaisín}}",
  "hiddenTabs.waiting": "{n} ag feitheamh leat",
  "hiddenTabs.ended": "{n} críochnaithe nó tagtha chun deiridh",
  "hiddenTabs.broadcast": "Tá craoladh ar siúl",
  "hiddenTabs.tab.waiting": "ag feitheamh leat",
  "hiddenTabs.tab.running": "tá ordú ag rith",
  "hiddenTabs.tab.finished": "chríochnaigh ordú ({status})",
  "hiddenTabs.tab.ended": "tá pána imithe",
  "hiddenTabs.tab.broadcast": "sroicheann an craoladh {panes}",
  "hiddenTabs.new": "Teirminéal nua",
  "hiddenTabs.show": "Taispeáin stiall na gcluaisíní",
  "app.tabBroadcast": "craoladh",
  "app.tabBroadcast.why": "Téann a gclóscríobhann tú in aon phána den chraoladh chuig {panes} freisin",
  "broadcast.addPane": "Craol freisin chuig {pane} i {at}, “{tab}”",
  "broadcast.addTab": "Craol freisin chuig {at}, “{tab}”: {panes}",
  "broadcast.added.one":
    "Cuireadh {names} leis an gcraoladh: sroicheann a gclóscríobhann tú in aon bhall é freisin.",
  "broadcast.added.many":
    "Cuireadh {names} leis an gcraoladh: sroicheann a gclóscríobhann tú in aon bhall iad freisin.",
  "broadcast.leftOut.files":
    "{n, plural, one {Fágadh 1 phána amháin a thaispeánann comhad ar lár} two {Fágadh # phána a thaispeánann comhad ar lár} few {Fágadh # phána a thaispeánann comhad ar lár} many {Fágadh # bpána a thaispeánann comhad ar lár} other {Fágadh # pána a thaispeánann comhad ar lár}}: {names}.",
  "broadcast.leftOut.talks":
    "{n, plural, one {Fágadh 1 phána a thaispeánann comhrá ar lár} two {Fágadh # phána a thaispeánann comhrá ar lár} few {Fágadh # phána a thaispeánann comhrá ar lár} many {Fágadh # bpána a thaispeánann comhrá ar lár} other {Fágadh # pána a thaispeánann comhrá ar lár}}: {names}.",
  "broadcast.leftOut.pages":
    "{n, plural, one {Fágadh 1 phána a thaispeánann leathanach gréasáin ar lár} two {Fágadh # phána a thaispeánann leathanach gréasáin ar lár} few {Fágadh # phána a thaispeánann leathanach gréasáin ar lár} many {Fágadh # bpána a thaispeánann leathanach gréasáin ar lár} other {Fágadh # pána a thaispeánann leathanach gréasáin ar lár}}: {names}.",
  "broadcast.leftOut.unseen":
    "{n, plural, one {Fágadh 1 phána as radharc ar lár} two {Fágadh # phána as radharc ar lár} few {Fágadh # phána as radharc ar lár} many {Fágadh # bpána as radharc ar lár} other {Fágadh # pána as radharc ar lár}}: {names}.",
  "broadcast.otherTabs": "I gcás pána i gcluaisín eile, cuardaigh “Craol freisin chuig” sa phailéad.",
  "settings.label.tabCycle": "Ctrl+Tab",
  "settings.tabCycle.recent": "An ceann deireanach a úsáideadh",
  "settings.tabCycle.position": "Suíomh",
  "settings.tabCycle.recent.why":
    "Téann sé go dtí an cluaisín ina raibh tú roimh an gceann seo. Coinnigh Ctrl brúite chun dul níos faide siar; iompaíonn Shift an treo.",
  "settings.tabCycle.position.why":
    "Téann sé go dtí an chéad chluaisín eile sa stiall. Iompaíonn Shift an treo.",
  "app.tabBell": "Bhuail pána sa chluaisín seo an cloigín nó sheol sé fógra",
  "app.tabThreadWaiting": "Tá Thread sa chluaisín seo ag feitheamh leat",
  "app.tabBellAndThread":
    "Bhuail pána sa chluaisín seo an cloigín nó sheol sé fógra, agus tá Thread ann ag feitheamh leat",
  "pane.waiting": "ag feitheamh leat",
  "app.tabProgramBlocked": "Deir clár sa chluaisín seo go bhfuil sé ag feitheamh le hionchur",
  "app.tabPassword": "Tá ordú sa chluaisín seo ag iarraidh focal faire",
  "app.notice.passwordAsked": "Tá ordú i {at} ag iarraidh focal faire.",
  "pane.programWaiting": "deir clár anseo go bhfuil sé ag feitheamh le hionchur",
  "pane.head.externalStatus": "tuairiscithe ag {actor}: {text}",
  "farshell.offer": "Taispeáin a chuid orduithe mar chártaí",
  "farshell.title": "Taispeáin mar chártaí a ritheann an bhlaosc anseo istigh",
  "farshell.sends":
    "Clóscríobhann Tervin an líne seo, í ar fad mar a fheiceann tú í, agus Return amháin isteach sa bhlaosc istigh",
  "farshell.changes":
    "Athraíonn sé an bhlaosc sin go dtí go dtagann deireadh leis an mblaosc, agus ní chruthaíonn sé comhad ar bith ansin. Oibríonn sé i bash 5.1 nó níos déanaí agus i zsh. Ceanglaíonn an dara leath eochair ansin, nach mbrúnn Tervin ach nuair a osclaíonn tú comhlánuithe.",
  "farshell.history.bash": "Iarrtar ar bash an líne a fhágáil as a stair.",
  "farshell.history.zsh":
    "Coinníonn zsh an líne ina stair, a d'fhéadfadh sé a shábháil ina chomhad staire ansin, mura bhfuil HIST_IGNORE_SPACE socraithe.",
  "farshell.history.unknown":
    "Iarrtar ar bash an líne a fhágáil as a stair. Coinníonn zsh í, agus d'fhéadfadh sé í a shábháil ina chomhad staire ansin, mura bhfuil HIST_IGNORE_SPACE socraithe.",
  "farshell.word":
    "Taispeánann na cártaí ansin a dtuairiscíonn an bhlaosc sin. Ní féidir le Tervin é a sheiceáil, agus ní ritheann sé aon chéimeanna ansin.",
  "farshell.send": "Seol an líne seo",
  "farshell.again": "Bain triail eile as",
  "farshell.close": "Dún",
  "farshell.waiting": "Seolta. Ag feitheamh suas le {n} soicind go bhfreagróidh an bhlaosc.",
  "farshell.seeing": "cártaí ón mblaosc anseo istigh",
  "farshell.asking": "Ag fiafraí den bhlaosc istigh i `{command}`…",
  "farshell.completes":
    "Thairg an bhlaosc istigh i `{command}` iad seo, ar a meaisín féin. Ní féidir le Tervin iad a sheiceáil. Sheol an fiafraí eochair amháin chuici agus níor chlóscríobh sé rud ar bith.",
  "farshell.none": "Níor thairg an bhlaosc istigh i `{command}` rud ar bith don líne seo.",
  "farshell.cut": "Tá níos mó ann ná mar a léann Tervin, mar sin tá cuid acu ar iarraidh.",
  "farshell.left":
    "{n, plural, one {Níl # ainm a dteastaíonn comharthaí athfhriotail uaidh} two {Níl # ainm a dteastaíonn comharthaí athfhriotail uathu} few {Níl # ainm a dteastaíonn comharthaí athfhriotail uathu} many {Níl # n-ainm a dteastaíonn comharthaí athfhriotail uathu} other {Níl # ainm a dteastaíonn comharthaí athfhriotail uathu}} liostaithe. Is féidir le Tab na blaoisce sin féin é a chlóscríobh.",
  "farshell.reports":
    "Is é atá sna cártaí sa phána seo ná a dtuairiscíonn an bhlaosc istigh i `{command}`. Ní féidir le Tervin é a sheiceáil.",
  "pane.zoomed":
    "súmáilte, {n, plural, one {# phána eile} two {# phána eile} few {# phána eile} many {# bpána eile} other {# pána eile}} i bhfolach",
  "program.status.idle": "díomhaoin",
  "program.status.working": "ag obair",
  "program.status.done": "déanta",
  "program.status.blocked": "blocáilte",
  "program.status.error": "earráid",
  "program.reportedBy": "tuairiscithe ag an gclár",
  "pane.agentPaused": "[=] curtha ar sos ag Tervin",
  "pane.agentPaused.title":
    "Níor úsáid aon duine an gníomhaire seo le tamall, mar sin chuir Tervin ar sos é. Leanann sé air nuair a chliceálann tú anseo nó a chlóscríobhann tú.",
  "app.keyHints.hide": "Folaigh leideanna an mhéarchláir. Tugann Socruithe, faoi Cuma, ar ais iad.",
  "board.view.tasks": "Tasks",
  "board.view.specs": "Specs",
  "board.view.label": "Cad a thaispeánann an Board",
  "board.handoff.tests":
    "Aistriú réidh: chuig {role}, mar gur éirigh leis na tástálacha i Block {block} ag {time}",
  "board.handoff.ended":
    "Aistriú réidh: chuig {role}, mar gur chríochnaigh babhta deireanach a Thread ag {time}",
  "board.handoff.launch": "Lainseáil an t-aistriú",
  "launch.runsOn": "Ritheann sé ar {runtime} {version} ag {path}",
  "launch.handoff.title": "Aistrigh an Task seo",
  "launch.handoff.lanes":
    "Glacann gníomhaire amháin an Task. Le dhá cheann nó níos mó, oibríonn gach ceann ina chóip oibre féin ón bpaicéad céanna, agus roghnaíonn tú ceann amháin i Review.",
  "checks.title": "Seiceálacha, de réir an stack",
  "checks.run": "Rith Ponytail",
  "checks.asking": "Ag iarraidh a chuid breiseán ar Claude",
  "checks.with": "Rith {name}",
  "checks.running":
    "Tá {name} ag rith mar Thread sa chóip oibre seo. Sroicheann a chuid torthaí anseo nuair a chríochnaíonn sé.",
  "checks.notStarted": "Níor thosaigh an tseiceáil: {reason}",
  "checks.empty": "Níl toradh ó sheiceáil ar bith coinnithe ar an tacar athruithe seo. Rith ceann thuas.",
  "checks.sends":
    "Tosaíonn sé Claude Code faoi {profile}, le hargóintí agus cuntas na próifíle sin féin, agus seolann sé an teachtaireacht seo chuige. Comhaid athraithe inti: {count}. Is rith íoctha gníomhaire é.",
  "checks.held":
    "I {cwd}, tosaithe gan uirlisí Claude Code féin chun eagarthóireacht a dhéanamh, ordú a rith ná gníomhaire eile a thosú. Is féidir leis comhaid a léamh, agus ní fhágtar uirlisí freastalaí MCP ar lár: ní dhéanann Tervin Rules cinneadh orthu sin ach fad atá a chrúca i bhfeidhm, rud a deir an Thread.",
  "checks.held.ponytail":
    "Fuarthas Ponytail sa liosta breiseán a thugann `claude`, níor lorgaíodh é faoi phróifíl a bhfuil socruithe dá cuid féin aici.",
  "checks.held.tool":
    "Deirtear leis an ngníomhaire {tool} a ghlaoch, agus d'fhéadfadh an freastalaí sin an tacar athruithe a sheoladh in áit eile. Ní ghlaonn Tervin air agus níl a fhios aige an bhfuil sé ag an bpróifíl seo. Ní choinnítear toradh ach amháin nuair a chonaic Tervin an uirlis ag freagairt, agus is é cuntas an ghníomhaire ar an bhfreagra sin é.",
  "checks.files": "Comhaid a sheoltar",
  "checks.send": "Rith",
  "checks.cancel": "Cealaigh",
  "clarify.ask": "Soiléirigh an spec seo",
  "clarify.reading": "Ag léamh a seolfaí chuig an ngníomhaire",
  "clarify.sends": "Seolann sé an teachtaireacht thíos chuig {profile}, samhail {model}, agus tosaíonn sé é.",
  "clarify.profile": "Próifíl",
  "clarify.sent": "Teachtaireacht a sheoltar chuig an ngníomhaire",
  "clarify.send": "Seol agus tosaigh",
  "clarify.cancel": "Cealaigh",
  "clarify.starting": "Ag tosú an ghníomhaire.",
  "clarify.started":
    "Tá Clarify ag rith mar Thread. Liostaítear a chuid ceisteanna ar an ngné nuair a chríochnaíonn sé.",
  "clarify.notStarted": "Níor thosaigh Clarify: {reason}",
  "clarify.asked": "Arna fhiafraí ag Clarify den ghné seo",
  "clarify.raw": "an chuid eile d'fhreagra an Clarify, mar a scríobhadh é",
  "judge.ask": "Fiafraigh de bhreitheamh",
  "judge.asking": "Ag léamh a seolfaí chuig breitheamh",
  "judge.title": "Fiafraigh de bhreitheamh faoi na lánaí",
  "judge.sends":
    "Tosaíonn sé Claude Code faoi {profile}, samhail {model}, le cuntas agus socruithe na próifíle sin féin agus gan a hargóintí breise, agus seolann sé an teachtaireacht thíos chuige. Is rith íoctha gníomhaire é.",
  "judge.model.own": "an ceann a úsáideann an phróifíl uaithi féin",
  "judge.held":
    "Ní fhaigheann sé aon uirlis: ní thairgeann Tervin ceann ar bith dó agus diúltaíonn sé aon ghlao a dhéanann sé. Tosaíonn sé i gcomhadlann fholamh, ní sa tionscadal seo ná i lána.",
  "judge.beside":
    "Cuireann Claude Code a leid chórais féin leis, agus a gcuireann do shocruithe dó leis: do CLAUDE.md ag leibhéal an úsáideora agus aschur do chrúcaí. Ní léann Tervin iad sin agus ní thaispeánann sé anseo iad.",
  "judge.opinion":
    "Is tuairim é a fhreagra. Ní roghnaíonn sé lána ar bith agus ní thaifeadann sé aon bhreithiúnas.",
  "judge.profile": "Próifíl an bhreithimh",
  "judge.lanes": "Lánaí a sheoltar",
  "judge.lane.files":
    "Lána {letter} ag {tip}: {n, plural, one {# chomhad tiomnaithe} two {# chomhad tiomnaithe} few {# chomhad tiomnaithe} many {# gcomhad tiomnaithe} other {# comhad tiomnaithe}}, {files}",
  "judge.lane.out": "Lána {letter}: níor seoladh. Cúis: {why}",
  "judge.lane.uncommitted":
    "{n, plural, one {Níl # chomhad nach bhfuil tiomnaithe ansin á sheoladh} two {Níl # chomhad nach bhfuil tiomnaithe ansin á seoladh} few {Níl # chomhad nach bhfuil tiomnaithe ansin á seoladh} many {Níl # gcomhad nach bhfuil tiomnaithe ansin á seoladh} other {Níl # comhad nach bhfuil tiomnaithe ansin á seoladh}}",
  "judge.lane.unread": "níorbh fhéidir a léamh an bhfuil rud ar bith gan tiomnú ansin",
  "judge.sent": "Teachtaireacht a sheoltar chuig an mbreitheamh",
  "judge.send": "Seol agus tosaigh an breitheamh",
  "judge.cancel": "Cealaigh",
  "judge.starting": "Ag tosú an bhreithimh.",
  "judge.running":
    "Tá breitheamh ag rith mar Thread. Sroicheann a fhreagra anseo nuair a chríochnaíonn sé. Ní fhanann rogha leis, agus stopann breithiúnas a thugtar san fhuinneog seo é. Má scoireann Tervin ar dtús, ní choinnítear a fhreagra.",
  "judge.notStarted": "Níor thosaigh an breitheamh: {reason}",
  "judge.by": "Tuairim {profile}, samhail {model}",
  "judge.shown":
    "Seoladh {lanes} chuige. Ní roghnaíonn tuairim rud ar bith agus ní thaifeadann sí aon bhreithiúnas.",
  "judge.shown.lane": "Lána {letter} ag {tip}",
  "judge.moved": "Tá tiomantais eile ar Lána {letter} anois seachas na cinn a seoladh chuige.",
  "judge.unread":
    "Níorbh fhéidir brainse Lána {letter} a léamh, mar sin ní fios an bhfuil sé athraithe ó shin.",
  "criterion.passed":
    "{text}: chonacthas tástáil {test} ag dul tríd anseo, i {command} ag {time}. Ní sheiceáiltear athruithe níos déanaí ina choinne.",
  "criterion.failed":
    "{text}: chonacthas teip ar thástáil {test} anseo, i {command} ag {time}. Ní sheiceáiltear athruithe níos déanaí ina choinne.",
  "criterion.notSeen": "{text}: ní fhacthas toradh tástála {test} san aschur tástála is nuaí anseo",
  "criterion.noTest": "{text}: ní ainmníonn sé tástáil ar bith, mar sin níor lorgaíodh rud ar bith",
  "partner.review": "Athbhreithniú comhpháirtí",
  "partner.hand": "Tabhair do chomhpháirtí",
  "partner.title.review": "Athbhreithniú comhpháirtí, trí stack-partner",
  "partner.title.implement": "Tabhair do chomhpháirtí, trí stack-partner",
  "partner.agent": "Comhpháirtí",
  "partner.base": "Bunús",
  "partner.spec": "Comhad mionteagaisc",
  "partner.scope": "Raon (globanna, scartha le spásanna)",
  "partner.model": "Samhail",
  "partner.effort": "Dícheall",
  "partner.timeout": "Teorainn ama (soicindí)",
  "partner.optional": "Roghnach; ní chuirtear ar aghaidh é ach nuair a chlóscríobhtar é.",
  "partner.reading": "Ag fiafraí de stack-partner check…",
  "partner.command": "Ordú",
  "partner.sendsTo": "Seolann sé chuig",
  "partner.sends": "Seolann sé",
  "partner.allowedBy": "Ceadaithe ag",
  "partner.requested": "A iarradh ar an gcomhpháirtí",
  "partner.confirm": "Seol chuig an gcomhpháirtí",
  "partner.launching": "Ag tosú stack-partner…",
  "partner.cancel": "Cealaigh",
  "partner.close": "Dún",
  "partner.stop": "Stop",
  "partner.running": "Tá {agent} ag rith trí stack-partner, le {elapsed}.",
  "partner.printed": "Chlóbhuail stack-partner",
  "partner.observed": "Breathnaithe ag Tervin",
  "partner.selfReported": "{agent}, trí stack-partner (féintuairiscithe): {text}",
  "partner.noAnswer": "Níor fhág an comhpháirtí aon fhreagra struchtúrtha.",
  "partner.saidLast": "Líne earráide deireanach {agent}: {line}",
  "partner.invalid": "Ní thagann last.json le scéimre {schema} stack-partner: {violation}",
  "partner.stateDir":
    "Comhaid: {path} (packet.md, events.jsonl, stderr.log; léigh Tervin last.json, agus deireadh stderr.log nuair a bhí last.json ar iarraidh)",
  "partner.looked": "Ní bhfuarthas comhadlann stádais stack-partner; d'fhéach Tervin ag {path}.",
  "partner.sent": "Seolta chuig: {to}",
  "settings.stack.title": "An stack",
  "settings.stack.reading": "Ag léamh an stack…",
  "settings.stack.graph": "Graf cóid, de réir stack-graph",
  "settings.stack.tools": "Uirlisí a úsáideann an stack",
  "settings.stack.health": "Sláinte an stack",
  "settings.stack.doctor": "Rith stack-doctor",
  "settings.stack.doctoring": "Tá stack-doctor ag rith…",
  "settings.stack.doctorNote":
    "Léann stack-doctor do chumraíocht Claude, do chumraíocht git agus do PATH. Ní athraíonn sé rud ar bith, de réir a chur síos féin; níor dheimhnigh Tervin é sin.",
  "settings.stack.per": "de réir stack-doctor, stack {version}",
  "settings.stack.exit": "scoir {code}, breathnaithe",
  "settings.stack.noExit": "stoptha ag teorainn ama Tervin; níor breathnaíodh stádas scoir ar bith",
  "settings.stack.fill": "Líon pána",
  "settings.stack.partners": "Comhpháirtithe",
  "settings.stack.partial": "cumraithe agus ceadaithe, gan breathnú air fós ó Tervin",
  "settings.stack.observedOn": "breathnaíodh é ag obair ó Tervin, ar {day}",
  "settings.stack.muse":
    "Níor breathnaíodh freagraí Muse ó Tervin in aghaidh Muse beo; parsálann stack-partner a fhreagra deiridh go cineálach.",
  "settings.stack.notListed": "Is cuid de bhreiseán an stack é stack-partner, nach liostaíonn aon óstach",
  "board.view.scf": "SCF",
  "scf.read.board": "Board",
  "scf.read.approvals": "Faomhadh",
  "scf.read.specs": "Specs",
  "scf.read.runs": "Run",
  "scf.read.label": "Cad atá le léamh ó SCF",
  "scf.project": "Tionscadal SCF",
  "scf.runId": "Aitheantas run SCF",
  "scf.reading": "Ag fiafraí de {cli}…",
  "scf.provenance": "Ó SCF ag {server}, léite ag {at}, trí {cli}. Breathnaithe, ní le Tervin é.",
  "scf.none": "D'fhreagair SCF gan aon ró.",
  "scf.raw": "JSON amh ó SCF",
  "scf.approval.open": "Oscail",
  "scf.approval.close": "Dún",
  "scf.approval.reading": "Ag fiafraí de SCF faoin bhfaomhadh seo…",
  "scf.approval.from": "Faomhadh {gate} SCF, {status}. Ó {server}, léite ag {at}.",
  "scf.approval.missing":
    "Níl ag SCF an rud lena mbaineann an faomhadh seo, mar sin ní thairgtear Faomh: {why}",
  "scf.approval.runHeld": "Deir SCF nach bhféadfadh aon ghníomhaire rith fiú nuair a fhaomhfar é seo: {why}",
  "scf.approval.cannot": "Ní ghlacfadh SCF le do fhreagra: {why}",
  "scf.approval.needsToken":
    "Inléite amháin. Coinnigh comhartha cinnteoireachta thuas chun é a fhreagairt anseo, nó freagair in SCF é.",
  "scf.approval.whose":
    "Is le SCF an geata seo, ní le Tervin. Seoltar do fhreagra chuig SCF, a thaifeadann é agus a chinneann cad a athraíonn sé.",
  "scf.approval.note": "Nóta, a sheoltar chuig SCF le do fhreagra (roghnach)",
  "scf.approval.sending": "Ag seoladh chuig SCF…",
  "scf.approval.closed": "Faomhadh SCF {id}: {words}",
  "scf.approval.again": "Léigh arís é",
  "scf.action.approve": "Faomh in SCF",
  "scf.action.reject": "Diúltaigh in SCF",
  "scf.action.request_changes": "Iarr athruithe in SCF",
  "scf.action.escalate": "Cuir ar aghaidh in SCF",
  "scf.part.requirements": "Riachtanais",
  "scf.part.diff": "Athrú",
  "scf.part.verification": "Fíorú",
  "scf.part.traceability": "Critéir",
  "scf.part.knowledge_refs": "Fíricí ar a bhfuil sé bunaithe",
  "scf.part.confidence": "Muinín, mar a deir SCF",
  "scf.part.risk_flags": "Rioscaí",
  "scf.part.precedents": "Cinntí roimhe seo",
  "scf.deciding.label": "Comhartha cinnteoireachta do {server}",
  "scf.deciding.hold": "Coinnigh go dtí go ndúnann Tervin",
  "scf.deciding.forget": "Déan dearmad air",
  "scf.deciding.held":
    "Tá comhartha cinnteoireachta do {server} á choinneáil ag Tervin go dtí go ndúnann sé.",
  "scf.deciding.why":
    "Chun freagairt teastaíonn comhartha a chruthaigh SCF le cinneadh a dhéanamh, don dromchla tervin. Coinníonn Tervin sa chuimhne é don fhreastalaí seo amháin agus ní scríobhann sé áit ar bith é. Ná cuir in athróg é: d'fhéadfadh gach gníomhaire i bpána é a léamh agus a gheata féin a fhreagairt.",
  "scf.noRunList": "Níl aon ordú ag forge-cli a liostaíonn run. Tabhair aitheantas run.",
  "scf.follow": "Lean an run seo mar Thread",
  "scf.following": "Ag leanúint run SCF {id} i nGníomhairí.",
  "scf.unfollow": "Stop á leanúint",
  "scf.start.row": "Tosaigh in SCF",
  "scf.start.follow": "Lean a run SCF",
  "scf.start.title": "Tosaigh {key} in SCF",
  "scf.start.what":
    "Is é seo a seoltar ar fad, chuig SCF amháin: gan comhad, diff, aschur teirminéil ná timpeallacht. Is le SCF an run, agus ní bhogann an Task seo leis.",
  "scf.start.before":
    "Iarradh run ar SCF ón Task seo cheana: {id}. Má thosaíonn tú arís cuirtear an run nua anseo ina áit agus ní stoptar ná ní athraítear an ceann sin in SCF.",
  "scf.start.beforeUnseen":
    "Seoladh tosú chuig SCF ón Task seo cheana agus ní fhacthas a fhreagra. Féach in SCF sula seolann tú ceann eile.",
  "scf.start.server": "Freastalaí SCF",
  "scf.start.repo": "Stór",
  "scf.start.objective": "Cuspóir",
  "scf.start.description": "Cur síos",
  "scf.start.criteria": "Critéir ghlactha",
  "scf.start.needsTask":
    "Ritheann SCF a gheataí ar task ar a bhord féin, agus ní fhéadfaidh comhartha a thosaíonn run ceann a dhéanamh. Roghnaigh an task SCF a bhfuil an run seo dó; mura bhfuil ceann ann, déan in SCF ar dtús é. Seoltar a aitheantas freisin.",
  "scf.start.readBoard": "Léigh bord SCF",
  "scf.start.pick": "Task ar bhord SCF",
  "scf.start.taskId": "Aitheantas task SCF",
  "scf.start.press": "Seol agus tosaigh in SCF",
  "scf.start.close": "Dún",
  "move.row": "Bog go meaisín eile…",
  "move.off.agent":
    "Ní féidir ach gníomhaire Claude Code a bhogadh, mar níl eolas ag Tervin ar chomhrá aon ghníomhaire eile",
  "move.off.working": "Tá a ghníomhaire ag obair. Bog é nuair a bheidh sé ar a shuaimhneas",
  "move.off.waiting": "Tá a ghníomhaire ag feitheamh le do fhreagra. Freagair é sula mbogann tú é",
  "move.title": "Bog gníomhaire {key} go meaisín eile",
  "move.what":
    "Stoptar anseo é agus leanann sé air ansiúd, lena chomhrá agus lena chuid oibre gan tiomnú. Téann gach rud, nó ní théann rud ar bith.",
  "move.noHosts": "Ní ainmníonn do shocruithe ssh meaisín ar bith.",
  "move.machine": "Meaisín",
  "move.machine.pick": "Roghnaigh meaisín",
  "move.machines": "Óstaigh i do ssh config",
  "move.repo": "Fillteán an tionscadail ar {host}",
  "move.asks":
    "Fiafraíonn Seiceáil de {host} cad atá aige. Insítear an fillteán seo dó agus ní insítear aon rud eile.",
  "move.asking": "Á fhiafraí de {host} cad atá aige…",
  "move.check": "Seiceáil",
  "move.notStopped":
    "Ansiúd, ní féidir le Tervin a chuid orduithe a stopadh ná ceist a chur ort fúthu. Fanfaidh ceisteanna an ghníomhaire féin ina phána.",
  "move.host": "An meaisín agus a eochair",
  "move.goes": "Cad a théann, agus cá háit",
  "move.goes.commits":
    "{n, plural, one {# tiomantas} two {# thiomantas} few {# thiomantas} many {# dtiomantas} other {# tiomantas}} nach bhfuil ag {host}.",
  "move.changed":
    "{n, plural, one {Comhad athraithe amháin} two {# chomhad athraithe} few {# chomhad athraithe} many {# gcomhad athraithe} other {# comhad athraithe}}, le seoladh",
  "move.new":
    "{n, plural, one {Comhad nua amháin} two {# chomhad nua} few {# chomhad nua} many {# gcomhad nua} other {# comhad nua}}, le seoladh",
  "move.removed":
    "{n, plural, one {Comhad bainte amháin} two {# chomhad bainte} few {# chomhad bainte} many {# gcomhad bainte} other {# comhad bainte}}, le baint ansiúd freisin",
  "move.talk": "An comhrá",
  "move.talk.size":
    "{size} san iomlán, agus {n, plural, one {# chomhad} two {# chomhad} few {# chomhad} many {# gcomhad} other {# comhad}} taobh leis.",
  "move.talk.secret": "Tá ann gach rud a léigh nó a phriontáil an gníomhaire anseo, aon rún san áireamh.",
  "move.ignored":
    "{n, plural, one {Comhad amháin a ndéantar neamhaird de} two {# chomhad a ndéantar neamhaird díobh} few {# chomhad a ndéantar neamhaird díobh} many {# gcomhad a ndéantar neamhaird díobh} other {# comhad a ndéantar neamhaird díobh}}, ní sheolfar",
  "move.stays": "Cad eile a fhanann anseo",
  "move.checks": "Aimsithe ar {host}",
  "move.misses": "Cad nach mbeidh aige ansiúd",
  "move.command": "An t-ordú ansiúd",
  "move.message": "An chéad teachtaireacht a fhaigheann sé ansiúd",
  "move.left":
    "Fágtha ar {host} ag bogadh nár críochnaíodh. Scriosann Bog é ar dtús, sa chás nár athraíodh rud ar bith ann ó shin",
  "move.byHand":
    "Fanann an chóip anseo, marcáiltear “Moved” í, agus ní thosaíonn Tervin arís í. Ní choisctear claude --resume a rith de láimh: rithfeadh sé sa dá áit ansin.",
  "move.press": "Bog go {host}",
  "move.cancel": "Cealaigh",
  "move.close": "Dún",
  "move.step.looking": "Ag féachaint ar an dá thaobh uair amháin eile…",
  "move.step.stopping": "Á stopadh anseo…",
  "move.step.packing": "Á phacáil…",
  "move.step.sending": "Á sheoladh…",
  "move.step.checking": "Ag seiceáil ansiúd…",
  "move.step.starting": "Á thosú ansiúd…",
  "move.giveUp": "Lean ort anseo mar sin féin",
  "move.giveUp.why":
    "Fiafraíonn Ceangail arís den mheaisín agus socraíonn sé an scéal. Má leantar ar aghaidh anseo, ní fhiafraítear d'aon duine. Má tá sé ag rith ansiúd, beidh sé ag rith faoi dhó ansin.",
  "scf.card": "Run SCF {id} ar {server}, iarrtha ag {at}. Is le SCF é, ní staid an Task seo é.",
  "scf.card.unseen": "Seoladh tosú chuig SCF ag {at}, agus ní fhacthas a fhreagra.",
  "scf.steer": "Is le SCF an run seo. Stiúir in SCF é.",
  "scf.runner.label": "Rith ar an Mac seo é",
  "scf.runner.what":
    "Is féidir le SCF run nár tosaíodh a thabhairt do reathaí. Ní ghlacann Tervin ceann ach nuair a bhrúnn tú chuige, ceann ag an am, agus ní ach ceann de stór atá ag an tionscadal seo mar chianstór.",
  "scf.runner.token":
    "Chun clárú teastaíonn comhartha a chruthaigh SCF le start_runs agus register_runners. Seoltar an t-ainm Tervin chuig SCF agus ní sheoltar rud ar bith faoin Mac seo.",
  "scf.runner.register": "Cláraigh le {server}",
  "scf.runner.registered": "Cláraithe le {server} mar reathaí {id}.",
  "scf.runner.holding":
    "Tá run SCF {id} á choinneáil ag Tervin. Seol é nó tabhair ar ais é óna Task sula nglacann tú ceann eile.",
  "scf.runner.runId": "Aitheantas an run SCF le glacadh",
  "scf.runner.asking": "Ag fiafraí de SCF…",
  "scf.runner.look": "Féach ar an run seo",
  "scf.runner.says": "Deir SCF",
  "scf.runner.once":
    "Ní ligeann SCF run ar léas ach uair amháin. Má dhúnann Tervin nó má chailltear an léas, cuireann SCF an run ar teip. Déantar Task de anseo a lainseálann tú, agus tuairiscítear a ndéanann a ghníomhaire do SCF mar ainmneacha uirlisí, cinntí agus líon, gan téacs ar bith.",
  "scf.runner.lease": "Faigh ar léas é agus cláraigh Task",
  "scf.result.row": "Run SCF agus toradh",
  "scf.result.title": "{key} do SCF",
  "scf.result.what":
    "Seolann Seol chuig SCF na tiomantais seo agus a bhfuil liostaithe anseo. Seiceálann agus seachadann SCF féin iad. Cuireann Tabhair ar ais deireadh leis an run in SCF mar theip, ní sheolann sé aon obair, agus fágann sé sa worktree í.",
  "scf.result.commits": "Tiomantais",
  "scf.result.range": "{n} ó {base}, seolta mar {branch}",
  "scf.result.each": "Téann gach tiomantas lena athrú féin, an méid a bhain ceann níos déanaí amach freisin",
  "scf.result.commit": "{id} le {author}",
  "scf.result.committed": "{id} le {author}, tiomnaithe ag {committer}",
  "scf.result.summary": "Achoimre",
  "scf.result.model": "Samhail",
  "scf.result.isolation": "Leithlisiú",
  "scf.result.tools": "Uirlisí a úsáideadh",
  "scf.result.notObserved": "Níor breathnaíodh, mar sin ní mhaítear",
  "scf.result.notText": "Ní téacs é.",
  "scf.result.ask": "Fiafraigh de SCF",
  "scf.result.giveBack": "Tabhair ar ais é",
  "scf.result.send": "Seol chuig SCF",
  "scf.lease.card": "Run SCF {id}: {words}",
  "integrations.scf": "Swarm Code Factory (SCF)",
  "integrations.scf.url": "Freastalaí SCF",
  "integrations.scf.tokenEnv": "Athróg an chomhartha",
  "integrations.scf.tokenLine": "Coinníonn Tervin an t-ainm agus léann sé an luach nuair a cheanglaíonn sé.",
  "integrations.scf.mcp":
    "Labhraíonn freastalaí MCP SCF HTTP, agus tugann Tervin freastalaí HTTP do ghníomhaire ACP a fhógraíonn tacaíocht do cheann. Ní chuireann sábháil anseo ceann ar bith leis: scríobh isteach i {file} é mar type http, lena url agus bearerTokenEnv a ainmníonn an athróg seo.",
  "integrations.scf.sends":
    "Ní sheolann sé ach ar bhrú: léamh trí scf-cli nó forge-cli, léamh faomhaidh amháin nó do fhreagra air, téacs Task amháin nuair a thosaíonn tú é in SCF, nó sruth imeachtaí run amháin fad atá tú á leanúint. Má thógann tú run SCF chuig an Mac seo, seolann sé freisin athnuachan léasa agus ainmneacha uirlisí, cinntí agus comhairimh an ghníomhaire go dtí go gcríochnaíonn an léas, agus na tiomantais nuair a bhrúnn tú Seol chuig SCF. Ní théann comhartha ach mar an athróg sin nó mar cheanntásc bearer.",
  "grill.row": "Ceistigh an Task seo (Grill)",
  "grill.noSpec": "Teastaíonn Spec ó Grill chun a cheisteanna a chrochadh air",
  "grill.assumed": "glactha leis",
  "grill.assumed.line": "D'fhreagair Grill {task} é seo féin: {option}. {reason}",
  "grill.overturn": "Iompaigh siar",
  "grill.overturn.why":
    "Cláraíonn sé mar cheist oscailte é. Ní thosaíonn aon lainseáil ná run feidhmithe faoin Spec seo go dtí go bhfreagraítear í.",
  "grill.overturned": "Cláraithe mar cheist oscailte.",
  "grill.busy": "Tá rud éigin eile ar an Spec seo ag rith fós.",
  "grill.raw": "an chuid eile d'fhreagra an Grill, mar a scríobhadh é",
  "grill.whole": "an freagra iomlán",
  "grill.asked": "Arna fhiafraí ag Grill {task}",
  "grill.asked.gone": "Arna fhiafraí ag Grill de Task a scriosadh ó shin",
  "grill.recommends": "Molann sé {option}: {reason}",
  "grill.evidence": "Ainmníonn sé: {evidence}",
  "grill.proof": "Déantar critéar neamhchomhlíonta den Task den fhreagra freisin.",
  "grill.unread":
    "Níorbh fhéidir gach ceist anseo a léamh mar a cuireadh í, mar sin ní thaispeántar a roghanna.",
  "orbit.run": "Rith le Orbit",
  "orbit.resume": "Lean ar aghaidh le run Orbit",
  "orbit.card": "Run Orbit {id}. Cliceáil chun an Task seo a roghnú.",
  "orbit.pill.running": "Ag rith",
  "orbit.pill.waiting_on_you": "Ag feitheamh leat",
  "orbit.pill.paused": "Ar sos",
  "orbit.pill.failed": "Theip air",
  "orbit.cost": "${amount}",
  "orbit.name": "Orbit",
  "orbit.check": "Seiceáil Orbit",
  "orbit.check.why":
    "Rith orbit doctor chun an stór seo a sheiceáil agus ceartúcháin mholta a fheiceáil. Nuair atá .orbit/config.yaml sa stór, seiceáil Orbit ó bhileog Rith le Orbit ar Task, tar éis duit an comhad a léamh.",
  "orbit.check.sheet":
    "Ritheann Doctor na soláthraithe a ainmníonn an comhad seo; ní ritheann sé ach ar an mbrú seo.",
  "orbit.config": ".orbit/config.yaml, mar a léifidh Orbit é",
  "orbit.tests": "tástálacha:",
  "orbit.checking": "Ag seiceáil Orbit…",
  "orbit.version": "Orbit {version}",
  "orbit.mode": "Mód",
  "orbit.mode.supervised": "faoi mhaoirseacht",
  "orbit.mode.autonomous": "uathrialach",
  "orbit.detach": "Dícheangail",
  "orbit.goal": "Sprioc",
  "orbit.spec": "Spec",
  "orbit.command": "Líne ordaithe",
  "orbit.install": "Ordú suiteála",
  "orbit.checks": "Seiceálacha",
  "orbit.digest": "SHA-256 de .orbit/config.yaml",
  "orbit.leaves": "Cad a fhágann an meaisín seo",
  "orbit.reading": "Ag léamh réamhamharc Orbit…",
  "orbit.retry": "Léigh an réamhamharc arís",
  "orbit.launch": "Lainseáil le Orbit",
  "orbit.launching": "Á lainseáil le Orbit…",
  "orbit.cancel": "Cealaigh",
  "orbit.question.since": "Run Orbit {id}, BLOCKED ó {time}",
  "orbit.question.blocked": "Run Orbit {id}, BLOCKED",
  "orbit.question.note": "Run Orbit, páirceáilte go dtí go bhfreagraíonn tú; níl rud ar bith ag rith",
  "orbit.question.specs": "Oscail Specs",
  "orbit.question.answer": "Freagair anseo é; taifeadann orbit decide é do run {id}.",
  "orbit.question.recorded": "Taifeadta ag orbit mar {id}.",
  "orbit.trace": "Rian {id}, mar a thuairiscíonn orbit é",
  "orbit.criterion":
    "{text} · orbit: {status}, {n, plural, one {# déantán} two {# dhéantán} few {# dhéantán} many {# ndéantán} other {# déantán}}",
  "orbit.own":
    "Chuir Orbit {n, plural, one {# chritéar} two {# chritéar} few {# chritéar} many {# gcritéar} other {# critéar}} dá chuid féin leis",
  "orbit.range": "Athruithe de réir raon {range}",
  "orbit.cut":
    "Gearrann Faomh agus cumaisc brainse {branch} ag iarrthóir Orbit {candidate}, brúnn sé ina thiomantas amháin i {target} é agus scriosann sé an brainse sin. Nuair atá faomhadh eile ag feitheamh, nó má tá {target} tar éis bogadh ar aghaidh, fanann sé sa scuaine chumaisc i gcóip oibre dá chuid féin.",
  "orbit.cut.delivered":
    "D'fhág Orbit na comhaid chéanna ar bhrainse {branch}. Is le Orbit an brainse sin agus coinnítear é.",
  "orbit.cut.kept": "Ní hé worktree níos luaithe an Task, {path}, a chumaisctear, agus coinnítear é.",
  "orbit.cut.done":
    "Cumaisceadh iarrthóir Orbit {candidate} mar thiomantas brúite amháin; scriosadh brainse {branch}.",
  "orbit.report.loading": "Ag feitheamh le tuairisc Orbit ar an run seo",
  "orbit.diff.title": "Iarrthóir Orbit",
  "orbit.diff.loading": "Ag feitheamh le diff iarrthóir Orbit",
  "orbit.diff.failed": "Níorbh fhéidir diff iarrthóir Orbit a léamh: {why}",
  "orbit.diff.again": "Léigh diff an iarrthóra arís",
  "orbit.diff.below":
    "Is é atá sa diff thíos ná iarrthóir Orbit in aghaidh an tiomantais ar thosaigh a run uaidh: a mbrúnn Faomh agus cumaisc ina chéile. Níl obair gan tiomnú sa chóip oibre seo ann.",
  "orbit.diff.not":
    "Is é atá sa diff thíos ná athruithe chrann oibre agus innéacs na cóipe oibre seo, ní iarrthóir Orbit.",
  "orbit.verify": "Fíoraigh le Orbit",
  "orbit.verifying": "Ag feitheamh le fíorú Orbit",
  "orbit.recording": "Ag taifeadadh an bhreithiúnais",
  "orbit.override": "Cúis le faomhadh in ainneoin fhíorú Orbit",
  "orbit.override.required": "Scríobh cúis le faomhadh in ainneoin fhíorú Orbit.",
  "history.view.runs": "Runs",
  "history.view.decisions": "Cinntí",
  "history.view.label": "Cad a thaispeánann Stair",
  "nav.places": "Áiteanna",
  "nav.search": "Cuardaigh",
  "nav.more": "Tuilleadh",
  "nav.more.on": "Tuilleadh, ar {place}",
  "nav.surface": "Dromchla",
  "waiting.label": "Ag feitheamh leat",
  "waiting.none": "Níl rud ar bith ag feitheamh leat",
  "waiting.agents":
    "{n, plural, one {Tá # ghníomhaire} two {Tá # ghníomhaire} few {Tá # ghníomhaire} many {Tá # ngníomhaire} other {Tá # gníomhaire}} ag feitheamh leat",
  "waiting.commands":
    "{n, plural, one {Tá # ordú} two {Tá # ordú} few {Tá # ordú} many {Tá # n-ordú} other {Tá # ordú}} ag feitheamh leat",
  "waiting.command": "Ordú a rith tú",
  "waiting.kind.approval": "faomhadh",
  "waiting.kind.question": "ceist",
  "waiting.kind.plan": "plean",
  "waiting.kind.review": "athbhreithniú",
  "waiting.kind.waiting": "ag feitheamh",
  "problem.count":
    "{n, plural, one {# fhadhb} two {# fhadhb} few {# fhadhb} many {# bhfadhb} other {# fadhb}}",
  "problem.daemonLost":
    "Ní féidir le Tervin an deamhan a choinníonn na pánaí seo a shroichint: {reason}. Ní féidir leis a rá an bhfuil a n-orduithe ag rith fós.",
  "problem.deliveryFailed": "Níor shroich fógra {channel}: {outcome}",
  "problem.logErrors":
    "{n, plural, one {# earráid} two {# earráid} few {# earráid} many {# n-earráid} other {# earráid}} logáilte ó d'oscail tú Diagnóisic go deireanach",
  "problem.remoteEnded": "Tá deireadh leis an seisiún chuig {host}",
  "app.notice.planReady":
    "Tá plean réidh do do chinneadh. Liostaítear é ag barr an bharra taoibh agus faoi Specs ar an Board.",
  "app.waiting.title": "Osclaíonn sé an dromchla Gníomhairí.",
  "app.trigger.suppressed":
    "Tá truicear ag meaitseáil aschuir níos tapúla ná mar a thuairiscíonn Tervin meaitseálacha. Níor taispeánadh roinnt meaitseálacha.",
  "app.rail.agents":
    "Thread ag obair, agus Thread stoptha ag feitheamh leat. Liostaíonn an dromchla Gníomhairí iad.",
  "app.rail.tasks": "Obair chúlra a thosaigh Tervin, an méid atá críochnaithe san áireamh.",
  "app.rail.mode": "An mód a dtuairiscíonn an seisiún seo a bheith ann. Níor liostaigh sé aon chur síos dó.",
  "app.rail.back": "Téann sé ar ais go dtí an dromchla, an Thread agus an pána ar tháinig tú uathu.",
  "app.rail.decisions":
    "{n, plural, one {# chinneadh} two {# chinneadh} few {# chinneadh} many {# gcinneadh} other {# cinneadh}}",
  "app.remote.ended":
    "Tá deireadh leis an seisiún ar an óstach seo. Tosaíonn Ceangail arís sa phána ceann nua.",
  "app.remote.pending": "D'iarr Tervin seisiún ar an óstach seo agus níor freagraíodh é.",
  "app.remote.other": "Ritheann an pána seo ar mheaisín eile.",
  "app.remote.noHost":
    "Níor tuairiscíodh óstach eile don phána seo. Ní fheictear ssh a thosaigh script nó blaosc laistigh den cheann seo, mar sin áirítear é mar an meaisín seo.",
  "clipboardRead.ask":
    "Iarrann clár i {at}, ar {where}, an ghearrthaisce a léamh: {bytes, plural, one {# bheart} two {# bheart} few {# bheart} many {# mbeart} other {# beart}} téacs. Má thugtar é, bíonn sé ar fad ag an gclár.",
  "clipboardRead.offer":
    "D'iarr clár i {at} an ghearrthaisce a léamh agus diúltaíodh dó: tá sé ar {where}, nach bhfuil cead aige fiafraí. Má ligeann tú dó fiafraí, freagraíonn tú gach uair fós.",
  "clipboardRead.refuse": "Diúltaigh",
  "clipboardRead.handOver": "Tabhair é",
  "clipboardRead.keepRefusing": "Lean ag diúltú",
  "clipboardRead.mayAsk": "Lig don óstach sin fiafraí",
  "clipboardRead.refused": "D'iarr clár i {at} an ghearrthaisce a léamh. Níor tugadh rud ar bith: {why}",
  "clipboardRead.why.not-in-front": "ní raibh an fhuinneog seo chun tosaigh.",
  "clipboardRead.why.no-place-to-ask":
    "ní féidir le Tervin fiafraí faoi phána a choinníonn tmux ná faoin teirminéal tapa.",
  "clipboardRead.why.unknown-host": "tá sé ar mheaisín nach féidir le Tervin a ainmniú.",
  "clipboardRead.why.no-command": "ní insíonn a bhlaosc do Tervin cén t-ordú a d'iarr.",
  "clipboardRead.why.bad-request": "d'ainmnigh sé gearrthaisce nach ann di.",
  "clipboardRead.why.no-text": "níl aon téacs sa ghearrthaisce.",
  "clipboardRead.why.too-large": "tá an téacs níos mó ná 256 KB.",
  "clipboardRead.why.timed-out": "níor fhreagair aon duine laistigh de 30 soicind.",
  "clipboardRead.why.program-gone": "chríochnaigh an clár.",
  "clipboardRead.why.clipboard-changed": "d'athraigh an ghearrthaisce tar éis na ceiste.",
  "app.notice.noPaneToClose": "Níl fócas ar aon phána, mar sin níl ceann le dúnadh.",
  "app.notice.noTabToClose": "Níl aon chluaisín oscailte, mar sin níl ceann le dúnadh.",
  "app.notice.nothingToReopen":
    "Níor dúnadh rud ar bith sa nóiméad deireanach, mar sin níl rud ar bith le hathoscailt.",
  "app.notice.noPaneForText": "Níl fócas ar aon phána, mar sin níl áit ar bith chun an téacs a sheoladh.",
  "app.notice.noShellForText":
    "Níl blaosc sa phána faoi fhócas ar féidir leis an bhfuinneog seo a shroichint, mar sin níor seoladh rud ar bith.",
  "app.notice.notOneLine":
    "Tá an t-ordú níos faide ná líne amháin, agus ritheann pána gach líne a chríochnaíonn briseadh líne, mar sin níor clóscríobhadh rud ar bith agus níor ritheadh rud ar bith.",
  "app.notice.controlCharacter":
    "Tá carachtar rialaithe sa téacs, a léann blaosc mar bhrú eochrach agus a ritheann cuid acu an líne, mar sin níor clóscríobhadh rud ar bith agus níor ritheadh rud ar bith.",
  "app.notice.completionDoesNotExtend":
    "Ní thosaíonn an comhlánú seo leis an bhfocal ag an leid, mar sin chun é a chlóscríobh b'éigean an focal sin a scriosadh ar dtús, agus is iad ceangail eochracha do bhlaoisce a chinneann cad a scriosann Backspace, rud nach féidir le Tervin a fheiceáil. Níor clóscríobhadh rud ar bith agus níor ritheadh rud ar bith.",
  "app.notice.dropNoShell":
    "Níl blaosc sa phána ar scaoileadh na comhaid air ar féidir leis an bhfuinneog seo a shroichint, mar sin níor clóscríobhadh rud ar bith.",
  "app.notice.storedCommandNoShell":
    "Níl blaosc sa phána ar aischuireadh an t-ordú seo ann ar féidir leis an bhfuinneog seo a shroichint, mar sin níor clóscríobhadh é.",
  "app.toast.storedCommand":
    "Tá ordú ag feitheamh ag “{title}”. Cuireann Clóscríobh é ag leid an phána é. Ní sheoltar aon Return leis; tá feidhm ag ceangail eochracha do bhlaoisce. An t-ordú: {command}",
  "app.toast.storedCommand.type": "Clóscríobh é",
  "app.toast.resumeAgent":
    "Chonacthas seisiún Claude Code i “{title}” sular atosaíodh Tervin. Cuireann Clóscríobh é an t-ordú a leanann é ag leid an phána. Ní sheoltar aon Return leis; tá feidhm ag ceangail eochracha do bhlaoisce. Má ritear é is féidir leis token a chaitheamh. An t-ordú: {command}",
  "app.toast.resumeCodex":
    "Bhí seisiún ar oscailt ag Codex i “{title}” sular atosaíodh Tervin. Cuireann Clóscríobh é an t-ordú a leanann é ag leid an phána. Ní sheoltar aon Return leis; tá feidhm ag ceangail eochracha do bhlaoisce. Má ritear é is féidir leis token a chaitheamh. An t-ordú: {command}",
  "app.toast.heldCommand":
    "Osclaíodh “{title}” le hordú a d'fhéadfadh gníomhaire a thosú, mar sin níor thosaigh Tervin é uaidh féin. Cuireann Clóscríobh é ag leid an phána é. Ní sheoltar aon Return leis; tá feidhm ag ceangail eochracha do bhlaoisce. Má ritear é is féidir leis token a chaitheamh. An t-ordú: {command}",
  "app.notice.noThreadToInterrupt": "Níl aon Thread roghnaithe, mar sin níl babhta le hidirbhriseadh.",
  "app.notice.noPaneToClear": "Níl fócas ar aon phána, mar sin níl teirminéal le glanadh.",
  "app.notice.directoryGone": "Níl {gone} ann, mar sin thosaigh an bhlaosc seo i {root}.",
  "app.notice.noPaneWaiting": "Níl aon phána eile ag feitheamh leat.",
  "app.notice.nothingToArrange": "Níl rud ar bith le leagan amach: tá pána amháin sa chluaisín seo.",
  "app.notice.programNotification": "Clár i bpána: {text}",
  "app.notice.programNotificationEmpty": "Sheol clár i bpána fógra.",
  "app.notice.ctlActed": "Rinne {actor} {verb} trí rialú seachtrach.",
  "app.notice.ctlSplitRefused":
    "Níor osclaíodh pána: d'iarr {actor} {verb} i gcluaisín a leagann tmux amach. Scoilteann tmux an ceann sin.",
  "app.notice.ctlCloseRefused":
    "Níor dúnadh rud ar bith: d'iarr {actor} {verb}, agus thosaigh rud éigin ag rith nó d'athraigh an cluaisín tar éis do Tervin féachaint.",
  "app.notice.noPaneToSelect": "Níl fócas ar aon phána, mar sin níl teirminéal le roghnú ann.",
  "app.notice.noPaneForBlocks":
    "Níl fócas ar aon phána, mar sin níl teorainneacha orduithe le bogadh eatarthu.",
  "app.notice.noBlockBoundaries":
    "Níor taifeadadh aon teorainneacha orduithe sa phána seo go fóill, mar sin níl rud ar bith le bogadh eatarthu.",
  "menu.label": "Roghchlár an fheidhmchláir",
  "menu.title":
    "Tervin: an leagan seo, agus cá bhfuil a shocruithe, a mhéarchlár, a loga agus a dhoiciméadú.",
  "menu.heading": "Tervin",
  "menu.version": "Leagan {version}",
  "menu.newer": "Tá Tervin {latest} foilsithe",
  "menu.settings": "Socruithe",
  "menu.settings.title": "Osclaíonn sé Socruithe os cionn an dromchla a bhfuil tú air.",
  "menu.keyboard": "Aicearraí méarchláir",
  "menu.welcome": "Fáilte chuig Tervin",
  "welcome.title": "Fáilte chuig Tervin",
  "welcome.close": "Tuigim",
  "menu.keyboard.title": "Osclaíonn sé tagairt an mhéarchláir: gach ceangal, mar atá sé ceangailte anois.",
  "menu.log": "Loga dífhabhtaithe",
  "menu.log.title":
    "Osclaíonn sé Diagnóisic: na línte a choinnigh an fhuinneog seo sa chuimhne. Tá na himeachtaí iad féin ar diosca.",
  "menu.docs": "Doiciméadú",
  "menu.releases": "Nótaí eisiúna",
  "menu.issues": "Tuairiscigh fadhb",
  "menu.external.title": "Osclaíonn sé {url} i do bhrabhsálaí, nó san aip a roghnaigh tú dó.",
  "menu.external.none": "Níl osclóir sa leagan seo, mar sin ní féidir nasc a thabhairt do do bhrabhsálaí.",
  "inspector.label": "Iniúchóir comhthéacs",
  "inspector.noThread": "Gan Thread",
  "inspector.tierUnknown": "Sraith anaithnid",
  "inspector.pin.unpinHeld":
    "Lean an Thread faoi fhócas arís. Coinníonn an cheist a bogadh anseo an Thread seo i radharc go dtí go bhfreagraítear í.",
  "inspector.pin.unpin": "Lean an Thread faoi fhócas arís",
  "inspector.pin.pinHeld":
    "Coinnigh an Thread seo san iniúchóir tar éis an cheist a bogadh anseo a fhreagairt",
  "inspector.pin.pin": "Coinnigh an Thread seo san iniúchóir fad a bhogann an fócas",
  "inspector.pin.on": "Díphionnáil",
  "inspector.pin.off": "Pionnáil",
  "inspector.close": "Dún an t-iniúchóir",
  "inspector.close.label": "Dún",
  "inspector.risk": "riosca {level}",
  "inspector.observed": "breathnaithe",
  "inspector.observed.why":
    "Rangaigh agus thaifead Tervin an gníomh seo, agus is féidir leis an Thread iomlán a stopadh, ach má roghnaíonn tú Diúltaigh anseo ní choisctear an gníomh áirithe seo.",
  "inspector.deny": "Diúltaigh",
  "inspector.approve": "Faomh uair amháin",
  "inspector.acknowledge": "Admhaigh",
  "inspector.deciding": "Ag taifeadadh do chinnidh…",
  "inspector.allDecisions": "Gach cinneadh",
  "inspector.allDecisions.why": "An t-iarratas iomlán: ordú ineagarthóireachta agus na raonta níos leithne.",
  "inspector.activity": "Gníomhaíocht",
  "inspector.changedFiles": "Comhaid athraithe",
  "inspector.noGitStatus": "Níl stádas git ann.",
  "inspector.noChanges": "Níl athruithe gan tiomnú ann.",
  "inspector.openFile": "Oscail {path} i Review",
  "inspector.openDirectory": "Gach rud gan rianú faoi {path}, i Review",
  "inspector.moreFiles": "{n} eile i Review",
  "inspector.allFiles": "Gach comhad athraithe, lena diff",
  "inspector.state.waitingForPermission":
    "Ag feitheamh le cead. Níl iarratas ag Tervin don Thread seo, mar sin ní ceist í is féidir leis an bpainéal seo a thaispeáint.",
  "inspector.state.awaitingInput":
    "Chuir an gníomhaire ceist. Freagraítear í sa bhosca teachtaireachta ar dhromchla na nGníomhairí.",
  "inspector.state.reviewRequired":
    "Críochnaithe agus ag feitheamh le hathbhreithniú ar a raibh athraithe aige.",
  "inspector.state.completed": "Críochnaithe. Níl rud ar bith ag feitheamh leat.",
  "inspector.state.failed": "Theip air. Tá an chúis ar an amlíne ar dhromchla na nGníomhairí.",
  "inspector.state.interrupted": "Stoptha. Níl rud ar bith ag feitheamh leat.",
  "inspector.state.disconnected":
    "Níl Tervin ceangailte leis an seisiún seo a thuilleadh. Níl rud ar bith ag feitheamh leat.",
  "inspector.state.unknown": "Níor chuala Tervin ón Thread seo.",
  "inspector.state.idle": "Díomhaoin. Níl rud ar bith ag feitheamh leat.",
  "inspector.state.derived": "{label}. Níl rud ar bith ag feitheamh leat.",
  "inspector.block.label": "Block",
  "inspector.block.note": "Nóta",
  "inspector.block.clear": "Glan",
  "inspector.block.clear.why":
    "Stop ag taispeáint an Block seo. Téann an painéal ar ais go dtí an Thread faoi fhócas.",
  "inspector.block.output": "Aschur",
  "inspector.block.reading": "An réamhamharc stóráilte, fad a léitear an t-aschur iomlán.",
  "inspector.block.full": "An t-aschur iomlán, mar a stóráladh é nuair a chríochnaigh an t-ordú.",
  "inspector.block.unreadable":
    "Níorbh fhéidir an t-aschur iomlán a léamh: {reason}. Is é an réamhamharc stóráilte atá thuas.",
  "inspector.block.empty": "Níor tháirg an t-ordú seo aon aschur.",
  "workspace.label": "Comhadlann an tionscadail",
  "workspace.header.at": ".tervin/ i {root}",
  "workspace.header.reading": "Ag léamh .tervin/…",
  "workspace.close": "Dún",
  "workspace.truncated":
    "Stop an aimsiú ag a theorainn, mar sin is cuid é seo dá bhfuil istigh ann seachas an t-iomlán.",
  "workspace.member.workflow": "Sreabhadh oibre",
  "workspace.member.notebook": "Leabhar nótaí",
  "workspace.member.savedCommands": "Orduithe sábháilte",
  "workspace.member.layout": "Cumraíocht lainseála",
  "workspace.member.triggers": "Truicir",
  "workspace.member.sidecars": "Sidecars",
  "workspace.member.routing": "Rialacha ródaithe",
  "workspace.member.policy": "Rialacha do Tervin Rules",
  "workspace.policy.rules":
    "{n, plural, one {# riail} two {# riail} few {# riail} many {# riail} other {# riail}}",
  "settings.section.sidecars":
    "Cláir a iarrann .tervin/sidecars.toml an tionscadail seo ar Tervin iad a choinneáil ag rith.",
  "settings.section.extensions":
    "Pailéid, sreafaí oibre, orduithe sábháilte agus cláir a shuiteáil tú ó fhillteán nó ó sheoladh Git.",
  "extensions.about":
    "Is éard is breiseán ann ná fillteán comhad a chóipeálann Tervin agus a choinníonn duit, is cuma cén tionscadal atá oscailte. Is féidir le ceann clár a rith freisin, nach dtosaíonn ach nuair a bhrúnn tú Tosaigh. Is tusa a thosaíonn sreabhadh oibre ó cheann, agus téann gach céim trí Tervin Rules.",
  "extensions.heading.installed": "Suiteáilte",
  "extensions.heading.notUsed": "Ní úsáideann Tervin iad seo",
  "extensions.heading.add": "Cuir breiseán leis",
  "extensions.loading": "Ag léamh cé na breiseáin atá suiteáilte.",
  "extensions.none": "Níl aon bhreiseán suiteáilte.",
  "extensions.unread":
    "Níorbh fhéidir le Tervin a léamh cé na breiseáin atá suiteáilte, mar sin d'fhéadfadh liosta anseo a bheith ina sheanliosta.",
  "extensions.unread.again": "Léigh an liosta arís",
  "extensions.switch": "Úsáid {id}",
  "extensions.switchedOff": "Tá {id} múchta. Ní thairgtear ná ní thosaítear aon chuid de.",
  "extensions.stillNotUsed": "Níl {id} in úsáid. {why}",
  "extensions.busy":
    "Tá Tervin fós ag déanamh a bhrúigh tú roimhe seo. Brúigh arís nuair a bheidh sé déanta.",
  "extensions.switchedOn": "Tá {id} ar siúl. Níor tosaíodh rud ar bith.",
  "extensions.pick": "Suiteáil ó fhillteán",
  "extensions.git.address": "Seoladh Git",
  "extensions.git.revision": "Tiomantas, brainse nó clib",
  "extensions.git.pick": "Suiteáil ó sheoladh Git",
  "extensions.git.about":
    "Ní théann Tervin i dteagmháil leis an seoladh sin ach nuair a bhrúnn tú an cnaipe. Ní sheolann sé aon síniú isteach. I gcás seoladh github.com fiafraíonn sé freisin de api.github.com faoi uimhir an stóir, de réir a úinéara agus a ainm, ionas gur féidir le seiceáil níos déanaí a insint nuair is le stór eile an t-ainm. Ní lorgaíonn sé tiomantas níos nuaí go dtí go mbrúnn tú Seiceáil le haghaidh nuashonraithe.",
  "extensions.git.reading": "Ag léamh {address}",
  "extensions.fromUnknown": "Níl aon taifead ag Tervin ar cá as na comhaid seo.",
  "extensions.fromSource": "Suiteáilte ó {source}, {when}.",
  "extensions.update.check": "Seiceáil le haghaidh nuashonraithe",
  "extensions.update.check.label": "Seiceáil le haghaidh nuashonraithe ar {id}",
  "extensions.update.revision": "Tiomantas, brainse nó clib {id}",
  "extensions.update.none":
    "{id}: níl difríocht in aon chomhad. Is iad na comhaid ag {source} na cinn atá agat.",
  "extensions.update.title": "Nuashonraigh {id} ó {was} go {now}?",
  "extensions.update.take": "Nuashonraigh",
  "extensions.update.leave": "Fág mar atá",
  "extensions.update.until":
    "Fanann leagan {version} suiteáilte go dtí go mbrúnn tú Nuashonraigh. Coinníonn Tervin é ansin, ionas gur féidir leat dul ar ais chuige.",
  "extensions.update.untilSame":
    "Fanann leagan {version} suiteáilte go dtí go mbrúnn tú Nuashonraigh. Is iad na comhaid chéanna iad, mar sin athraíonn sé sin an áit a deir Tervin as a bhfuil siad agus ní choinníonn sé rud ar bith le dul ar ais chuige.",
  "extensions.update.untilProgram":
    "Fágtar a chlár mar atá go dtí sin. Stopann Nuashonraigh ar dtús é, agus ní thosaíonn sé rud ar bith.",
  "extensions.update.anotherRepository":
    "Is stór eile é seo seachas an ceann ar shuiteáil tú uaidh. Ba é {was} uimhir GitHub dó agus is é {now} anois é, mar sin caith leis mar fhoilsitheoir nua: léigh gach rud ann mar a léifeá an chéad uair é.",
  "extensions.update.elsewhere":
    "Ní ón áit chéanna leis na comhaid shuiteáilte iad na comhaid seo. Tháinig siad sin ó {source}. Caith leis seo mar fhoilsitheoir nua: léigh gach rud ann mar a léifeá an chéad uair é.",
  "extensions.update.sameRepository": "Is é {now} uimhir GitHub don stór fós.",
  "extensions.update.notKnown": "Ní fios an é an foilsitheoir céanna é seo fós.",
  "extensions.update.wider": "Shroichfeadh sé níos mó ná an leagan atá agat:",
  "extensions.update.asks": "Iarrann sé go nua ar Tervin:",
  "extensions.update.off": "Mhúch tú é seo roimhe, agus fanann sé múchta.",
  "extensions.update.dropped": "Ní iarrann sé a thuilleadh:",
  "extensions.update.program.new": "Ní raibh aon chlár ag leagan {version}. Ritheann an ceann seo clár:",
  "extensions.update.program.gone": "Ní ritheann sé clár a thuilleadh. Ba é seo a ordú:",
  "extensions.update.program.was": "D'athraigh a ordú. Ba é:",
  "extensions.update.program.now": "Bheadh sé:",
  "extensions.update.nothingNew": "Ní iarrann sé rud ar bith nua ar Tervin, agus is é an t-ordú céanna aige.",
  "extensions.update.noFile": "Níl difríocht in aon chomhad ó leagan {version}.",
  "extensions.update.files":
    "{n, plural, one {Tá # chomhad éagsúil} two {Tá # chomhad éagsúil} few {Tá # chomhad éagsúil} many {Tá # gcomhad éagsúil} other {Tá # comhad éagsúil}} ó leagan {version}.",
  "extensions.update.everything": "Gach rud i leagan {version}",
  "extensions.update.differs": "A bhfuil difriúil ó leagan {version}",
  "extensions.update.added": "Comhad nua.",
  "extensions.update.gone": "Bainte.",
  "extensions.update.madeExecutable": "Is féidir é a rith mar chlár anois.",
  "extensions.update.notExecutable": "Ní féidir é a rith mar chlár a thuilleadh.",
  "extensions.update.sameBytes": "Is é an t-ábhar céanna ann.",
  "extensions.update.notText": "Ní téacs é, mar sin ní féidir le Tervin a thaispeáint cad a d'athraigh ann.",
  "extensions.update.tooLong":
    "Ní thaispeántar: tá an difríocht seo níos mó ná mar a tharraingíonn Tervin ar aon leathanach amháin.",
  "extensions.update.notCompared": "Ní thaispeántar: níorbh fhéidir le Tervin a théacs a chur i gcomparáid.",
  "extensions.update.failed": "Níorbh fhéidir le Tervin téacs na gcomhad a chur i gcomparáid. {why}",
  "extensions.update.hash.was": "SHA-256 roimhe: {hash}",
  "extensions.update.hash.now": "SHA-256 anois: {hash}",
  "extensions.previous":
    "Coinníonn Tervin an leagan roimh an gceann seo, {version}, ó {source}. SHA-256 {digest}.",
  "extensions.previous.back": "Téigh ar ais go {version}",
  "extensions.previous.back.label": "Téigh ar ais go leagan {version} de {id}",
  "extensions.previous.done": "Tá {id} ar {version} arís. Níor tosaíodh rud ar bith.",
  "extensions.source.git": "{address} ag tiomantas {commit}",
  "extensions.source.folder": "an fillteán {folder}",
  "extensions.source.unknown": "áit nach bhfuil aon taifead ag Tervin uirthi",
  "extensions.dataOnly": "Sonraí amháin",
  "extensions.runsProgram": "Ritheann sé clár",
  "extensions.kindUnknown": "Ní fios an ritheann sé clár",
  "extensions.program.warning":
    "Ritheann sé clár mar thusa. Ní stopann Tervin a ndéanann an clár sin uaidh féin.",
  "extensions.program.confined":
    "Coinníonn macOS an clár seo ó do chomhaid agus ón líonra. Sheiceáil Tervin é sin ar an Mac seo nuair a thosaigh sé. Is féidir leis an gclár a fhillteán féin a léamh agus fillteáin macOS, Xcode agus Homebrew, agus scríobh chuig fillteán dá chuid féin.",
  "extensions.program.confined.network":
    "Is féidir leis an líonra a úsáid, freastalaithe ar an Mac seo san áireamh. Coinníonn macOS ó do chomhaid é.",
  "extensions.program.confined.unchecked":
    "Ritheann sé clár atá le coinneáil ó do chomhaid agus ón líonra ag macOS. Seiceálann Tervin é sin ar an Mac seo sula dtosaíonn sé an clár, agus ní thosaíonn sé é má theipeann ar an tseiceáil.",
  "extensions.program.confined.network.unchecked":
    "Ritheann sé clár ar féidir leis an líonra a úsáid, freastalaithe ar an Mac seo san áireamh, agus atá le coinneáil ó do chomhaid ag macOS. Seiceálann Tervin é sin ar an Mac seo sula dtosaíonn sé an clár, agus ní thosaíonn sé é má theipeann ar an tseiceáil.",
  "extensions.program.network.asked":
    "Iarrann sé an líonra a úsáid, freastalaithe ar an Mac seo san áireamh.",
  "extensions.program.starts":
    "Ní thosaíonn suiteáil é. Tosaíonn tú anseo i Socruithe é, agus déanann Tervin Rules cinneadh ar an ordú seo gach uair. Stopann baint an bhreiseáin é, ach níl a fhios ag Tervin cad a scríobh sé in áit eile.",
  "extensions.program.asks": "Cad a d'fhéadfadh sé a iarraidh ar Tervin:",
  "extensions.program.asksNothing": "Ní iarrann sé rud ar bith ar Tervin.",
  "extensions.program.switches":
    "Cad a d'fhéadfadh sé a iarraidh ar Tervin. Diúltaítear do cheann a mhúchann tú ón gcéad ghlao eile. Ní athraíonn lasc a ndéanann an clár uaidh féin.",
  "extensions.program.switch": "{ask}, do {id}",
  "extensions.program.reason": "Cúis an údair:",
  "extensions.program.start.label": "Tosaigh clár {id}",
  "extensions.program.stop.label": "Stop clár {id}",
  "extensions.program.log.label": "Loga {id}",
  "extensions.program.loading": "Ag léamh cá seasann a chlár.",
  "extensions.program.unread": "Níorbh fhéidir le Tervin a léamh cá seasann a chlár: {why}",
  "extensions.executable": "Is féidir é a rith mar chlár",
  "extensions.summary":
    "{palettes, plural, one {# phailéad} two {# phailéad} few {# phailéad} many {# bpailéad} other {# pailéad}}, {workflows, plural, one {# sreabhadh oibre} two {# shreabhadh oibre} few {# shreabhadh oibre} many {# sreabhadh oibre} other {# sreabhadh oibre}}, {commands, plural, one {# ordú sábháilte} two {# ordú sábháilte} few {# ordú sábháilte} many {# n-ordú sábháilte} other {# ordú sábháilte}}.",
  "extensions.notUsed": "Níl sé in úsáid.",
  "extensions.again": "Léigh a chomhaid",
  "extensions.again.label": "Léigh comhaid {id} arís",
  "extensions.remove": "Bain",
  "extensions.remove.label": "Bain {id}",
  "extensions.installed": "Suiteáladh {id}.",
  "extensions.removed":
    "Baineadh {id}. Scrios Tervin a chóip, an leagan níos sine má choinnigh sé ceann, agus aon fhillteán príobháideach a rinne sé dó, agus níor scrios sé aon rud eile.",
  "extensions.bytes":
    "{n, plural, one {# bheart} two {# bheart} few {# bheart} many {# mbeart} other {# beart}}",
  "extensions.adds.manifest": "Ainmníonn sé an breiseán.",
  "extensions.adds.program": "An clár a ritheann sé.",
  "extensions.adds.palette": "Pailéad teirminéil:",
  "extensions.adds.workflow":
    "{n, plural, one {Sreabhadh oibre le # ordú:} two {Sreabhadh oibre le # ordú:} few {Sreabhadh oibre le # ordú:} many {Sreabhadh oibre le # n-ordú:} other {Sreabhadh oibre le # ordú:}}",
  "extensions.adds.commands":
    "{n, plural, one {# ordú sábháilte.} two {# ordú sábháilte.} few {# ordú sábháilte.} many {# n-ordú sábháilte.} other {# ordú sábháilte.}}",
  "extensions.adds.nothing": "Ní chuireann sé rud ar bith leis. Cóipeáiltear é leis an gcuid eile.",
  "extensions.sheet.title": "Suiteáil {id} {version}?",
  "extensions.sheet.adds": "Cad a chuireann sé leis",
  "extensions.sheet.program": "A chlár",
  "extensions.sheet.noProgram": "Ní ainmníonn a fhorógra aon chlár.",
  "extensions.sheet.files": "A chomhaid",
  "extensions.sheet.off": "Mhúch tú {id}. Fanann sé múchta go dtí go gcuireann tú ar siúl é.",
  "extensions.file.hash": "SHA-256 {hash}",
  "extensions.sheet.what":
    "{n, plural, one {Is é seo an # chomhad} two {Is iad seo an # chomhad} few {Is iad seo na # chomhad} many {Is iad seo na # gcomhad} other {Is iad seo na # comhad}} ar fad san fhillteán. Cóipeálann Tervin iad, agus níl siad athbhreithnithe ag aon duine duit. Má athraíonn ceann de na cóipeanna níos déanaí, stopann Tervin d'úsáid an bhreiseáin agus fiafraíonn sé díot arís.",
  "extensions.sheet.from": "Ó {address} ag tiomantas {commit}.",
  "extensions.sheet.whatGit":
    "{n, plural, one {Is é seo an # chomhad} two {Is iad seo an # chomhad} few {Is iad seo na # chomhad} many {Is iad seo na # gcomhad} other {Is iad seo na # comhad}} ar fad ag an tiomantas sin. Cóipeálann Tervin iad, agus níl siad athbhreithnithe ag aon duine duit. Má athraíonn ceann de na cóipeanna níos déanaí, stopann Tervin d'úsáid an bhreiseáin agus fiafraíonn sé díot arís.",
  "extensions.sheet.replaces":
    "Tá {id} agat cheana, agus níl an chóip sin in úsáid, mar sin ní chuireann Tervin na comhaid seo i gcomparáid léi. Cuireann suiteáil an ceann seo ina háit.",
  "extensions.sheet.digest":
    "SHA-256 thar gach ainm, gach beart agus cé na comhaid is féidir a rith: {digest}",
  "extensions.sheet.install": "Suiteáil",
  "extensions.sheet.cancel": "Cealaigh",
  "extensions.sheet.listed":
    "Liostaithe ag an gcatalóg ag {address}. Tagann na comhaid le haiseanna na catalóige. Níl an cód athbhreithnithe ag aon duine duit.",
  "extensions.revoked":
    "Chúlghair an chatalóg ag {by} na comhaid seo, mar a léigh Tervin í ar {when}. An chúis a thugann sí:",
  "extensions.revoked.on": "Chuir tú ar siúl arís é.",
  "extensions.turnOn": "Cuir ar siúl arís",
  "extensions.turnOn.label": "Cuir {id} ar siúl arís",
  "extensions.turnedOn":
    "Cuireadh {id} ar siúl arís. Múchann cúis nua ó chatalóg arís é. Níor tosaíodh a chlár, má tá ceann aige.",
  "catalogues.title": "Catalóga",
  "catalogues.about":
    "Is éard is catalóg ann ná liosta sínithe breiseán a choinníonn duine i stór Git poiblí. Ní thagann ceann ar bith le Tervin. Ní théann sé i dteagmháil le seoladh ach nuair a bhrúnn tú cnaipe anseo, mar sin ní shroicheann a gcúlghaireann catalóg tú ach nuair a léann tú arís í.",
  "catalogues.loading": "Ag léamh cé na catalóga a chuir tú leis.",
  "catalogues.none": "Níl aon chatalóg liostaithe.",
  "catalogues.unread": "Níorbh fhéidir le Tervin a léamh cé na catalóga a chuir tú leis.",
  "catalogues.address": "Seoladh na catalóige",
  "catalogues.look": "Léigh catalóg chun í a chur leis",
  "catalogues.read": "Léigh arís",
  "catalogues.read.label": "Léigh {address} arís",
  "catalogues.read.when":
    "Léite go deireanach ar {when}. Is é {number} uimhir a liosta, le {n, plural, one {# bhreiseán} two {# bhreiseán} few {# bhreiseán} many {# mbreiseán} other {# breiseán}}.",
  "catalogues.stopped": "Stopadh an léamh ar {when}, agus coinnítear a léadh roimhe.",
  "catalogues.key": "Sínithe le {key}",
  "catalogues.search": "Cuardaigh ainmneacha agus cur síos",
  "catalogues.listed":
    "Ní hionann liostaithe agus athbhreithnithe: deir catalóg cá bhfuil comhaid breiseáin, agus níl an cód athbhreithnithe ag aon duine duit. Ní deir an liosta cad a ritheann clár; deir an leathanach a fheiceann tú roimh shuiteáil é.",
  "catalogues.found":
    "{n, plural, one {# bhreiseán.} two {# bhreiseán.} few {# bhreiseán.} many {# mbreiseán.} other {# breiseán.}}",
  "catalogues.found.first": "Tarraingítear an chéad {n}.",
  "catalogues.more": "Tarraing {n} eile",
  "catalogues.entry.from": "Ó {repository}, liostaithe ag {address}",
  "catalogues.install": "Suiteáil",
  "catalogues.install.label": "Suiteáil {id} {version} ó {address}",
  "catalogues.sheet.title": "Cuir an chatalóg seo leis?",
  "catalogues.sheet.key": "Tá an liosta sínithe leis an eochair a bhfuil an méarlorg seo uirthi:",
  "catalogues.sheet.means":
    "Cuir i gcomparáid é leis an gceann a fhoilsíonn a cothaitheoir in áit eile. Níl a fhios ag Tervin cé leis an eochair. As seo amach stopann sé léamh a aimsíonn eochair eile.",
  "catalogues.sheet.lists":
    "Is é {number} uimhir an liosta, le {n, plural, one {# bhreiseán} two {# bhreiseán} few {# bhreiseán} many {# mbreiseán} other {# breiseán}}.",
  "catalogues.sheet.add": "Cuir leis",
  "extensions.from": "ó {id}",
  "extensions.planChanged":
    "D'athraigh comhaid {id} tar éis na línte seo a liostú. Níor ritheadh rud ar bith. Is iad seo a línte anois.",
  "extensions.notice": "Níl an breiseán {id} in úsáid. {why} Tá sé ag Socruithe, Casta, Breiseáin.",
  "sidecars.unread": "Níorbh fhéidir le Tervin sidecars an tionscadail seo a léamh: {why}",
  "sidecars.none": "Ní fhógraíonn {project} aon sidecar.",
  "sidecars.held": "D'fhiafraigh Tervin Rules faoi {name} a thosú. Freagair ar an mbileog faofa é.",
  "sidecars.cwd": "Ritheann sé i {cwd}",
  "sidecars.file": "{path}, comhad sa stór seo, SHA-256 {sha}…",
  "sidecars.start": "Tosaigh",
  "sidecars.stop": "Stop",
  "sidecars.log": "Loga",
  "sidecars.log.whose": "Focail {name} féin, mar a chlóbhuail sé iad:",
  "sidecars.log.none": "Níor thosaigh Tervin é.",
  "contributions.title": "Ó sidecars",
  "contributions.none": "Níor chuir aon sidecar rud ar bith leis.",
  "contributions.from": "Ó sidecar {name}",
  "contributions.badge": "Ó sidecar {name}, faoi {target}",
  "contributions.extension.title": "A thaispeánann sé",
  "contributions.extension.from": "Ón mbreiseán {name}",
  "contributions.extension.badge": "Ón mbreiseán {name}, faoi {target}",
  "contributions.said": "{from}: {text}",
  "contributions.said.warn": "{from}, mar rabhadh: {text}",
  "contributions.more": "{n} eile i Socruithe, Sidecars",
  "contributions.answer": "Freagair ceist {name}: {title}",
  "form.asks": "Fiafraíonn {name}",
  "form.no_password": "Ná clóscríobh focal faire anseo. Téann sé seo chuig {name}.",
  "form.send": "Seol chuig {name}",
  "form.decline": "Diúltaigh",
  "form.choose": "Gan roghnú",
  "form.required": "Teastaíonn freagra ar {label} sular féidir é seo a sheoladh.",
  "form.requiredMark": "(teastaíonn freagra)",
  "form.whole": "Glacann {label} slánuimhir.",
  "form.number": "Glacann {label} uimhir.",
  "workspace.entry.panes":
    " · {n, plural, one {# phána} two {# phána} few {# phána} many {# bpána} other {# pána}}",
  "workspace.tag.notRunning": "gan rith",
  "workspace.tag.notRunning.why": "Níl an truicear seo ag rith, mar sin ní mheaitseálann sé rud ar bith.",
  "workspace.tag.offInFile": "múchta sa chomhad",
  "workspace.tag.offInFile.why":
    "Mhúch an comhad tiomnaithe an truicear seo. Ní mheaitseálann sé rud ar bith.",
  "workspace.tag.outputAttached": "aschur ceangailte",
  "workspace.tag.outputAttached.why":
    "Iarrann an truicear seo go seolfaí aschur an ordaithe inar mheaitseáil sé leis an leid sin.",
  "workspace.tag.noOutputAttached": "gan aschur ceangailte",
  "workspace.tag.noOutputAttached.why":
    "Níor iarr sé aschur an ordaithe mheaitseáilte a cheangal, agus ní dhéanann an gníomh sin rud ar bith gan é.",
  "workspace.tag.enabled": "cumasaithe",
  "workspace.tag.enabled.why": "Clúdaithe ag an bhfreagra atá taifeadta thíos.",
  "workspace.tag.notEnabled": "gan chumasú",
  "workspace.tag.notEnabled.why":
    "Fuair Tervin é seo agus níor dúradh leis go bhféadfar é a úsáid. Meaitseálann an truicear fós; ní tharlaíonn an gníomh seo.",
  "workspace.tag.found": "aimsithe · gan chumasú",
  "workspace.tag.found.why": "Fuair Tervin an comhad seo agus níor dúradh leis go bhféadfar é a úsáid.",
  "workspace.tag.matchingNow": "ag meaitseáil anois",
  "workspace.tag.matchingNow.why":
    "Tiomsaíodh é ag oscailt an tionscadail agus tá sé ag meaitseáil aschur an tionscadail seo. Is gníomh ar ghníomh a chinneann an freagra thíos.",
  "workspace.tag.unreadable": "níorbh fhéidir a léamh",
  "workspace.tag.unreadable.why":
    "Níorbh fhéidir le Tervin an comhad seo a léamh, mar sin níl rud ar bith anseo le cumasú.",
  "workspace.action.runs": "Ritheann",
  "workspace.action.startsThread": "Tosaíonn Thread",
  "workspace.action.highlight": "Marcálann an líne",
  "workspace.action.notify": "Deir é",
  "workspace.action.capture": "Breacann ar an Block é",
  "workspace.active.highlight":
    "Ní dhéantar: ní mharcálann rud ar bith sa leagan seo líne laistigh de phána. Is é an marc a fhágann meaitseáil an nóta ar a Block.",
  "workspace.active.notify":
    "Gníomhach cheana: líne amháin i do ráille fógraí le hainm an truiceir seo ón gcomhad seo. Ní ritheann sé rud ar bith agus ní sheolann sé rud ar bith.",
  "workspace.active.capture":
    "Gníomhach cheana: ní ritheann sé seo rud ar bith agus ní sheolann sé rud ar bith.",
  "workspace.reach.notebook.prose": "Prós amháin: níl aon chealla orduithe sa leabhar nótaí seo.",
  "workspace.reach.notebook.cells": "Cealla orduithe, a ritear ceann ar cheann ón bpainéal Leabhair nótaí.",
  "workspace.reach.savedCommands":
    "Liostaithe anseo, agus níor glacadh leo: ní thairgeann Orduithe sábháilte ach na cinn a shábháil tú ar an meaisín seo. Ní chuireann cumasú iad seo leis.",
  "workspace.reach.layout":
    "Ní osclaítear é ach ón áit seo, trí Review: liostaíonn sé comhadlann agus ordú gach pána, agus caitheann sé amach aon rud a ainmníonn an comhad le rith, sula n-osclaítear rud ar bith, agus ní osclaítear rud ar bith go dtí go mbrúnn tú Oscail ansin. Teastaíonn an chomhadlann seo a bheith cumasaithe chun é a léamh. Ní thairgeann Naisc → Cumraíochtaí lainseála ach na cinn atá stóráilte ar an meaisín seo.",
  "workspace.layout.review": "Review",
  "workspace.reach.sidecars":
    "Cláir a iarrann an tionscadal seo ar Tervin iad a choinneáil ag rith. Ní thosaíonn cumasú aon cheann acu: ní thosaíonn gach ceann ach nuair a bhrúnn tú Tosaigh i Socruithe, Casta, Sidecars, agus rialú seachtrach ar siúl, agus téann a líne ordaithe chuig Tervin Rules fós. Is leis an sidecar féin a seolann sé thar an líonra, agus ní fhaireann Tervin air.",
  "workspace.reach.routing":
    "Rialacha a mholann cén gníomhaire a dtéann Task chuige. Ligeann cumasú do na rialacha atá ar siúl an gníomhaire a roghnú chun tosaigh ar do chuidse, as measc do phróifílí féin; ainmníonn riail runtime agus ní ainmníonn sí rud ar bith eile, agus ní ritheann sí rud ar bith.",
  "workspace.reach.policy":
    "Ní chlúdaíonn cumasú na comhadlainne seo é. Deir Socruithe, Faomhadh cé na rialacha seo atá i bhfeidhm, agus is ansin a fhaomhtar riail a cheadaíonn.",
  "workspace.reach.policy.allows":
    "{n, plural, one {Ceadaíonn # cheann acu, agus níl sé} two {Ceadaíonn # cheann acu, agus níl siad} few {Ceadaíonn # cheann acu, agus níl siad} many {Ceadaíonn # gcinn acu, agus níl siad} other {Ceadaíonn # ceann acu, agus níl siad}} i bhfeidhm ach amháin fad atá bearta beachta an chomhaid seo faofa agat ansin.",
  "workspace.routing.keywords": "nuair a deir an Task",
  "workspace.routing.categories": "nó don chatagóir",
  "workspace.routing.off.why": "Mhúch an comhad tiomnaithe an riail seo. Ní roghnaíonn sí rud ar bith.",
  "workspace.routing.always": "choíche uaithi féin: gan eochairfhocal ná catagóir",
  "workspace.decision.rules":
    "{lines} agus {n, plural, one {# riail ródaithe} two {# riail ródaithe} few {# riail ródaithe} many {# riail ródaithe} other {# riail ródaithe}}",
  "workspace.reach.triggers":
    "Tá siad seo ag meaitseáil aschur an tionscadail seo anois. Ní chlúdaíonn cumasú ach an dá ghníomh a fhágann an pána: ordú a rith, agus Thread a thosú le haschur an ordaithe mheaitseáilte ceangailte. Téann ordú a ritheann truicear chuig Tervin Rules fós, cosúil le ceann a chlóscríobh tú.",
  "workspace.stale":
    "D'athraigh na comhaid seo ó chumasaigh tú iad ar {when}, mar sin ní chlúdaíonn an freagra sin a bhfuil thuas a thuilleadh. Ní ritheann ná ní thosaíonn rud ar bith uaidh seo go dtí go léitear arís é.",
  "workspace.stale.matching":
    " Tá a {n, plural, one {# thruicear} two {# thruicear} few {# thruicear} many {# dtruicear} other {# truicear}} fós ag meaitseáil aschur an tionscadail seo, rud nach ritheann rud ar bith.",
  "workspace.unattended.lead": "A dtosaíonn cumasú gan tusa: ",
  "workspace.unattended.runs":
    "{n, plural, one {# ordú} two {# ordú} few {# ordú} many {# n-ordú} other {# ordú}} a ritheann truicear anseo",
  "workspace.unattended.threads":
    "{n, plural, one {# Thread} two {# Thread} few {# Thread} many {# Thread} other {# Thread}} a thosaíonn truicear anseo",
  "workspace.unattended.and": ", agus ",
  "workspace.unattended.rules":
    ". Scaoileann truicear nuair a mheaitseálann patrún aschur an tionscadail seo, gan aon duine i láthair. Cuirtear ordú a ritheann sé faoi bhráid Tervin Rules mar aon ordú eile: stopann siad a n-ainmníonn riail agus a ndeir an rangaitheoir go bhfuil riosca leis, agus ceadaíonn siad an chuid eile gan fiafraí.",
  "workspace.unattended.output":
    " Seolann Thread a iarrann freisin aschur an ordaithe mheaitseáilte a cheangal an t-aschur sin chuig cibé gníomhaire a ritheann é; sin an t-aon rud sa chomhadlann seo a fhágann an meaisín seo.",
  "workspace.decision.lines":
    "{n, plural, one {an # líne ordaithe seo} two {an # líne ordaithe seo} few {na # líne ordaithe seo} many {na # líne ordaithe seo} other {na # líne ordaithe seo}}",
  "workspace.decision.above": "a bhfuil thuas",
  "workspace.decision.notPolicy": "{lines}, ní policy.yaml",
  "workspace.decision.given":
    "Cumasaithe ar {when}, do {lines} go beacht. Fiafraítear arís má athraítear aon cheann acu.",
  "workspace.decision.pending":
    "Taifeadann cumasú gur léigh tú {lines}. Is de láimh a thosaítear sreabhadh oibre, cill leabhair nótaí agus cumraíocht lainseála fós, agus téann gach céim de cheann chuig Tervin Rules; má athraítear aon cheann de na comhaid seo fiafraítear arís seachas an freagra seo a fháil le hoidhreacht.",
  "workspace.decision.withdraw": "Tarraing siar",
  "workspace.decision.enable": "Cumasaigh don tionscadal seo",
  "keymap.scope.global": "I ngach áit",
  "keymap.scope.global.hint":
    "I bhfeidhm cibé áit a bhfuil an méarchlár, istigh i bpána san áireamh. Ní shroicheann teaglaim anseo an teirminéal choíche.",
  "keymap.scope.terminal": "I bpána teirminéil",
  "keymap.scope.terminal.hint":
    "Meaitseáiltear roimh na ceangail dhomhanda iad fad atá an fócas ar phána, mar sin folaíonn ceangal anseo ceann domhanda den chruth céanna seachas teacht salach air.",
  "keymap.scope.overlay": "Fad atá forleagan oscailte",
  "keymap.scope.overlay.hint":
    "An pailéad, an cuardach, Socruithe agus an chuid eile. Tá an méarchlár acu seo cheana, mar sin is ceangal é Escape anseo agus ní ceangal é litir lom fós.",
  "keymap.scope.composer": "I mbosca teachtaireachta gníomhaire",
  "keymap.scope.composer.hint": "An bosca leide ar dhromchla na nGníomhairí.",
  "keymap.scope.approval": "I bpána a bhfuil faomhadh tarraingthe ann",
  "keymap.scope.approval.hint":
    "Pána a bhfuil a ghníomhaire ag feitheamh ar iarratas ar féidir le Tervin é a stopadh fós. Oibríonn eochracha an teirminéil anseo freisin. Níl ach diúltú ceangailte: teastaíonn brú ar an gcárta chun ceadú.",
  "keymap.none.searchNext":
    "Ní sheolann rud ar bith é. Níl céimniú trí mheaitseálacha ann ach laistigh den fhorleagan cuardaigh, ar Enter agus ⇧Enter.",
  "keymap.none.searchPrev":
    "Ní sheolann rud ar bith é. Céimníonn ⇧Enter siar laistigh den fhorleagan cuardaigh.",
  "keymap.none.agentMode":
    "Ní sheolann rud ar bith é, agus níl mód gníomhaire le timthriall tríd: ritheann Thread faoi phróifíl gníomhaire, a osclaíonn ⇧⌘P.",
  "keymap.component.composerSend":
    "Is é bosca teachtaireachta an Thread féin a láimhseálann é; má athcheanglaítear anseo é ní bhogann sé é. Seolann ⌘⏎ agus ⌃⏎ araon.",
  "keymap.component.agentInterrupt":
    "Is é bosca teachtaireachta an Thread féin a láimhseálann é; má athcheanglaítear anseo é ní bhogann sé é. Ní idirbhriseann Escape an babhta ach sa mhód dúchasach eagarthóireachta leide, agus ní ach nuair a deir an runtime gur féidir babhta a idirbhriseadh; i móid vim agus emacs déanann ⌘. é.",
  "keymap.component.composerRoute":
    "Is é bosca teachtaireachta an Thread féin a láimhseálann é; má athcheanglaítear anseo é ní bhogann sé é. Iompaíonn ⌘I agus ⌃I araon an bealach, agus is í an lasc chéanna an rialtán Gníomhaire | Teirminéal ar an mbosca teachtaireachta le cliceáil.",
  "keymap.sendText.empty": "Níl rud ar bith le seoladh. Scríobh an téacs, éaluithe san áireamh.",
  "keymap.sendText.controlChar":
    "Tá carachtar rialaithe litriúil sa téacs, nach féidir le lipéad an cheangail a thaispeáint. Scríobh é mar \\r, \\n, \\t nó \\xHH ina ionad.",
  "keymap.tabGoto.hint": "Suíomh an chluaisín ar an stiall, comhairthe ó 1.",
  "keymap.tabGoto.refusal": "Is suíomh cluaisín é an argóint: slánuimhir, comhairthe ó 1.",
  "keymap.hotkey.modifierOnly": "Is mionathraitheoir é sin leis féin, arb é tús teaglama é agus ní teaglaim.",
  "keymap.hotkey.noModifier":
    "Coinníonn an córas oibriúcháin eochair theo dhomhanda gan mhionathraitheoir do gach feidhmchlár, mar sin ní shroichfeadh an eochair cibé áit a bhfuil tú ag clóscríobh a thuilleadh. {advice}",
  "keymap.hotkey.unnameable":
    "Ní féidir le Tervin an eochair sin a ainmniú don chóras oibriúcháin. Úsáid litir, digit, eochair feidhme, saighead nó eochair phoncaíochta.",
  "keymap.advice.apple": "Cuir Command, Control nó Option leis.",
  "keymap.advice.other": "Cuir Control nó Alt leis.",
  "keymap.terminal.tab": "Comhlánaíonn Tab focal i zsh agus fish.",
  "keymap.terminal.escape": "Is eochairbhrú é Escape a bhfuil vim agus readline ag brath air.",
  "keymap.terminal.enter": "Ritheann Enter an t-ordú.",
  "keymap.terminal.backspace": "Cuireann Backspace an líne ordaithe in eagar.",
  "disclosure.note.guided": "Abairt shimplí amháin faoi ordú, agus gan an dara ceann.",
  "disclosure.note.standard": "An réamhshocrú. Mínithe san áit a bhfuil ceann le tabhairt ag dromchla.",
  "disclosure.note.expert":
    "Gan téacs mínitheach, agus gan deimhniú ar bith nach mbaineann le sábháilteacht. Fanann deimhnithe sábháilteachta: ní bhaineann aon leibhéal i Tervin ceann.",
  "disclosure.readsToday":
    "Léann dromchla amháin an leibhéal: i Guided, iompraíonn Block abairt amháin faoin ordú nuair atá ceann ag rangaitheoir Tervin, agus gan ceann nuair nach bhfuil. Ní athraíonn rud ar bith eile go fóill. Ní bhaineann Expert téacs ar bith, agus ní bhaineann aon leibhéal deimhniú sábháilteachta.",
  "ledger.unread":
    "Níorbh fhéidir an ledger a léamh: níorbh fhéidir leis an bhfuinneog seo fiafraí, rud nach ndeir rud ar bith faoina ritheadh. {detail}",
  "ledger.reading": "Ag léamh an ledger…",
  "ledger.actor.you": "Tusa, ag leid ar an meaisín seo.",
  "ledger.actor.agent": "Babhta gníomhaire. {id} a thug an runtime air féin.",
  "ledger.actor.trigger": "Truicear a chumraigh tú, darb ainm {name}.",
  "ledger.actor.external":
    "Rud éigin lasmuigh de Tervin a thug {tool} air féin. Ní féidir le soicéad a chruthú cé a cheangail leis.",
  "ledger.actor.sidecar":
    "An sidecar {name} ó .tervin/ an tionscadail seo, a thosaigh Tervin: bhí an nonce a thug Tervin dó leis an iarratas. Bheadh an nonce céanna ag próiseas atá ag rith mar thusa a léigh timpeallacht an sidecar.",
  "ledger.actor.extension":
    "Clár an bhreiseáin {id}, a d'iarr tú a thosú. Chinn Tervin Rules é sin, agus ní stopann Tervin a ndéanann an clár uaidh féin.",
  "ledger.actor.unresolved":
    "Níorbh fhéidir le Tervin a insint cé a rith é seo. Rith sé i bpána a osclaíodh do Thread, agus níor meaitseáladh aon seoladh a chonaic Tervin leis.",
  "ledger.actor.unreadable":
    "Gníomhaí nach féidir leis an leagan seo a léamh. Ní fios anseo cé a rith é seo.",
  "ledger.gate.unreadable":
    "Geata nach féidir leis an leagan seo a léamh. Ní deir rud ar bith anseo an bhféadfadh sé é seo a stopadh.",
  "ledger.gate.held": "Choinnigh Tervin é seo sular ritheadh é agus d'fhan sé le freagra.",
  "ledger.gate.observed":
    "Chonaic Tervin é seo agus níorbh fhéidir leis é a stopadh. Tá sé taifeadta, ní faofa.",
  "ledger.gate.ungated":
    "Níor fhiafraigh aon riail faoin gceann seo, mar sin níor choinnigh rud ar bith é. Ní hionann sin agus é a cheadú.",
  "ledger.column.stoppable":
    "Ar choinnigh Tervin é seo sular ritheadh é, nó nár fhéach sé ach air ag dul thart.",
  "ledger.when.unrecorded": "Níor thaifead Tervin cathain a thosaigh sé seo.",
  "ledger.filter.notYou": "Gníomhairí, truicir agus aon rud lasmuigh de Tervin.",
  "ledger.filter.couldntStop": "Chonaic Tervin iad seo ag dul thart agus níorbh fhéidir leis iad a chosc.",
  "ledger.filter.stopped": "Diúltaithe sular ritheadh é, nó stoptha leath bealaigh.",
  "ledger.controls.label": "Cúngaigh an ledger",
  "ledger.search.label": "Cúngaigh an ledger de réir téacs",
  "ledger.search.placeholder": "cúngaigh de réir ordaithe, cé a rith é, nó comhadlainne",
  "ledger.count": "{shown} as {loaded} á dtaispeáint · na cinn is nuaí ar dtús",
  "ledger.count.paged":
    "{shown} as {loaded} á dtaispeáint · na cinn is nuaí ar dtús · na {limit} is nuaí, a fhad is a shroicheann an liosta seo",
  "ledger.thread.open": "Thread",
  "ledger.thread.why":
    "Oscail taifead Tervin den seisiún gníomhaire a bhfuil an run seo comhdaithe faoi: a leideanna, cad a d'athraigh sé, agus cad a diúltaíodh.",
  "ledger.thread.gone":
    "Níl an Thread sin sa spás oibre seo a thuilleadh. Gearrann coinneáil stair an ghníomhaire siar, agus maireann ró ledger níos faide ná an rud a ainmníonn sé.",
  "ledger.back": "Ar ais chuig an Ledger",
  "ledger.seal.check": "Seiceáil an séala",
  "ledger.seal.checking": "Á sheiceáil…",
  "ledger.seal.checkRunning": "tá an siúl ag rith",
  "ledger.seal.export": "Easpórtáil an ledger",
  "ledger.seal.exportRefused":
    "Ní easpórtálann aon bhealach an ledger mar aonad; is féidir rian amháin a chóipeáil i Runs, mar Markdown nó mar ráiteas in-toto gan síniú.",
  "ledger.seal.state.checking": "séala á sheiceáil",
  "ledger.seal.detail.checking": "ag siúl gach ró",
  "ledger.seal.why.checking": "Níl rud ar bith fíoraithe go dtí go gcríochnaíonn an siúl.",
  "ledger.seal.state.unchecked": "séala gan seiceáil",
  "ledger.seal.detail.unchecked": "níor shiúil rud ar bith é",
  "ledger.seal.why.unchecked":
    "Níl an comhad seo fíoraithe ag rud ar bith san fhuinneog seo. Ní séala slán é séala gan seiceáil.",
  "ledger.seal.state.intact": "séala seiceáilte",
  "ledger.seal.detail.empty": "tá an ledger folamh",
  "ledger.seal.detail.walked":
    "{n, plural, one {siúladh # ró} two {siúladh # ró} few {siúladh # ró} many {siúladh # ró} other {siúladh # ró}}",
  "ledger.seal.why.intact": "Aontaíonn séala gach ró leis an ró roimhe.",
  "ledger.seal.state.broken": "séala briste",
  "ledger.seal.detail.broken": "ní aontaíonn ró {seq}",
  "ledger.seal.why.broken": "Ní thagann ró amháin lena shéala féin.",
  "ledger.seal.state.unsealable": "ní féidir cinneadh faoin séala",
  "ledger.seal.detail.unsealable": "ní féidir séala a chur ar ró {seq}",
  "ledger.seal.why.unsealable":
    "Tá i ró amháin an beart a úsáideann an séala chun réimsí a scaradh, mar sin ní féidir le rud ar bith a rá ar athraíodh é.",
  "ledger.seal.state.unreadable": "séala doléite",
  "ledger.seal.detail.unreadable": "ní féidir ró {seq} a léamh",
  "ledger.seal.why.unreadable":
    "Tá i ró amháin geata, toradh nó gníomhaí nach féidir leis an leagan seo a léamh, mar sin ní féidir a shéala a sheiceáil anseo.",
  "ledger.unreadable": "doléite",
  "ledger.seal.state.endMismatch": "ní mheaitseálann an deireadh",
  "ledger.seal.detail.endMismatch": "ní hé an ró deireanach an deireadh taifeadta",
  "ledger.seal.why.endMismatch":
    "Aontaíonn gach ró atá ann leis an gceann roimhe, agus tá taifead an ledger ar a ró deireanach ar iarraidh nó ainmníonn sé deireadh eile.",
  "ledger.endMismatch.empty": "Ní mheaitseálann an deireadh: {detail}.",
  "ledger.endMismatch":
    "Ní mheaitseálann an deireadh: {detail}. {n, plural, one {Fíoraítear an # ró atá ann.} two {Fíoraítear an # ró atá ann.} few {Fíoraítear na # ró atá ann.} many {Fíoraítear na # ró atá ann.} other {Fíoraítear na # ró atá ann.}}",
  "ledger.intact.empty": "Níl aon ró ann. Tá ledger folamh slán.",
  "ledger.intact.walked":
    "{n, plural, one {Siúladh # run. Meaitseálann a shéala.} two {Siúladh an # run ar fad. Meaitseálann gach séala an ró roimhe.} few {Siúladh na # run ar fad. Meaitseálann gach séala an ró roimhe.} many {Siúladh na # run ar fad. Meaitseálann gach séala an ró roimhe.} other {Siúladh na # run ar fad. Meaitseálann gach séala an ró roimhe.}}",
  "ledger.row.seal": "Ró {seq}, séala {hash}",
  "ledger.intact.head":
    "Is é ró {seq}, séala {hash}, an ró deireanach a siúladh. Ní fhéadfaí ró a gearradh den deireadh in éineacht le taifead an ledger ar a dheireadh a aithint ón áit seo.",
  "ledger.broken":
    "Ní aontaíonn ró {seq}: {detail} {n, plural, one {Fíoraítear an # ró roimhe.} two {Fíoraítear an # ró roimhe.} few {Fíoraítear na # ró roimhe.} many {Fíoraítear na # ró roimhe.} other {Fíoraítear na # ró roimhe.}}",
  "ledger.unsealable":
    "Ní féidir séala a chur ar ró {seq}: {detail} {n, plural, one {Fíoraítear an # ró roimhe.} two {Fíoraítear an # ró roimhe.} few {Fíoraítear na # ró roimhe.} many {Fíoraítear na # ró roimhe.} other {Fíoraítear na # ró roimhe.}}",
  "ledger.row.refusal": "{by}: {detail}",
  "ledger.row.refusal.why": "A ndeir an loga iniúchta faoin diúltú seo. Ní chlúdaíonn an séala é.",
  "ledger.row.does":
    "Clóscríobhann sé seo ag leid an phána faoi fhócas é. Ní sheoltar aon Return leis; tá feidhm ag ceangail eochracha do bhlaoisce.",
  "ledger.fill.noPane": "Níl fócas ar aon phána, mar sin níl áit ar bith chun an t-ordú a chur.",
  "ledger.fill.noShell":
    "Níl blaosc sa phána faoi fhócas ar féidir leis an bhfuinneog seo a shroichint, mar sin níor clóscríobhadh rud ar bith.",
  "ledger.nomatch.lead": "Ní mheaitseálann aon run é sin.",
  "ledger.nomatch.way":
    "{n, plural, one {Ní hé an t-aon ró a luchtaigh an fhuinneog seo é.} two {Ní hé ceann ar bith den # ró a luchtaigh an fhuinneog seo é.} few {Ní hé ceann ar bith de na # ró a luchtaigh an fhuinneog seo é.} many {Ní hé ceann ar bith de na # ró a luchtaigh an fhuinneog seo é.} other {Ní hé ceann ar bith de na # ró a luchtaigh an fhuinneog seo é.}}",
  "ledger.nomatch.clear": "Glan an cuardach agus na scagairí",
  "history.list.commands": "Stair",
  "history.list.prompts": "Leideanna",
  "history.controls.label": "Cuardaigh agus cúngaigh an stair",
  "history.count.noMatches": "Gan meaitseálacha",
  "history.count.nothingCaptured": "Níl rud ar bith gafa fós",
  "history.count.blocks":
    "{n, plural, one {# Block} two {# Block} few {# Block} many {# Block} other {# Block}}",
  "history.count.shownOf": "{shown} as {matched} Block",
  "history.count.running": "{n} ag rith",
  "history.count.searches": "cuardaíonn sé téacs orduithe, aschur agus nótaí",
  "history.count.capped":
    "na {n} meaitseáil is nuaí; stopann an cheist ansin, mar sin d'fhéadfadh cinn níos sine a bheith thairis",
  "history.filter.all": "Uile",
  "history.filter.all.hint": "Gach ordú a thug an cheist seo ar ais, gan aon slis á chúngú",
  "history.filter.failed": "Theip",
  "history.filter.failed.hint": "Orduithe amháin a scoir le luach seachas náid nó a tháirg earráidí",
  "history.filter.slow": "Mall",
  "history.filter.slow.hint":
    "Orduithe amháin a thóg soicind nó níos mó, an áit a stopann an fad ar an ró de bheith ina mhilleasoicindí",
  "history.filter.noted": "Le nóta",
  "history.filter.noted.hint": "Orduithe amháin ar scríobh tú nóta orthu",
  "history.filter.bookmarked": "Leabharmharcáilte",
  "history.filter.bookmarked.hint": "Na horduithe a choinnigh tú d'aon ghnó",
  "history.filter.thisProject": "An tionscadal seo",
  "history.filter.thisProject.hint": "Orduithe amháin a ritheadh sa tionscadal atá oscailte faoi láthair",
  "history.filter.tag": "Ná taispeáin ach Blocks a bhfuil an chlib {name} orthu",
  "history.filter.host": "Óstach",
  "history.filter.host.hint":
    "Orduithe amháin a taifeadadh ar mheaisín amháin. Liostaítear Block nár tuairiscíodh a óstach riamh mar anaithnid agus ní féidir é a roghnú anseo.",
  "history.filter.host.all": "Gach óstach",
  "history.search.placeholder": "Cuardaigh orduithe, aschur agus nótaí",
  "history.search.label": "Cuardaigh an stair",
  "history.stat.blocks": "Block",
  "history.stat.failures": "Teipeanna",
  "history.stat.withTests": "Le torthaí tástála",
  "history.stat.outputStored": "Aschur stóráilte",
  "history.stat.truncated": "Teasctha",
  "history.stat.truncated.hint":
    "Sháraigh an t-aschur an teorainn inlíne agus doirteadh chuig an diosca é. Faigheann leathnú ró an t-iomlán.",
  "history.notes":
    "Cuardaítear nótaí freisin. Oscail Block agus scríobh ceann, agus aimsíonn na focail a roghnaigh tú é níos déanaí fiú nuair nach bhfuil siad in aon áit san aschur.",
  "history.about.show": "Taispeáin cad a dhéanann na torthaí seo le chéile",
  "history.about.hide": "Folaigh cad a dhéanann na torthaí seo le chéile",
  "history.group.today": "Inniu",
  "history.group.yesterday": "Inné",
  "history.group.noProject": "níl aon tionscadal taifeadta",
  "history.group.why":
    "Pána amháin, ar bhrainse amháin, ar lá amháin. Tosaíonn ordú a ritear in áit eile, nó tar éis meán oíche, an chéad ghrúpa eile.",
  "history.view.commands": "Orduithe",
  "history.view.commands.hint": "Gach ordú a rith tú, inchuardaithe de réir a aschuir",
  "history.view.prompts": "Leideanna",
  "history.view.prompts.hint": "Gach rud a d'iarr tú ar ghníomhaire, agus a ndúirt sé mar fhreagra",
  "history.detail.narrow": "Tá an fhuinneog róchúng don iniúchóir, mar sin osclaíonn ró sa liosta.",
  "history.detail.closed": "Tá an t-iniúchóir dúnta, mar sin osclaíonn ró sa liosta.",
  "history.detail.request": "Tá iarratas ceada á choinneáil ag an iniúchóir, mar sin osclaíonn ró sa liosta.",
  "block.noCommand": "(níor taifeadadh aon ordú)",
  "block.noExitStatus": "níor tuairiscíodh aon stádas scoir",
  "block.noExitStatus.why": "Thuairiscigh an runtime an toradh ach ní stádas scoir",
  "block.truncated.shell": "aschur teasctha ag an teorainn ghabhála",
  "block.truncated.agent": "sliocht amháin: sampla teoranta ón runtime, ní an loga iomlán",
  "host.unknown": "meaisín nach féidir le Tervin a ainmniú",
  "block.host.recorded": "Taifeadta ar {host}",
  "block.host.unknown":
    "Níor taifeadadh aon óstach don Block seo. Níl a fhios ag Tervin cén meaisín ar ar rith sé, agus ní ghlacann sé leis gur an ceann seo é.",
  "gate.stoppable": "is féidir é a stopadh",
  "gate.unstoppable": "ní féidir é a stopadh",
  "gate.unconfirmed": "gan deimhniú",
  "gate.unconfirmed.why":
    "Fanann an gníomhaire le do fhreagra agus ansin gníomhaíonn sé féin. Cuireann Tervin diúltú ar aghaidh, agus ní dheimhníonn rud ar bith gur stop sé aon rud.",
  "inbox.label": "Cinntí ag feitheamh leat",
  "inbox.count":
    "{n, plural, one {# chinneadh ag feitheamh leat} two {# chinneadh ag feitheamh leat} few {# chinneadh ag feitheamh leat} many {# gcinneadh ag feitheamh leat} other {# cinneadh ag feitheamh leat}}",
  "inbox.order": "in ord de réir a sroicheann siad",
  "inbox.held": "ag feitheamh {age}",
  "inbox.gate.stoppable.why":
    "Tá an gníomh seo á choinneáil ag Tervin agus ní rithfidh sé é go dtí go bhfreagraíonn tú.",
  "inbox.gate.unstoppable.why":
    "Chonaic Tervin an gníomh seo agus ní féidir leis é a choinneáil. Taifeadtar do fhreagra ina choinne.",
  "inbox.reach.named":
    "{n, plural, one {# chonair ainmnithe, an ceann is leithne} two {# chonair ainmnithe, an ceann is leithne} few {# chonair ainmnithe, an ceann is leithne} many {# gconair ainmnithe, an ceann is leithne} other {# conair ainmnithe, an ceann is leithne}}",
  "inbox.reach.none": "Ní bhfuair Tervin aon chonair anseo, mar sin ní fios cá sroicheann sé.",
  "inbox.reach.none.why":
    "Léann blast_radius líne ordaithe ar lorg na gconairí a ainmníonn sí. Níl aon cheann san iarratas seo arbh fhéidir leis é a léamh.",
  "inbox.observed": "Ní fhéadfadh Tervin é seo a stopadh; taifeadann freagairt cad a chinn tú.",
  "inbox.tooLate":
    "Tá an gníomhaire éirithe as fanacht leis an gceann seo. Taifeadtar do fhreagra fós agus cruthaíonn sé fós aon deonú a roghnaíonn tú.",
  "inbox.detail": "Mionsonraí",
  "inbox.detail.why":
    "Catagóirí riosca, fo-iarmhairtí, gach conair a ainmníonn sé, agus a dtagann ina dhiaidh.",
  "inbox.detail.elsewhere":
    "Freagraíonn an bhileog cibé iarratas a cuireadh ar dtús, ní an ceann seo. Freagair anseo ina ionad é.",
  "approval.notConfirmed.reEvaluate":
    "Diúltaíodh an t-iarratas bunaidh. Ní féidir ach le sreabhadh oibre, leabhar nótaí nó truicear atá ag rith an leagan in eagar a rith, agus caithfidh sé dul thar Tervin Rules ar dtús.",
  "approval.notConfirmed.unknown":
    "Níl sé ar feitheamh a thuilleadh: d'fhreagair rud éigin eile é. Níor cinneadh rud ar bith anseo.",
  "approval.notConfirmed.unconfirmed":
    "Níor dheimhnigh Touch ID é seo, mar sin níor cinneadh rud ar bith. Níor rith an gníomh agus tá an t-iarratas ag feitheamh fós. Brúigh an freagra céanna arís chun triail eile a bhaint as.",
  "approval.notConfirmed.notNow":
    "Níorbh fhéidir é seo a fhreagairt anois, mar sin níor cinneadh rud ar bith. Níor rith an gníomh agus tá an gníomhaire ag feitheamh fós. Deir an fógra cén fáth.",
  "approval.notConfirmed.unavailable":
    "Níorbh fhéidir le Tervin méarlorg a iarraidh, mar sin níor cinneadh rud ar bith. Níor rith an gníomh agus tá an t-iarratas ag feitheamh fós. Deir Socruithe → macOS → Slándáil agus córas cad a thuairiscigh an Mac seo, agus má mhúchtar “Éiligh méarlorg” ansin freagraítear iad seo ar an mbileog arís.",
  "approval.notConfirmed.undelivered":
    "Bhí an gníomhaire éirithe as fanacht leis an bhfreagra seo, mar sin níor chuala sé é agus níor rith rud ar bith air.",
  "approval.notConfirmed.onceOnly":
    "Níor ghlac Tervin leis an bhfreagra sin, mar sin níor cinneadh rud ar bith, agus tá an t-iarratas ag feitheamh fós.",
  "approval.onceOnly":
    "Gníomhaíonn an gníomhaire seo go díreach ar fhreagra Tervin, mar sin is féidir an t-iarratas amháin seo a cheadú uair amháin nó a dhiúltú, agus ní dhéantar rud buan ar bith as.",
  "approval.where.inspector": "san iniúchóir",
  "approval.where.queue": "sa scuaine",
  "approval.risk": "riosca {level}",
  "approval.position": "1 as {n}",
  "approval.heading.required": "Faomhadh ag teastáil",
  "approval.heading.observed": "Gníomh breathnaithe",
  "approval.held": "Tá sé á choinneáil ar do fhreagra. Diúltaíonn diúltú i ndáiríre.",
  "approval.heldPast": "Bhí sé á choinneáil ar do fhreagra, agus tá a spriocam caite.",
  "approval.observed": "Ní fhéadfadh Tervin é seo a stopadh, agus ní chuireann freagairt ar neamhní é.",
  "approval.action.label": "an líne a rithfear",
  "approval.action.claim": "mar a rithfidh sé: taispeántar athróg mar í féin, ní a luach riamh",
  "approval.typedOn.label": "an líne atá le clóscríobh ar {host}",
  "approval.typedOn.claim": "mar a chlóscríobhfar í: taispeántar athróg mar í féin, ní a luach riamh",
  "approval.typedOn.onceOnly":
    "Ní chlóscríobhtar líne do {host} ach ar do fhreagra anseo: uair amháin, díreach mar a thaispeántar í, nó gan í ar chor ar bith. Ní dhéantar rud buan ar bith aisti.",
  "approval.action.writtenOut": "Scríofa amach, gach carachtar dofheicthe ainmnithe:",
  "approval.external.who": "uirlis sheachtrach",
  "inbox.attach.sheetOnly":
    "Ní cheanglaítear léamh réamhamhairc ach ar an mbileog faofa, a thaispeánann an seoladh ar tógadh é uaidh.",
  "inbox.external.sheetOnly":
    "Ní cheadaítear ordú ón taobh amuigh ach ar an mbileog faofa, áit a bhfuil gach carachtar ann scríofa amach.",
  "approval.external.claim":
    "Is é an t-ainm a thugann an uirlis uirthi féin thar an soicéad rialaithe é; ní féidir le Tervin é a sheiceáil.",
  "approval.external.onceOnly":
    "Ní ritheann ordú ón taobh amuigh ach ar do fhreagra anseo: uair amháin, go beacht mar a thaispeántar, nó ní ritheann ar chor ar bith. Ní dhéantar rud buan ar bith as.",
  "approval.section.why": "Cén fáth a bhfuiltear á fhiafraí díot",
  "approval.section.affects": "Cad air a dtéann sé i bhfeidhm",
  "approval.section.sideEffects": "Fo-iarmhairtí a bhfuiltear ag súil leo",
  "approval.section.pointed": "Cá bhfuil sé seo dírithe",
  "approval.leavesWorktree": "Sroicheann sé seo lasmuigh den chóip den stór a tugadh don Thread seo.",
  "approval.tooLate.lead": "Tá an gníomhaire éirithe as fanacht leis an gceann seo.",
  "approval.tooLate.rest":
    "Taifeadann freagairt do chinneadh fós agus cruthaíonn sí aon deonú a roghnaíonn tú, ach ní féidir léi an gníomh a scaoileadh cheana a stopadh.",
  "approval.cannotStop.lead": "Ní féidir le Tervin an gníomh seo a stopadh.",
  "approval.cannotStop.rest":
    "Ritheann runtime an ghníomhaire féin é agus cinneann sé a cheadanna féin. Rangaigh agus thaifead Tervin é, agus is féidir leis an Thread iomlán a stopadh, ach ní stopann diúltú anseo an ceann seo. Ní bosca gainimh é seo.",
  "approval.matchedRule": "Riail a mheaitseáil: {rule}",
  "approval.deciding": "Ag taifeadadh do chinnidh…",
  "approval.answerable.label": "Is féidir é a fhreagairt ó",
  "approval.answerable.window": "an fhuinneog seo",
  "approval.answerable.socket":
    "an fhuinneog seo, agus tervin ctl answer, nach féidir leis ach é a dhiúltú (tá rialú seachtrach ar siúl)",
  "approval.refusedVia": "Diúltaithe trí {tool}.",
  "approval.refusedVia.audit": "Iniúchadh",
  "approval.defer.held":
    "Níl rud ar bith socraithe. Fanann an t-iarratas ar feitheamh agus fanann an gníomh blocáilte; freagraíonn tú é {where}.",
  "approval.defer.waits":
    "Níl rud ar bith socraithe. Fanann an t-iarratas ar feitheamh agus fanann an gníomhaire leis an bhfreagra; freagraíonn tú é {where}.",
  "approval.defer.observed":
    "Níl rud ar bith socraithe. Fanann an t-iarratas ar feitheamh agus bogann sé isteach {where}. Ní fhéadfadh Tervin an gníomh seo a stopadh ar aon chaoi.",
  "approval.defer.label": "Freagair {where}",
  "approval.edit.why":
    "Diúltaíonn sé an líne bhunaidh. Ní féidir ach le sreabhadh oibre, leabhar nótaí nó truicear atá ag rith an leagan in eagar a rith, agus caithfidh sé dul thar Tervin Rules ar dtús. Ní féidir iarratas gníomhaire a chur in eagar: níl aon bhealach ag a runtime chun ordú eile a fháil.",
  "approval.edit.label": "Rith an líne in eagar má cheadaíonn Tervin Rules é",
  "approval.allowOnce": "Ceadaigh uair amháin",
  "approval.attachOnce": "Ceangail uair amháin",
  "approval.refuseAttach": "Diúltaigh",
  "approval.acknowledge": "Admhaigh",
  "approval.allowTask": "Ceadaigh don tasc seo",
  "approval.acknowledgeTask": "Admhaigh don tasc seo",
  "approval.allowWorkspace": "Ceadaigh don spás oibre seo",
  "approval.acknowledgeWorkspace": "Admhaigh don spás oibre seo",
  "approval.workspace.why": "Baineann sé leis an ngníomh beacht seo amháin, ní le cinn chosúla",
  "approval.dontRun": "Ná rith é",
  "approval.recordRefusal": "Taifead diúltú",
  "approval.alwaysDeny": "Diúltaigh é seo i gcónaí",
  "approval.alwaysDeny.why":
    "Diúltaíonn sé é seo agus cuireann sé riail leis a dhiúltaíonn an líne seo as seo amach, is cuma cén spásáil ná cé a iarrann. Is féidir leat é a bhaint i Socruithe.",
  "approval.alwaysDeny.name": "Diúltaithe i gcónaí ó fhaomhadh",
  "approval.alwaysDeny.reason": "Diúltaíonn an t-úsáideoir é seo i gcónaí.",
  "deck.group.waiting": "Ag feitheamh leat",
  "deck.group.working": "Ag obair",
  "deck.group.failed": "Theip",
  "deck.group.done": "Déanta",
  "deck.group.idle": "Díomhaoin nó anaithnid",
  "deck.group.heading": "{heading} · {n}",
  "deck.background.label": "A bhfuil á dhéanamh ag Tervin féin",
  "deck.background.heading": "Cúlra · {n}",
  "deck.background.line": "Ní gníomhaire aon chuid de agus níl aon chuid de ag feitheamh leat.",
  "deck.heading.reading": "Ag léamh cad a rith an tionscadal seo",
  "deck.heading.unread": "Níorbh fhéidir a léamh cad a rith an tionscadal seo",
  "deck.heading.none": "Níl aon ghníomhaire fós",
  "deck.heading.waiting":
    "{waiting} as {total, plural, one {# ghníomhaire} two {# ghníomhaire} few {# ghníomhaire} many {# ngníomhaire} other {# gníomhaire}} {waiting, plural, one {do d'iarraidh} two {do d'iarraidh} few {do d'iarraidh} many {do d'iarraidh} other {do d'iarraidh}}",
  "deck.heading.calm":
    "{n, plural, one {# ghníomhaire, níl aon cheann ag feitheamh leat} two {# ghníomhaire, níl aon cheann ag feitheamh leat} few {# ghníomhaire, níl aon cheann ag feitheamh leat} many {# ngníomhaire, níl aon cheann ag feitheamh leat} other {# gníomhaire, níl aon cheann ag feitheamh leat}}",
  "deck.newThread.why": "Tosaigh Thread, ag fágáil aon cheann atá ag rith chun leanúint ar aghaidh",
  "deck.newThread.whyChord":
    "Tosaigh Thread, ag fágáil aon cheann atá ag rith chun leanúint ar aghaidh ({chord})",
  "deck.forgetAll": "Glan an stair",
  "deck.forgetAll.why": "Déan dearmad ar gach Thread taifeadta. Ní bhaintear le Blocks.",
  "deck.forgetAll.confirm":
    "{n, plural, one {Déan dearmad ar # Thread taifeadta? Imíonn a amlíne; fanann na Block a tháirg sé.} two {Déan dearmad ar # Thread taifeadta? Imíonn a n-amlínte; fanann na Block a tháirg siad.} few {Déan dearmad ar # Thread taifeadta? Imíonn a n-amlínte; fanann na Block a tháirg siad.} many {Déan dearmad ar # Thread taifeadta? Imíonn a n-amlínte; fanann na Block a tháirg siad.} other {Déan dearmad ar # Thread taifeadta? Imíonn a n-amlínte; fanann na Block a tháirg siad.}}",
  "deck.forgetAll.confirmAtLeast":
    "Déan dearmad ar gach Thread taifeadta, {n} nó níos mó? Imíonn a n-amlínte; fanann na Block a tháirg siad.",
  "deck.forgetAll.do": "Déan dearmad orthu",
  "deck.forgetAll.cancel": "Cealaigh",
  "deck.filter.placeholder": "Scag de réir teidil, runtime nó comhadlainne",
  "deck.filter.label": "Scag Thread",
  "deck.filter.count": "{shown} as {total}",
  "deck.filter.clear": "Glan",
  "deck.filter.clear.why": "Taispeáin gach Thread arís",
  "deck.decisions":
    "{n, plural, one {# chinneadh} two {# chinneadh} few {# chinneadh} many {# gcinneadh} other {# cinneadh}}",
  "deck.decisions.why":
    "{decisions, plural, one {# chinneadh} two {# chinneadh} few {# chinneadh} many {# gcinneadh} other {# cinneadh}} thar {threads, plural, one {# Thread atá ag feitheamh} two {# Thread atá ag feitheamh} few {# Thread atá ag feitheamh} many {# Thread atá ag feitheamh} other {# Thread atá ag feitheamh}}, aon chinn nach mbaineann le Thread ar bith san áireamh",
  "deck.rename": "Athainmnigh",
  "deck.rename.label": "Athainmnigh {title}",
  "deck.rename.why": "Tabhair ainm de do chuid féin do “{title}”",
  "deck.title.why": "{title}\nDéchliceáil chun athainmniú",
  "deck.age.why": "Ó imeacht deireanach an Thread seo",
  "deck.interrupted": "níor tháinig sé slán ón atosú · bhí sé {doing}",
  "deck.interrupted.why":
    "Níor tháinig an Thread seo slán ón atosú. Rith an gníomhaire mar pháiste na fuinneoige a dúnadh, mar sin ní raibh rud ar bith fágtha le hathcheangal leis. Bhí sé {doing}{where}.",
  "deck.interrupted.in": " i {cwd}",
  "deck.providerGated": "faoi gheata an tsoláthraí",
  "deck.gate.why": "Coinníonn Tervin gníomhartha an Thread seo agus fanann sé le freagra sula ritheann siad.",
  "deck.cost.why": "A bhfuil tuairiscithe ag an runtime seo mar chaiteachas go dtí seo.",
  "deck.cost.none": "níor tuairiscíodh",
  "deck.cost.none.why":
    "Níor shroich aon léargas costais. Ní sheolann runtime nach gcuireann praghas ar a bhabhtaí ceann ar bith, agus níl aon imeachtaí ag Thread stóráilte go dtí go n-osclaítear é.",
  "deck.plan": "Plean",
  "deck.plan.why": "Oscail plean an Thread seo",
  "deck.forget": "Déan dearmad",
  "deck.forget.why": "Déan dearmad ar “{title}”: imíonn an amlíne, fanann a chuid Block",
  "agents.role.none": "gan ról",
  "agents.role.why": "An Role a tugadh don Task a lainseáil an Thread seo, mar a bhí ag an lainseáil.",
  "agents.role.level.why":
    "An Role faoinar lainseáladh an Thread seo, agus a leibhéal ceada, a socraíodh ag an lainseáil. Tá an leibhéal níos déine ná do rialacha, ní scaoilte riamh, agus clúdaíonn sé na gníomhartha a bhfiafraíonn an gníomhaire seo de Tervin fúthu.",
  "agents.role.none.why":
    "Níor lainseáladh an Thread seo ó Task le Role, mar sin níl ceann ainmnithe. Ainmníonn próifíl cumraíocht agus ainmníonn aitheantas runtime clár, agus ní Role ceachtar díobh.",
  "agents.spec.none": "gan spec",
  "agents.spec.none.why":
    "Ní scríobhann rud ar bith sa leagan seo spec, mar sin níl ceann ag aon Thread le nascadh leis. Líonann an dromchla Spec é seo isteach i gcéim 3.",
  "agents.duration.why":
    "Idir an chéad rud a chonacthas an Thread seo a dhéanamh agus an ceann deireanach. Níl an rud deireanach ag Thread atá ag rith críochnaithe, mar sin comhaireann sé suas.",
  "agents.duration.none.why":
    "Níor breathnaíodh rud ar bith ar an Thread seo, mar sin níl dhá cheann le tomhas eatarthu. Níl aon imeachtaí ag Thread a léadh ar ais ón mbunachar sonraí go dtí go n-osclaítear é.",
  "agents.isolation.worktree": "Worktree",
  "agents.isolation.container": "Coimeádán",
  "agents.isolation.gvisor": "gVisor",
  "agents.isolation.shared": "Roinnte",
  "agents.absent": "gan taifeadadh",
  "agents.isolation.none.why":
    "Níor chuir Tervin an Thread seo in áit, mar sin ní rud é a chonaic Tervin á chinneadh cá dtéann a chuid athruithe.",
  "agents.kebab.terminal": "Oscail i dTeirminéal",
  "agents.timeline.close": "Gach gníomhaire",
  "agents.timeline.close.why":
    "Taispeáin gach gníomhaire arís. Leanann “{title}” ag rith, fanann sé roghnaithe, agus seolann an bosca teachtaireachta thíos chuige fós.",
  "agents.inbox.way": "Taifeadtar do fhreagraí i Stair.",
  "agents.start": "Tosaigh gníomhaire",
  "agents.group.waiting": "Ag feitheamh leat",
  "agents.group.running": "Ag rith",
  "agents.group.finished": "Críochnaithe",
  "agents.flagged": "Bratach air mar go {reason}",
  "agents.openTerminal": "Oscail i dteirminéal",
  "agents.openPane": "Oscail a phána",
  "agents.answerTerminal": "Freagair sa teirminéal",
  "agents.open": "Oscail",
  "agents.stop": "Stop",
  "agents.running.for": "ag rith {span}",
  "agents.pinned.label": "Gníomhairí, pionnáilte in aice leis an teirminéal",
  "agents.pinned.title": "Gníomhairí",
  "agents.pinned.word": "Pionnáilte",
  "agents.pinned.close": "Dún an painéal Gníomhairí pionnáilte",
  "agents.pinned.narrow":
    "Tá an painéal Gníomhairí pionnáilte agus gan tarraingt: in aice leis bheadh níos lú ná 80 colún ag an teirminéal. Leathnaigh an fhuinneog chun é a fheiceáil.",
  "agents.pinned.none": "Níl aon Thread gníomhaire fós.",
  "agents.stop.why": "Stop an babhta atá ar siúl. Fanann an seisiún oscailte.",
  "agents.reviewChanges": "Athbhreithnigh athruithe",
  "agents.reviewChanges.why": "Thug Tervin worktree dá chuid féin don ghníomhaire seo; léann Review é.",
  "agents.terminal": "Oscail teirminéal",
  "agents.terminal.why":
    "Blaosc de do chuid féin i worktree an ghníomhaire seo. Is leatsa a ritheann tú ansin agus ní chomhairtear in aghaidh an ghníomhaire é.",
  "agents.outside": "Ní Tervin a thosaigh",
  "agents.outside.note":
    "Is féidir le Tervin orduithe an ghníomhaire seo a fheiceáil ach ní féidir leis iad a chur ar sos ná a stopadh.",
  "agents.observedAt": "breathnaithe {time}",
  "agents.question.absent":
    "Níl aon cheist oscailte ón ngníomhaire seo á coinneáil ag Tervin, mar sin ní féidir leis na freagraí a tharraingt anseo. Má tá sé ag fiafraí, tá an cheist ina theirminéal.",
  "agents.question.mayEnd":
    "Go dtí go dtosaíonn tú ar cheist, d'fhéadfadh {agent} deireadh a chur léi gan fhreagra.",
  "agents.question.pickSeveral": "Is féidir níos mó ná ceann a roghnú, agus iad a sheoladh le chéile ansin.",
  "agents.question.send": "Seol an freagra",
  "agents.question.sent": "Roghnaithe: {answer}. Níor dheimhnigh {agent} é fós.",
  "agents.question.held":
    "Roghnaithe: {answer}. Ní sheoltar rud ar bith go dtí go mbíonn freagra ar na ceisteanna eile.",
  "agents.question.together":
    "Freagraítear le chéile ceisteanna a cuireadh le chéile, nuair a bhíonn freagra ar gach ceann.",
  "agents.question.timedOut": "ama istigh, gan freagra",
  "agents.approval.elsewhere":
    "Níl an t-iarratas seo á choinneáil ag Tervin, mar sin ní féidir é a fhreagairt anseo. Tá an gníomhaire ag fiafraí ina theirminéal.",
  "agents.review.elsewhere": "D'iarr an gníomhaire athbhreithniú. Deir a theirminéal cad de.",
  "agents.rebuild": "Atóg an t-innéacs",
  "agents.rebuild.why":
    "Siúil an tionscadal arís. Deir an ró a chuireann sé leis thíos cad a fuair an siúl, nó cén fáth ar stop sé.",
  "thread.profile.shadowed":
    "Tá dhá phróifíl sábháilte faoin aitheantas \"{id}\", agus glacann gach rud a réitíonn próifíl leis an gcéad cheann, mar sin ní féidir an ró seo a roghnú ná a thosú. Tabhair aitheantas eile do cheann acu.",
  "thread.profile.shadowedIn":
    "Tá dhá phróifíl sábháilte faoin aitheantas \"{id}\", agus glacann gach rud a réitíonn próifíl leis an gcéad cheann, mar sin ní féidir an ró seo a roghnú ná a thosú. Tabhair aitheantas eile do cheann acu i {path}.",
  "thread.fill.multiline":
    "Is línte éagsúla atá sa téacs, agus ritheann pána gach líne a chríochnaíonn líne nua, mar sin níor líonadh rud ar bith agus níor ritheadh rud ar bith. Seol chuig gníomhaire ina ionad é: iompaíonn ⌘I an bealach.",
  "thread.fill.noPane": "Níl fócas ar aon phána, mar sin níl áit ar bith le líonadh.",
  "thread.fill.noShell":
    "Níl blaosc sa phána faoi fhócas ar féidir leis an bhfuinneog seo a shroichint, mar sin níor líonadh rud ar bith.",
  "thread.turnLimit.unstated":
    "Tuairiscíonn an runtime seo babhta ar siúl cheana. Ní dúirt sé cén fáth a ndiúltaítear don dara ceann.",
  "thread.turnLimit.held":
    "{reason} Coinníonn Tervin do chéad leid eile agus seolann sé í nuair a chríochnaíonn an babhta seo.",
  "thread.held.overCap":
    "Níorbh fhéidir le Tervin {count, plural, one {# imeacht} two {# imeacht} few {# imeacht} many {# n-imeacht} other {# imeacht}} a choinneáil a tháinig do “{title}” sular chláraigh an fhuinneog seo an Thread. Tá siad ar iarraidh óna amlíne anseo.",
  "thread.held.evicted":
    "Tháinig imeachtaí do níos mó ná {max} Thread nach raibh cláraithe ag an bhfuinneog seo fós, agus caitheadh amach an ceann is sine chun spás a dhéanamh. Tá siad sin ar iarraidh ó amlíne an Thread sin anseo.",
  "thread.return.why": "Téann sé ar ais go dtí an dromchla, an Thread agus an pána ar tháinig tú uathu.",
  "thread.interrupt": "Idirbhris",
  "thread.interrupt.why":
    "Stop an babhta atá ar siúl. Fanann an seisiún oscailte agus is féidir leid eile a thabhairt dó.",
  "thread.interrupt.failed": "Níor idirbhriseadh an babhta, mar sin tá sé ag rith fós: {reason}",
  "thread.route.line": "Bealach: {rule} · {runtime} · próifíl {profile}",
  "thread.route.good": "Maith",
  "thread.route.wrongAgent": "Gníomhaire mícheart",
  "thread.route.failed": "Theip",
  "thread.route.rateFailed": "Níor sábháladh an rátáil: {reason}",
  "thread.none": "Níl aon Thread ag rith",
  "thread.timeline.label": "Amlíne an Thread",
  "thread.earlier.count.one": "Ní thaispeántar 1 imeacht níos luaithe.",
  "thread.earlier.count": "Ní thaispeántar {n} imeacht níos luaithe.",
  "thread.earlier.show": "Taispeáin imeachtaí níos luaithe",
  "thread.earlier.asking": "Ag léamh imeachtaí níos luaithe",
  "thread.earlier.none": "Níl aon imeachtaí níos luaithe ann.",
  "thread.earlier.unreadable.one": "Níorbh fhéidir 1 imeacht stóráilte a léamh.",
  "thread.earlier.unreadable": "Níorbh fhéidir {n} imeacht stóráilte a léamh.",
  "thread.perms.tervin": "Cuireann Tervin Rules geata ar an Thread seo",
  "thread.perms.provider": "Faomhadh dúchasach an tsoláthraí",
  "thread.protocol.acp":
    "Labhraíonn sé ACP v{version}, mar a d'fhreagair an gníomhaire nuair a thosaigh an seisiún seo.",
  "thread.route.label": "Seol chuig",
  "thread.route.agent": "Gníomhaire",
  "thread.route.terminal": "Teirminéal",
  "thread.route.agent.why": "Seol an téacs chuig an ngníomhaire mar leid. Iompaíonn ⌘I an bealach.",
  "thread.route.terminal.why":
    "Clóscríobhann sé an téacs ag leid an phána faoi fhócas. Ní sheoltar aon Return leis; tá feidhm ag ceangail eochracha do bhlaoisce. Iompaíonn ⌘I an bealach.",
  "thread.profile.label": "Próifíl an ghníomhaire",
  "thread.profile.why": "Cén gníomhaire agus cuntas le húsáid",
  "thread.profile.shadowedTag": " · an dara próifíl faoin aitheantas seo",
  "thread.profile.sensitive": "Úsáideann an phróifíl seo cuntas oibre nó cuntas roinnte",
  "thread.profile.badge": "cuntas {badge}",
  "thread.profile.badge.shared": "roinnte",
  "thread.profile.none": "Níl aon phróifíl gníomhaire cumraithe",
  "thread.share": "Roinn comhadlann an tionscadail",
  "thread.share.why":
    "Faigheann Thread worktree git dá chuid féin de réir réamhshocraithe, rud a choinníonn gníomhairí as comhaid a chéile. Má roinntear é dírítear ar an gcomhadlann ina bhfuil tú ag obair é, áit a bhfuil an obair gan tiomnú.",
  "thread.appliesToNext": " Baineann sé leis an gcéad Thread eile, ní leis an gceann atá ag rith.",
  "thread.vim.why": "Escape don ghnáthmhód, i chun ionsá",
  "thread.vim.normal": "GNÁTH",
  "thread.vim.insert": "IONSÁ",
  "thread.reasoning.show": "Taispeáin an réasúnaíocht",
  "thread.reasoning.hide": "Folaigh an réasúnaíocht",
  "thread.reasoning.why": "Coinnítear an réasúnaíocht fillte de réir réamhshocraithe",
  "thread.reasoning.measured":
    "Níl aon téacs réasúnaíochta sa Thread seo fós. Tá líon de tagtha, agus taispeántar os cionn an bhosca teachtaireachta é fad atá babhta ar siúl.",
  "thread.reasoning.absent": "Níl réasúnaíocht sa Thread seo: níor tháinig téacs ná líon.",
  "thread.reasoning.meter": "Réasúnaíocht · ",
  "thread.reasoning.tokens": "~{n} token",
  "thread.composer.terminal":
    "Scríobh líne amháin. Clóscríobhann ⌘⏎ ag leid an phána í gan Return; tá feidhm ag ceangail eochracha do bhlaoisce.",
  "thread.composer.reply": "Freagair an gníomhaire… ceanglaíonn @ comhad nó seolann sé chuig Thread beo",
  "thread.composer.steer": "Stiúir an babhta atá ar siúl. Seolann ⌘⏎ é seo isteach ann.",
  "thread.composer.joins":
    "Tá an gníomhaire ag obair. Seolann ⌘⏎ é seo isteach sa chomhrá céanna gan an babhta a stopadh.",
  "thread.composer.start":
    "Déan cur síos ar thasc. Ceanglaíonn @ comhad nó seolann sé chuig Thread beo, seolann ⌘⏎.",
  "thread.composer.label": "Leid",
  "thread.composer.restReply": "Teachtaireacht chuig {handle}",
  "thread.composer.restStart": "Déan cur síos ar thasc do ghníomhaire nua",
  "thread.composer.restTerminal": "Scríobh líne do leid an phána seo",
  "thread.composer.sends": "chun seoladh",
  "thread.composer.interrupts": "chun idirbhriseadh",
  "thread.attachments.clear": "Glan",
  "thread.attachments.lead":
    "{n, plural, one {Téann # cheangaltán leis an leid seo} two {Téann # cheangaltán leis an leid seo} few {Téann # cheangaltán leis an leid seo} many {Téann # gceangaltán leis an leid seo} other {Téann # ceangaltán leis an leid seo}}",
  "thread.attachments.remove": "Bain",
  "thread.held":
    "{n, plural, one {Á choinneáil ag Tervin. Seoltar é nuair a chríochnaíonn an babhta seo.} two {Á gcoinneáil ag Tervin. Seoltar in ord iad, ceann in aghaidh an bhabhta, ag tosú nuair a chríochnaíonn an babhta seo. # ag feitheamh.} few {Á gcoinneáil ag Tervin. Seoltar in ord iad, ceann in aghaidh an bhabhta, ag tosú nuair a chríochnaíonn an babhta seo. # ag feitheamh.} many {Á gcoinneáil ag Tervin. Seoltar in ord iad, ceann in aghaidh an bhabhta, ag tosú nuair a chríochnaíonn an babhta seo. # ag feitheamh.} other {Á gcoinneáil ag Tervin. Seoltar in ord iad, ceann in aghaidh an bhabhta, ag tosú nuair a chríochnaíonn an babhta seo. # ag feitheamh.}}",
  "thread.held.attachments":
    "{n, plural, one {# cheangaltán} two {# cheangaltán} few {# cheangaltán} many {# gceangaltán} other {# ceangaltán}}",
  "thread.held.cancel": "Cealaigh",
  "thread.held.cancel.why":
    "Caith uait an leid seo. Níor seoladh rud ar bith, mar sin ní idirbhristear rud ar bith.",
  "thread.held.stopped":
    "Á gcoinneáil ag Tervin. Níor seoladh an chéad cheann, agus ní imíonn rud ar bith anseo go dtí go seolann tú arís é nó go gcealaíonn tú é.",
  "thread.held.unsent": "Theip ar é a sheoladh: {reason}",
  "thread.held.ended": "Chríochnaigh an seisiún sular fhéadfaí é a sheoladh.",
  "thread.held.again": "Seol arís",
  "thread.held.drop.why": "Bain an leid seo agus a bhfuil ceangailte léi.",
  "thread.send.type": "Clóscríobh sa phána",
  "thread.send.working": "Ag obair…",
  "thread.send.hold": "Coinnigh",
  "thread.send.send": "Seol",
  "thread.send.start": "Tosaigh Thread",
  "thread.send.stop": "Stop",
  "threads.column.label": "Thread",
  "threads.feedLost":
    "Níl an fhuinneog seo ag cloisteáil nuashonruithe Thread, mar sin d'fhéadfadh a dtaispeánann sí a bheith as dáta.",
  "threads.feedLost.reload": "Athlódáil",
  "threads.rate": "{rate} tok/s",
  "threads.rate.why":
    "Tomhaiste idir an dá léargas úsáide dheireanacha a sheol an runtime seo. Ní meán an run é.",
  "threads.deadline.open": "ag feitheamh le do fhreagra",
  "threads.deadline.open.why": "Fanann an gníomhaire chomh fada agus a thógann tú.",
  "threads.deadline.hook": "coinnithe thart ar {n} soicind",
  "threads.deadline.hook.why":
    "Crúca Claude Code: coinnítear thart ar {n} soicind é, ansin diúltaítear don ghlao uirlise. Fanann an t-iarratas anseo, agus taifeadtar do fhreagra fós.",
  "threads.deadline.passed": "gan freagra in am",
  "threads.kebab.pause": "Cuir ar sos",
  "threads.kebab.kill": "Maraigh",
  "threads.kebab.cleanup": "Glan an worktree",
  "threads.kebab.bundle": "Cóipeáil an beart comhthéacs",
  "threads.kebab.window": "Oscail i bhfuinneog nua",
  "threads.kebab.split": "Oscail i scoilt",
  "threads.kebab.resume": "Lean ar aghaidh",
  "threads.kept.back":
    "{n, plural, one {Lean # ghníomhaire ar aghaidh} two {Lean # ghníomhaire ar aghaidh} few {Lean # ghníomhaire ar aghaidh} many {Lean # ngníomhaire ar aghaidh} other {Lean # gníomhaire ar aghaidh}} fad a bhí Tervin dúnta. Níor freagraíodh an méid a d'fhiafraigh {n, plural, one {sé} two {siad} few {siad} many {siad} other {siad}} idir an dá linn, agus fiafraítear anois é.",
  "threads.kept.unread":
    "Níorbh fhéidir le Tervin gníomhairí a coinníodh ag rith fad a bhí sé dúnta a chuardach, mar sin d'fhéadfadh ceann a bheith ag rith fós: {reason}",
  "threads.resume.offer":
    "Tosaíonn Lean ar aghaidh, ina roghchlár, arís é le hatosú a runtime féin, san áit inar rith sé, faoin bpróifíl, mód, Role agus teorainn token atá ar a thaifead. Ní sheolann Tervin leid ar bith chuige, agus ní leanann Tervin ar aghaidh leis an mbabhta ina raibh sé.",
  "threads.resume.unrecorded":
    "Níl taifead ag Tervin ar conas a lainseáladh an Thread seo, mar sin ní féidir leis leanúint ar aghaidh leis: tosaíodh é sular choinnigh Tervin ceann, chonacthas i bpána é, ritheadh i gcoimeádán é, nó stopadh é.",
  "threads.resume.noSession":
    "Níor thuairiscigh {runtime} aitheantas seisiúin don Thread seo, mar sin níl rud ar bith le leanúint ar aghaidh leis.",
  "threads.resume.done":
    "Thosaigh Tervin “{title}” arís lena aitheantas seisiúin sábháilte agus níor sheol sé leid ar bith chuige. Feicfear ar ghlac a runtime ar ais leis an seisiún nuair a fhreagraíonn sé.",
  "threads.kebab.fork": "Gabhlaigh isteach i worktree nua",
  "threads.fork.ask":
    "Gabhlaigh é? Faigheann Thread nua cóip den chomhrá agus a worktree féin, gearrtha ag an tiomantas deireanach anseo. Ní thugtar athruithe gan tiomnú anonn. Ní sheoltar leid ar bith, agus ní athraíonn Tervin rud ar bith sa Thread seo.",
  "threads.fork.confirm": "Gabhlaigh",
  "threads.fork.done":
    "Tosaíodh gabhlóg de “{title}” ina worktree féin. Níor tugadh athruithe gan tiomnú anonn, agus níor seoladh leid ar bith.",
  "threads.fork.from": "Gabhlaithe ó “{title}”",
  "threads.fork.fromForgotten": "Gabhlaithe ó Thread nach liostaíonn an fhuinneog seo",
  "threads.fork.off": "Tá Gabhlaigh múchta: {why}",
  "threads.fork.busy": "tá babhta ar siúl. Gabhlaigh an Thread seo nuair a chríochnaíonn sé.",
  "threads.fork.task":
    "oibríonn an Thread seo ar Task, agus coinníonn gníomhaire amháin Task ag an am. Cóipeáil an beart comhthéacs, ansin greamaigh i Thread nua é.",
  "threads.fork.unrecorded":
    "níl taifead ag Tervin ar chomhrá is féidir leis a chóipeáil don Thread seo. Cóipeáil an beart comhthéacs, ansin greamaigh i Thread nua é.",
  "threads.fork.unseen":
    "ní fhaca Tervin an runtime seo ag cóipeáil comhrá. Cóipeáil an beart comhthéacs, ansin greamaigh i Thread nua é.",
  "threads.kebab.compact": "Giorraigh an comhrá",
  "threads.compact.ask":
    "Iarr ar an ngníomhaire é a ghiorrú? Cuireann sé achoimre a scríobhann sé in áit na coda níos luaithe den méid a chuimhníonn sé. Is féidir sonraí a chailleadh, ní féidir é a chealú anseo, agus úsáideann sé token. Fanann an amlíne seo iomlán.",
  "threads.compact.confirm": "Giorraigh",
  "threads.compact.off": "Tá Giorraigh múchta: {why}",
  "threads.compact.busy": "tá babhta ar siúl. Giorraigh an comhrá nuair a chríochnaíonn sé.",
  "threads.compact.none": "níl aon seisiún den Thread seo ag Tervin le fiafraí de.",
  "threads.compact.unseen": "níl a fhios ag Tervin ar aon bhealach atá ag an runtime seo chun é a dhéanamh.",
  "threads.kebab.reason.record":
    "Níl aon seisiún ag Tervin don Thread seo, mar sin níl rud ar bith le cur ar sos ná le críochnú. Níl ordú ag Tervin ach oiread a osclaíonn an dara fuinneog ar Thread.",
  "threads.kebab.reason.window":
    "Níl ordú ag Tervin a osclaíonn an dara fuinneog ar Thread, mar sin ní dhéanann Oscail i bhfuinneog nua rud ar bith fós.",
  "threads.pause.none":
    "Ní raibh aon bhabhta ar siúl faoin am ar brúdh Cuir ar sos, mar sin níor cuireadh rud ar bith ar sos.",
  "threads.kebab.reason.idle":
    "Níl aon bhabhta ar siúl, mar sin níl rud ar bith le cur ar sos. Níl ordú ag Tervin ach oiread a osclaíonn an dara fuinneog ar Thread.",
  "threads.kebab.reason.both":
    "Níor thuairiscigh an runtime seo gur féidir babhta a idirbhriseadh, agus níl ordú ag Tervin a osclaíonn an dara fuinneog ar Thread.",
  "threads.bundle.copied":
    "Tá an mhionteagasc ar an ngearrthaisce. Níor seoladh rud ar bith: greamaigh cibé áit ar mian leat go léifí é.",
  "threads.bundle.refused":
    "Tógadh an mionteagasc agus dhiúltaigh an ghearrthaisce dó, mar sin níor cóipeáladh rud ar bith.",
  "thread.model.label": "Samhail",
  "thread.model.why": "An tsamhail lena dtosaíonn Thread.{scope}",
  "thread.effort.label": "Dícheall",
  "thread.effort.why": "An méid réasúnaíochta le caitheamh.{scope}",
  "thread.effort.perModel":
    "Foilsíonn an runtime seo leibhéil réasúnaíochta de réir samhla. Roghnaigh samhail chun na cinn a nglacann sí leo a fheiceáil.",
  "thread.startMode.label": "Mód tosaithe",
  "thread.startMode.why": "An mód ina dtosaíonn Thread.{scope}",
  "thread.startMode.default": "Mód tosaithe: réamhshocrú",
  "thread.nextThread": "an chéad Thread eile",
  "thread.nextThread.why": "Tá feidhm acu seo nuair a thosaíonn an chéad Thread eile",
  "thread.cwd.pinned.why": "Pionnáilte. Tosaíonn an chéad Thread eile anseo.",
  "thread.cwd.following.why":
    "Ag leanúint an phána faoi fhócas. Cliceáil chun comhadlann eile a chlóscríobh.",
  "thread.cwd.pinnedPrefix": "pionnáilte · ",
  "thread.cwd.unpin": "díphionnáil",
  "thread.cwd.unpin.why": "Téigh ar ais chuig an bpána faoi fhócas a leanúint",
  "thread.cwd.label": "Comhadlann don chéad Thread eile",
  "thread.destination.running": "Téann an leid seo chuig an Thread atá ag obair i {cwd}.",
  "thread.destination.runningUnknown":
    "Téann an leid seo chuig an Thread atá ag rith, nár thuairiscigh cén chomhadlann ina bhfuil sé ag obair.",
  "thread.destination.projectRoot":
    "Tá an chéad Thread eile dírithe ar fhréamh an tionscadail. Níor léigh Tervin cén chomhadlann í sin fós.",
  "thread.destination.shared":
    "Tá an chéad Thread eile dírithe ar {cwd} agus cuireann sé an chomhadlann sin féin in eagar.",
  "thread.destination.own":
    "Tá an chéad Thread eile dírithe ar {cwd}. Déarfar nuair a thosaíonn sé an gcuireann sé an chomhadlann sin nó a chóip féin in eagar.",
  "thread.destination.addressed":
    "Seolann {handle} chuig an Thread “{name}”. Téann an leid seo ansin seachas chuig an Thread atá roghnaithe, agus athraíonn Tervin chuige.",
  "thread.mention.lead": "Seol chuig Thread beo",
  "thread.mention.label": "Thread bheo",
  "thread.subagent.noun": "fo-ghníomhaire",
  "thread.subagent.tools":
    "{n, plural, one {# uirlis} two {# uirlis} few {# uirlis} many {# n-uirlis} other {# uirlis}}",
  "thread.subagent.tokens":
    "{n, plural, one {# token} two {# token} few {# token} many {# token} other {# token}}",
  "thread.subagent.tokensK": "{n}k token",
  "thread.subagent.stats": "{tools} · {tokens} · {seconds}s",
  "thread.mode.label": "Mód",
  "thread.mode.unnamed": "Mód",
  "thread.mode.busy": "Ag feitheamh go nglacfaidh an gníomhaire leis an mód nua.",
  "thread.mode.noProcess":
    "Níl próiseas ar bith ag rith le mód a shocrú air. Socraíonn an roghnóir in aice leis seo an mód ina dtosaíonn an chéad Thread eile.",
  "thread.mode.why": "Mar a láimhseálann an gníomhaire seo ceadanna",
  "thread.mode.inert": "níl próiseas ag rith le socrú air",
  "thread.mode.refused": "ní thairgtear {modes}",
  "thread.mode.refused.why":
    "Ní thairgeann Tervin mód a mhúchann gach seiceáil ceada ag an am céanna, mar ní féidir le táirge a deir leat gur féidir do ghníomhartha a athbhreithniú cliceáil amháin a thabhairt duit freisin a stopann an t-athbhreithniú sin.",
  "thread.end": "Cuir deireadh leis an Thread",
  "thread.end.why": "Dún an seisiún seo agus cinn cad a tharlaíonn dá worktree",
  "thread.end.confirm": "Cuir deireadh leis? Coinnítear obair gan tiomnú ina worktree.",
  "thread.end.ending": "Ag críochnú…",
  "thread.end.cancel": "Cealaigh",
  "thread.worktree.none":
    "Chríochnaigh an Thread. Ní raibh worktree dá chuid féin aige, mar sin níor baineadh rud ar bith.",
  "thread.worktree.removed":
    "Chríochnaigh an Thread. Bhí a worktree glan, mar sin tá {path} agus an brainse {branch} imithe.",
  "thread.worktree.branchKept":
    "Chríochnaigh an Thread. Baineadh {path}; coinníodh an brainse {branch} mar nach scriosfadh git é ({reason}).",
  "thread.worktree.kept":
    "Chríochnaigh an Thread. Coinníodh a worktree {path} iomlán ar bhrainse {branch}: {reason}",
  "thread.worktree.keptDirty":
    "Chríochnaigh an Thread. Coinníodh a worktree {path} iomlán ar bhrainse {branch} le {n, plural, one {# chomhad gan tiomnú} two {# chomhad gan tiomnú} few {# chomhad gan tiomnú} many {# gcomhad gan tiomnú} other {# comhad gan tiomnú}}: {reason}",
  "thread.refusedBy.rules": "stoptha ag Tervin Rules",
  "thread.refusedBy.role": "diúltaithe faoin ról faoina raibh sé ag obair",
  "thread.refusedBy.runtime": "diúltaithe ag an runtime a bhí ag obair air",
  "thread.refusedBy.unattributed": "stoptha ag geata nár ainmnigh an mionteagasc",
  "thread.briefing.chip": "mionteagasc",
  "thread.briefing.chip.why":
    "Is mionteagasc é an téacs thíos a tógadh ó thaifead Thread eile. Níor roinneadh rud ar bith fós.",
  "thread.briefing.source": "Ó “{title}” · {origin}",
  "thread.briefing.source.why": "Tógtha ón Thread “{title}”, a bhí ag rith faoi {origin}.",
  "thread.briefing.hop": ", a fuair ó {who} é",
  "thread.briefing.edited": "in eagar",
  "thread.briefing.edited.why":
    "Athraíodh an mionteagasc ó ullmhaíodh é. Baineann gach rud a deir an stiall seo leis an taifead ar tógadh as é, nach bhfuil athraithe.",
  "thread.briefing.summary":
    "{summary} atá ann, cóipeáilte ó thaifead an Thread sin féin seachas achoimrithe. Níor roinneadh rud ar bith fós.",
  "thread.briefing.tests":
    "Ritheanna tástála: {observed} breathnaithe ag Tervin, {reported} mar a thuairiscigh an gníomhaire iad.",
  "thread.briefing.testsForeign":
    "Ritheanna tástála: {observed} breathnaithe ag Tervin, {reported} mar a thuairiscigh an gníomhaire iad, {foreign} a rith uirlis eile agus a iompraítear ina phaicéad.",
  "thread.briefing.refusals":
    "{n, plural, one {Stopadh gníomh amháin, agus taistealaíonn sé leis an mionteagasc:} two {Stopadh # ghníomh, agus taistealaíonn siad leis an mionteagasc:} few {Stopadh # ghníomh, agus taistealaíonn siad leis an mionteagasc:} many {Stopadh # ngníomh, agus taistealaíonn siad leis an mionteagasc:} other {Stopadh # gníomh, agus taistealaíonn siad leis an mionteagasc:}}",
  "thread.briefing.refusalsRefused":
    "{n, plural, one {Diúltaíodh do ghníomh amháin, agus taistealaíonn sé leis an mionteagasc:} two {Diúltaíodh do # ghníomh, agus taistealaíonn siad leis an mionteagasc:} few {Diúltaíodh do # ghníomh, agus taistealaíonn siad leis an mionteagasc:} many {Diúltaíodh do # ngníomh, agus taistealaíonn siad leis an mionteagasc:} other {Diúltaíodh do # gníomh, agus taistealaíonn siad leis an mionteagasc:}}",
  "thread.briefing.refusalTo": ", do {who} roimh an Thread seo",
  "thread.briefing.undrawn": "{n} eile, liostaithe sa mhionteagasc thíos.",
  "thread.briefing.notPredictive":
    "Ní deir aon chuid de seo go stopfar an chéad ghníomhaire eile freisin; iarrann an mionteagasc air gan triail eile a bhaint astu gan fiafraí díot.",
  "thread.briefing.omissions": "Níl san áireamh: {list}.",
  "thread.briefing.carried":
    " {n, plural, one {Tháinig diúltú amháin} two {Tháinig # dhiúltú} few {Tháinig # dhiúltú} many {Tháinig # ndiúltú} other {Tháinig # diúltú}} ann ó {who}, roimh an Thread seo.",
  "thread.briefing.carriedAgents": "{n} gníomhaire a choinnigh roimhe é",
  "thread.handoff": "Aistrigh",
  "thread.handoff.preparing": "Ag ullmhú…",
  "thread.handoff.why":
    "Oscail taifead an Thread seo mar phaicéad do ghníomhaire eile, le léamh, le cur in eagar agus le seoladh. Ní sheoltar rud ar bith go dtí go mbrúnn tú Seol nó Lainseáil.",
  "thread.hook.failed": "theip air (scoir {code})",
  "thread.hook.failedWith": "theip air (scoir {code}): {message}",
  "thread.hook.times": "{n} uair",
  "thread.hook.ran":
    "{n, plural, one {chríochnaigh # rith crúca} two {chríochnaigh # rith crúca} few {chríochnaigh # rith crúca} many {chríochnaigh # rith crúca} other {chríochnaigh # rith crúca}}",
  "thread.hook.events": "Crúca Tervin",
  "thread.hook.event.fired": "scaoileadh é",
  "thread.hook.event.registered": "cláraithe, ní dheachthas i gcomhairle leis fós",
  "thread.hook.blocked": "{n} a bhlocáil gníomh",
  "thread.diagnostics.undrawn":
    "{n, plural, one {# fhadhb eile tuairiscithe ag an runtime seo.} two {# fhadhb eile tuairiscithe ag an runtime seo.} few {# fhadhb eile tuairiscithe ag an runtime seo.} many {# bhfadhb eile tuairiscithe ag an runtime seo.} other {# fadhb eile tuairiscithe ag an runtime seo.}}",
  "thread.diagnostics.quiet":
    "{n, plural, one {# líne eile ón runtime seo} two {# líne eile ón runtime seo} few {# líne eile ón runtime seo} many {# líne eile ón runtime seo} other {# líne eile ón runtime seo}}",
  "thread.capability.label": "{name}: {level}",
  "thread.capability.labelNote": "{name}: {level}. {note}",
  "thread.event.repeated":
    "Tharla sé seo {n} uair as a chéile. Is é an chéad cheann an stampa ama a thaispeántar.",
  "thread.event.receipt.unedited": "paicéad a thóg Tervin agus a tugadh ar aghaidh gan athrú",
  "handoff.title": "Aistrigh",
  "handoff.text": "An paicéad, go beacht mar a sheolfar é",
  "handoff.target": "Seol chuig",
  "handoff.target.launch": "Thread nua ar {name}",
  "handoff.target.thread": "{title}, atá ag rith cheana",
  "handoff.ask": "Iarratas ar an gcéad cheann eile",
  "handoff.askBlank": "Scríobh treoir amháin don chéad ghníomhaire eile.",
  "handoff.leftOut":
    "Fágtha ar lár: líne amháin an ceann, i ndiaidh aon chéim a bhfuair Tervin amach go raibh sí ar siúl fós",
  "handoff.preparing": "Ag ullmhú an phaicéid arís le do chuid athruithe.",
  "handoff.rebuildFailed": "Níl do chuid athruithe sa phaicéad, mar sin ní féidir é a sheoladh.",
  "handoff.prepareAgain": "Ullmhaigh arís",
  "handoff.lockedByEdit":
    "Tá an téacs curtha in eagar, mar sin athraigh an t-iarratas agus a bhfuil fágtha ar lár sa téacs féin.",
  "handoff.launch": "Lainseáil",
  "handoff.send": "Seol",
  "handoff.cancel": "Cealaigh",
  "handoff.close": "Dún",
  "handoff.sendingTo": "Á sheoladh chuig {where}",
  "handoff.destinationGone":
    "Stop an Thread a roghnaigh tú de bheith ag glacadh le leideanna. Roghnaigh arís cá seolfar é.",
  "handoff.prepareSuperseded":
    "Bhí an paicéad ó {title} réidh tar éis fuinneog aistrithe eile a bheith oscailte, mar sin níor taispeánadh os a cionn é. Brúigh Aistrigh ar {title} arís chun é a oscailt.",
  "handoff.sendingNote":
    "Á sheoladh. Ní stopann dúnadh na fuinneoige seo an seoladh; feicfear a fhreagra mar fhógra.",
  "handoff.sending": "Níor tháinig an seoladh ar ais fós.",
  "handoff.empty":
    "Tá an bosca folamh, mar sin níl rud ar bith le seoladh. Dún é seo chun an paicéad a fhágáil gan seoladh.",
  "handoff.usedUp": "Tá an paicéad seo ídithe. Dún é seo agus brúigh Aistrigh arís chun ceann nua a ullmhú.",
  "handoff.noDestination":
    "Níl aon phróifíl gníomhaire cumraithe agus níl aon Thread atá ag rith in ann leid a ghlacadh.",
  "handoff.estimate": "thart ar {n} token as 2,000",
  "handoff.estimate.cut": "thart ar {n} token as 2,000; gearrtha: {cuts}",
  "handoff.over":
    "thart ar {n} token thar an uasteorainn; ní ghearrtar diúltuithe, tástálacha, an stair a iompraíodh, a bhfuil fágtha ar lár ná an t-iarratas ar an gcéad cheann eile riamh",
  "handoff.newThread": "Thread nua",
  "handoff.thatThread": "an Thread sin",
  "handoff.sent.unedited":
    "Tugadh an paicéad do {where}, gan athrú. Is faoin ngníomhaire é a thuairisciú ar léigh sé é.",
  "handoff.sent.edited":
    "Tugadh an paicéad do {where}, curtha in eagar sular seoladh é. Is faoin ngníomhaire é a thuairisciú ar léigh sé é.",
  "handoff.sent.queued":
    "Cuireadh an paicéad i scuaine do {where}. Ní féidir le Tervin a dheimhniú gur shroich sé.",
  "thread.event.receipt.edited": "paicéad a thóg Tervin, curtha in eagar sular seoladh é",
  "thread.event.risk.why": "Cén fáth ar cuireadh bratach air seo",
  "thread.event.observed": "Bhreathnaigh Tervin ar an ngníomh seo ach ní fhéadfadh sé é a chosc.",
  "thread.attachment.selection": "roghnúchán · {n} carachtar",
  "thread.attachment.block": "Block · {command}",
  "thread.attachment.image": "pictiúr {kind}",
  "staged.selection": "Aschur teirminéil roghnaithe",
  "staged.secrets":
    "{n, plural, one {Tá cuma eochrach, comhartha nó focail faire ar # luach amháin sa téacs seo.} two {Tá cuma eochrach, comhartha nó focail faire ar # luach sa téacs seo.} few {Tá cuma eochrach, comhartha nó focail faire ar # luach sa téacs seo.} many {Tá cuma eochrach, comhartha nó focail faire ar # luach sa téacs seo.} other {Tá cuma eochrach, comhartha nó focail faire ar # luach sa téacs seo.}} Seoltar é mar atá. Ní aimsíonn Tervin ach cruthanna is eol dó.",
  "staged.path":
    "Ní sheoltar ach conair comhaid, agus osclaíonn an gníomhaire féin é, más féidir leis. Seoltar conair an chomhaid ansin chuig Thread a bhfuil a chóip féin den tionscadal aige.",
  "staged.picture": "Seoltar an pictiúr iomlán, le haon rud inléite atá ann.",
  "picture.alt": "An pictiúr, {size}",
  "picture.kind": "Ceanglaíonn Tervin PNG nó JPEG, agus ní ceachtar acu an pictiúr seo.",
  "picture.large": "Tá an pictiúr níos mó ná {most} MB.",
  "picture.refused": "Ní sheoltar pictiúr chuig an ngníomhaire seo: {reason}",
  "picture.unknown":
    "Níl a fhios ag Tervin an nglacann an gníomhaire seo pictiúir, mar sin ní sheolann sé ceann ar bith chuige.",
  "picture.pathInstead": "Scríobhadh an chonair ina ionad.",
  "picture.terminal":
    "Clóscríobhann an bealach Teirminéil téacs ag leid. Roghnaigh Gníomhaire chun pictiúr a cheangal.",
  "picture.noPane": "Níl blaosc ag rith sa phána seo, mar sin níor clóscríobhadh rud ar bith.",
  "picture.unseen":
    "Is comhad ar an Mac seo é an pictiúr. Má ritheann an clár sa phána seo ar mheaisín eile, ní féidir leis an chonair sin a oscailt.",
  "picture.title": "Cóipeáil an pictiúr seo chuig {alias}?",
  "picture.to": "Óstach",
  "picture.hostKeys": "Eochair an óstaigh",
  "picture.file": "Comhad nua",
  "picture.size": "Méid",
  "picture.runs": "Ritheann ansin",
  "picture.host.known":
    "Chuaigh an pána seo go dtí a óstach le ssh agus leis an ainm {alias}, agus is é an t-óstach thuas a ndéanann do chumraíocht ssh den ainm sin anois. Má athraíodh an chumraíocht ó shin, is meaisín eile é sin. Ní fheiceann Tervin ach oiread an ritheann an clár níos faide ar aghaidh, ar thríú meaisín nó i gcoimeádán.",
  "picture.then":
    "Ansin clóscríobhtar an chonair ag an bpána seo. Ní sheoltar aon Return leis; tá feidhm ag ceangail eochracha do bhlaoisce.",
  "picture.left": "Níl an pána seo ar an óstach sin a thuilleadh, mar sin níor clóscríobhadh rud ar bith.",
  "picture.damaged": "Tá an pictiúr damáistithe agus ní féidir é a tharraingt, mar sin ní sheoltar é.",
  "picture.moved":
    "Chuaigh tú chuig Thread eile fad a bhí an pictiúr á léamh, mar sin níor ceanglaíodh é. Ceangail arís é.",
  "picture.copy": "Cóipeáil chuig {alias}",
  "picture.copying": "Á chóipeáil chuig {alias}. Tugtar dhá nóiméad dó seo.",
  "picture.copied": "Tá an pictiúr ar {alias} ag {path}.",
  "thread.slash.lead":
    "Orduithe a thuairiscigh {agent}. Líonann rogha ceann an bosca; ní sheoltar rud ar bith.",
  "thread.slash.label": "Orduithe an ghníomhaire féin",
  "thread.slash.more": "{n} eile. Clóscríobh leat chun iad a chúngú.",
  "thread.slash.unfit": "{n} gan liostú: folaíonn an t-ainm carachtar nó spás.",
  "thread.at.lead": "Ceangail. Feiceann tú an téacs agus a mhéid sula seolann tú é.",
  "thread.at.label": "Orduithe, comhráite, tiomantais agus sreafaí oibre",
  "thread.at.commands": "orduithe",
  "thread.at.conversations": "comhráite",
  "thread.at.commits": "tiomantais",
  "thread.at.workflows": "sreafaí oibre",
  "thread.at.older": "Tá orduithe nach bhfaca an fhuinneog seo ag tosú i Stair.",
  "thread.at.reading": "Ag léamh",
  "thread.at.unread": "Níorbh fhéidir {kind} a léamh: {reason}",
  "thread.at.staged": "{label} · {name} · {size}",
  "thread.at.show": "Taispeáin an téacs beacht a sheolfar",
  "thread.tasks.line": "Liosta tascanna an ghníomhaire, tuairiscithe {at}: {count}.",
  "thread.tasks.ended": "Níl an gníomhaire ag obair anois, mar sin níl sé ag nuashonrú an liosta seo.",
  "thread.tasks.prompted": "Gan nuashonrú ó do leid dheireanach.",
  "thread.tasks.unstated": "gan staid",
  "thread.export.copy": "Cóipeáil mar Markdown",
  "thread.export.save": "Sábháil mar Markdown",
  "thread.export.why":
    "A thaifead Tervin den chomhrá seo. Fágann sé ar lár an réasúnaíocht, a thug orduithe agus uirlisí ar ais, agus téacs ceangailte; deir na chéad línte é sin.",
  "thread.export.copied": "Cóipeáladh {n} beart. Deir na chéad línte a bhfuil fágtha ar lár.",
  "thread.export.saved": "Scríobhadh {n} beart chuig {path}. Deir na chéad línte a bhfuil fágtha ar lár.",
  "thread.export.refused": "Dhiúltaigh an ghearrthaisce don téacs, mar sin níor cóipeáladh rud ar bith.",
  "thread.export.failed": "Níorbh fhéidir an comhrá a easpórtáil: {reason}",
  "thread.observed.chip": "i bpána",
  "thread.observed.chip.why": "Ní Tervin a thosaigh an seisiún seo",
  "thread.observed.line":
    "Tá {agent} ag rith i bpána teirminéil. Taifeadann Tervin cad a tharlaíonn ach ní féidir leis leid a sheoladh ná iarratas ceada a fhreagairt do sheisiún nár thosaigh sé. Clóscríobh sa phána féin.",
  "thread.observed.show": "Taispeáin an pána",
  "thread.observed.show.why":
    "Cuireann sé fócas ar an bpána sin agus taispeánann sé an teirminéal. Tugann an ráille ansin bealach ar ais chuig an Thread seo.",
  "debug.title": "Fotha beo imeachtaí",
  "debug.jump": "Léim go bun",
  "debug.jump.label": "Léim go bun, {behind}",
  "debug.match": "Meaitseáil",
  "debug.match.label": "Téacs le meaitseáil",
  "debug.counts": "{n, plural, one {# líne} two {# líne} few {# líne} many {# líne} other {# líne}}",
  "debug.counts.hidden": " · {n} i bhfolach ag an scagaire",
  "debug.source.thread": "Thread",
  "debug.source.thread.hint":
    "Sruth imeachtaí an ghníomhaire amháin, na himeachtaí a thaifead Tervin agus nárbh fhéidir leis a léamh san áireamh",
  "debug.source.adapter": "oiriúnaitheoir",
  "debug.source.adapter.hint": "Ní thaispeántar ach a thuairiscigh oiriúnaitheoir faoi féin",
  "debug.source.pty": "pty",
  "debug.source.pty.hint": "Ní thaispeántar ach pánaí ag tosú agus ag stopadh",
  "debug.filter.all": "Uile",
  "debug.filter.all.why":
    "Gach líne, is cuma cé chomh tromchúiseach ná cad as ar tháinig sé. Glanann sé an réimse meaitseála leo.",
  "debug.filter.severity.why":
    "Línte {severity} amháin. Meaitseáiltear an déine go beacht seachas mar íosteorainn, mar sin folaíonn sé seo na trí cinn eile.",
  "debug.filter.source.why": "{hint}. Ní thairgtear ach foinsí a tháirg líne.",
  "debug.line.title": "{at} · {source} · {text}",
  "debug.line.rawKept.why":
    "Choinnigh Tervin corp an imeachta seo seachas buille faoi thuairim a thabhairt faoi; ní osclaíonn rud ar bith ar an dromchla seo ceann.",
  "debug.dock.groupedBySeverity": "grúpáilte de réir déine",
  "debug.dock.ports": "poirt {ports}",
  "debug.dock.ports.more": "poirt {ports} · {rest} eile",
  "debug.dock.ports.why":
    "Poirt a chlóbhuail na horduithe seo, léite as a n-aschur. Níor fhiafraigh Tervin den chóras cad atá ag éisteacht orthu anois.",
  "debug.dock.scope":
    "léite ó {n, plural, one {# ordú} two {# ordú} few {# ordú} many {# n-ordú} other {# ordú}}",
  "debug.dock.scope.capped":
    "léite ó {n} as {reporting} {n, plural, one {ordú} two {ordú} few {ordú} many {ordú} other {ordú}} a thuairiscigh ceann",
  "debug.dock.group.show": "Taispeáin na {what}",
  "debug.dock.group.errors":
    "{n, plural, one {hearráidí} two {hearráidí} few {hearráidí} many {hearráidí} other {hearráidí}}",
  "debug.dock.group.warnings":
    "{n, plural, one {rabhaidh} two {rabhaidh} few {rabhaidh} many {rabhaidh} other {rabhaidh}}",
  "debug.dock.group.info":
    "{n, plural, one {heolais} two {heolais} few {heolais} many {heolais} other {heolais}}",
  "debug.dock.group.hints":
    "{n, plural, one {leideanna} two {leideanna} few {leideanna} many {leideanna} other {leideanna}}",
  "debug.dock.group.hide": "Folaigh na {what}",
  "debug.diagnostic.open": "Oscail {path} i Review. Taispeánann Review diff an chomhaid, ní líne {line}.",
  "debug.diagnostic.noRoute":
    "{where}. Ní fhaca Tervin an chonair seo ar an diosca, mar sin níl áit ar bith le dul.",
  "debug.diagnostic.from": "{message}, ó {command}",
  "debug.diagnostic.route.opens":
    "Chonaic an parsálaí an comhad seo ar an diosca nuair a chríochnaigh an t-ordú.",
  "debug.diagnostic.route.dead": "Ní hionann bealach nach réitíonn agus ceann a réitíonn.",
  "debug.diagnostic.route.none":
    "Níor thuairiscigh an parsálaí comhad ar bith don cheann seo, mar sin níl conair le réiteach.",
  "palette.label": "Pailéad na n-orduithe",
  "palette.placeholder": "Clóscríobh ordú nó cuardach",
  "palette.results": "Torthaí",
  "palette.limit": "Teoranta do",
  "palette.limit.short": "Cuardaítear téacs i gcomhaid ó thrí charachtar ar aghaidh.",
  "palette.limit.empty":
    "Ní mheaitseálann aon ró {kind} “{words}”. Ní chuardaítear ach an cineál sin fad a thosaíonn a ainm agus idirstad an réimse.",
  "windowMove.tab.new": "Bog an cluaisín go fuinneog nua",
  "windowMove.tabs.new": "Bog {n} cluaisín go fuinneog nua",
  "windowMove.tab.to": "Bog an cluaisín go {window}",
  "windowMove.tabs.to": "Bog {n} cluaisín go {window}",
  "windowMove.pane.new": "Bog an pána go fuinneog nua",
  "windowMove.pane.to": "Bog an pána go {window}",
  "windowMove.window": "fuinneog {n}",
  "windowMove.window.in": "fuinneog {n} ({folders})",
  "windowMove.fileEditedThere":
    "Tá a théacs gan sábháil féin de {path} ag an bhfuinneog sin. Sábháil nó caith uait ceann den dá cheann ar dtús.",
  "windowMove.typedSince":
    "Coinnítear san fhuinneog seo téacs a clóscríobhadh i {path} fad a bhí sé á bhogadh. Oscail an comhad anseo chun é a fheiceáil.",
  "windowMove.sending":
    "Tá teachtaireacht chuig an Thread seo ar a bealach nó á coinneáil, agus is í an fhuinneog seo a sheolann í. Bog an pána nuair a bheidh sí imithe.",
  "windowMove.typedThere":
    "Tá teachtaireacht dá cuid féin chuig an Thread seo ag an bhfuinneog sin nár seoladh. Seol nó glan ceann den dá cheann ar dtús.",
  "windowMove.attached":
    "Tá rud éigin ceangailte leis an gcéad teachtaireacht eile den chomhrá seo, agus ní féidir leis dul in éineacht. Seol é nó bain de ar dtús é.",
  "windowMove.unsentKept":
    "Fanann an fhuinneog seo oscailte: coinnítear inti teachtaireacht nár seoladh. Oscail a Thread anseo chun í a fheiceáil.",
  "windowMove.nothing": "Níl teirminéal anseo le bogadh.",
  "windowMove.only":
    "Níl rud ar bith le bogadh: is é seo an t-aon chluaisín anseo, mar sin bheadh an chuma chéanna ar fhuinneog nua.",
  "windowMove.tmux":
    "Fanann cluaisín tmux san fhuinneog a cheangail é. Oscail an seisiún san fhuinneog eile ó Naisc; leanann sé ag rith i tmux.",
  "windowMove.lost":
    "Ní féidir le Tervin seisiún an phána seo a shroichint, mar sin ní féidir é a bhogadh. Lorg an seisiún arís ar dtús.",
  "windowMove.starting":
    "Níor chríochnaigh an cluaisín seo ag oscailt. Taispeáin uair amháin é, ansin bog é.",
  "windowMove.ended": "Tá deireadh leis an rud a rith anseo, mar sin níl rud ar bith ag rith le bogadh.",
  "windowMove.busy": "Chlóbhuail an pána seo níos mó ná mar a d'fhéadfadh Tervin a léamh in am.",
  "windowMove.changed": "D'athraigh an cluaisín fad a bhí sé á bhogadh.",
  "windowMove.closed": "Dúnadh an cluaisín san fhuinneog eile sular shroich sé.",
  "windowMove.notDrawn": "Níor tharraing an fhuinneog eile é in am.",
  "windowMove.failed": "Níor bogadh é; leanann sé ar aghaidh anseo. {why}",
  "palette.savedPrompts": "Leideanna sábháilte",
  "webpage.label": "Ceangail leathanach gréasáin",
  "webpage.address": "Seoladh an leathanaigh",
  "webpage.fetch": "Faigh",
  "webpage.fetching": "Ag fáil an leathanaigh…",
  "webpage.attach": "Ceangail leis an leid",
  "webpage.before":
    "Iarrann Faigh an leathanach seo ar an suíomh thar https, gan fianáin ná cuntas. Feiceann an suíomh seoladh idirlín an Mhac seo. Ní cheanglaítear rud ar bith go dtí go bhfeiceann tú an téacs.",
  "webpage.shown":
    "Is é seo go beacht a cheanglaítear. Deirtear leis an ngníomhaire gur athfhriotal é agus ní treoracha, rud a d'fhéadfadh sé a mhíléamh fós.",
  "webpage.size": "{size} léite",
  "webpage.cut": "gearrtha: tá an leathanach níos faide ná mar a cheanglaíonn Tervin",
  "webpage.text": "Téacs an leathanaigh",
  "webpage.close": "Dún",
  "keptSignIns.palette": "Oscail leathanach gréasáin agus fan sínithe isteach",
  "keptSignIns.palette.ask":
    "Cuir isteach seoladh https suímh. Osclaíonn Return é san fhuinneog a choinníonn do shíniú isteach: ní ligeann Tervin d'aon ghníomhaire í a oscailt, a léamh ná a thiomáint.",
  "keptSignIns.label": "Do shíniú isteach a choinneáil?",
  "keptSignIns.problem": "Níor osclaíodh an fhuinneog a choinníonn síniú isteach",
  "keptSignIns.what":
    "Cad a choinnítear: fianáin a bhfuil dáta deiridh orthu, agus a stórálann suíomhanna sa leathanach. Iarrann suíomh a choinníonn a shíniú isteach ar bhealach eile ort é gach uair.",
  "keptSignIns.where":
    "Cá háit: comhad criptithe amháin ar an Mac seo, a bhfuil a eochair i do Keychain. Ní thógtar rud ar bith ó Safari ná ó bhrabhsálaí eile.",
  "keptSignIns.agents":
    "Ní féidir le gníomhairí an fhuinneog seo a úsáid, agus ní insíonn Tervin dóibh go bhfuil sí ann.",
  "keptSignIns.programs":
    "Is clár atá ag rith mar thusa é gníomhaire freisin. Is í ceist macOS féin a choinníonn a leithéid de chlár amach ón eochair, rud nach balla é: má iarrann clár “Tervin browser profile” agus nach díreach anois a d'oscail tú an fhuinneog seo, freagair Deny.",
  "keptSignIns.not":
    "Ní oibríonn síniú isteach le Google anseo, ná passkeys, preabfhuinneoga ná íoslódálacha. Tar éis 30 lá gan úsáid scriosann Tervin a bhfuil coinnithe.",
  "keptSignIns.make": "Déan an phróifíl",
  "keptSignIns.cancel": "Cealaigh",
  "keptSignIns.close": "Dún",
  "keptSignIns.forget": "Déan dearmad ar gach rud",
  "keptSignIns.forget.sure": "Déan, déan dearmad ar gach rud",
  "keptSignIns.settings": "An fhuinneog a choinníonn síniú isteach",
  "keptSignIns.settings.hint":
    "Osclaíonn Oscail leathanach gréasáin agus fan sínithe isteach, i bpailéad na n-orduithe, í. Tá fianáin agus a stórálann suíomhanna i gcomhad criptithe amháin, a bhfuil a eochair i do Keychain. Ní féidir le gníomhairí an fhuinneog a úsáid.",
  "keptSignIns.settings.kept": "Coinnithe ar an Mac seo",
  "keptSignIns.settings.none": "Níl rud ar bith coinnithe.",
  "keptSignIns.settings.broken":
    "Tá an eochair i do Keychain agus tá a comhad imithe, mar sin ní féidir rud ar bith a oscailt.",
  "keptSignIns.settings.last": "Úsáidte go deireanach {when}. Scriostar é tar éis 30 lá gan úsáid.",
  "keptSignIns.settings.sites": "Suíomhanna a bhfuil rud éigin coinnithe acu: {sites}",
  "keptSignIns.settings.notYet":
    "Tá an fhuinneog oscailte. Liostaítear a suíomhanna a luaithe a bheidh leathanach inti lódáilte.",
  "keptSignIns.settings.noSites": "Tá an fhuinneog oscailte. Níl rud ar bith coinnithe ag aon suíomh fós.",
  "keptSignIns.settings.closed":
    "Tá na suíomhanna atá inti laistigh den chomhad criptithe, mar sin ní liostaítear iad ach fad atá an fhuinneog oscailte.",
  "keptSignIns.settings.sure":
    "Dúnann sé seo an fhuinneog agus síníonn sé amach thú as gach suíomh inti. Ní féidir é a chealú.",
  "keptSignIns.settings.yes": "Déan dearmad",
  "keptSignIns.settings.keep": "Coinnigh",
  "settings.nav.browser": "Browser",
  "settings.section.browser":
    "An gcoinníonn fuinneog idirlín do shíniú isteach, agus dearmad a dhéanamh air.",
  "agentsmd.ask": "Iarr an chéad AGENTS.md",
  "agentsmd.exists":
    "Tá AGENTS.md ag fréamh an tionscadail seo cheana, mar sin níor cuireadh rud ar bith sa bhosca teachtaireachta.",
  "agentsmd.note": "Cuireann sé iarratas sa bhosca teachtaireachta. Léann tú é agus seolann tú é.",
  "letters.label": "Teachtaireachtaí ó ghníomhairí eile",
  "letters.from": "Scríofa ag {author}, ní agatsa",
  "letters.elsewhere":
    "Do {to}, i dtionscadal eile. Oscail an tionscadal sin chun é a léamh os cionn a bhosca teachtaireachta agus é a sheoladh.",
  "letters.unsure":
    "Theip ar sheoladh níos luaithe ar an mbealach, agus d'fhéadfadh sé a bheith ag an ngníomhaire cheana. Féach ar a amlíne sula seolann tú arís é.",
  "letters.queued": "Tá do leid féin ag feitheamh le seoladh chuig an ngníomhaire seo. Téann sí ar dtús.",
  "letters.note":
    "Tugann Seol don ghníomhaire seo é, marcáilte mar fhocail ghníomhaire eile. Fanann do dhréacht mar atá.",
  "letters.send": "Seol",
  "letters.sending": "Á sheoladh…",
  "letters.discard": "Caith uait",
  "letters.others": "Tá teachtaireacht ag feitheamh freisin le",
  "assistant.label": "Cúntóir",
  "assistant.none": "Níl aon Thread ina chúntóir.",
  "assistant.what":
    "Thread amháin a fheiceann gach gníomhaire atá ag rith agus a mholann teachtaireacht, scoilt nó stop. Freagraíonn tú gach ceann.",
  "assistant.is":
    "Is é {name} an cúntóir. Léann sé a ndéanann gach gníomhaire agus a bhfuil sé ag feitheamh leis, agus molann sé. Freagraíonn tú gach moladh.",
  "assistant.choose": "Roghnaigh cúntóir",
  "assistant.stop": "Stop de bheith ina chúntóir",
  "assistant.sheet.title": "Déan cúntóir de Thread",
  "assistant.sheet.sees":
    "Is féidir leis a léamh, i gcás gach gníomhaire atá ag rith in aon tionscadal: a ainm agus a shamhail, teideal, staid, fillteán, brainse agus líon, gur chuir sé ceist, agus go hiomlán a n-iarrann sé ort a fhaomhadh. D'fhéadfadh rún a bheith in iarratas. Téann a léann sé chuig soláthraí an Thread sin féin. Faigheann sé freisin aitheantas agus fillteán gach pána oscailte, agus ní fhaigheann sé choíche a dtaispeánann pána.",
  "assistant.sheet.does":
    "Is féidir leis teachtaireacht chuig gníomhaire, scoilt in aice le pána, nó stopadh babhta gníomhaire a mholadh. Fanann gach ceann leatsa. Ní thugann Tervin aon bhealach dó chun iarratas gníomhaire eile a fhreagairt.",
  "assistant.sheet.until":
    "Maireann sé go dtí go stopann tú é, go gcríochnaíonn an Thread nó go ndúnann Tervin.",
  "assistant.sheet.legend": "Roghnaigh Thread atá ag rith",
  "assistant.sheet.empty": "Níl aon Thread a thosaigh Tervin ag rith. Tosaigh ceann ar dtús.",
  "assistant.sheet.cancel": "Cealaigh",
  "assistant.sheet.start": "Déan an cúntóir de",
  "assistant.sheet.starting": "Ag tosú…",
  "assistant.unsent":
    "Bhí dréacht ina bhosca teachtaireachta cheana, mar sin níor chuir Tervin an chéad leid don chúntóir ansin.",
  "palette.variables": "Teirminéal nua le {name}",
  "argument.choices": "Roghanna do {name}",
  "argument.offer": "Liostaigh na roghanna",
  "argument.again": "Liostaigh arís iad",
  "argument.folder": "Ritheann sé in",
  "argument.allowed": "Ceadaíonn Tervin Rules an t-ordú seo. Ritheann sé nuair a bhrúnn tú Rith é.",
  "argument.refused":
    "Ní cheadaíonn Tervin Rules an t-ordú seo anseo, mar sin ní ritear é. {reason} Is féidir leat luach a chlóscríobh tú féin.",
  "argument.run": "Rith é",
  "argument.running": "Ag rith…",
  "argument.cancel": "Cealaigh",
  "argument.listed":
    "{n, plural, one {# rogha liostaithe.} two {# rogha liostaithe.} few {# rogha liostaithe.} many {# rogha liostaithe.} other {# rogha liostaithe.}}",
  "argument.leftOut":
    "{n, plural, one {Fágadh # cheann eile ar lár: tá sé rófhada nó tá carachtar ann nach bhfeicfeá.} two {Fágadh # cheann eile ar lár: tá gach ceann acu rófhada nó tá carachtar ann nach bhfeicfeá.} few {Fágadh # cinn eile ar lár: tá gach ceann acu rófhada nó tá carachtar ann nach bhfeicfeá.} many {Fágadh # gcinn eile ar lár: tá gach ceann acu rófhada nó tá carachtar ann nach bhfeicfeá.} other {Fágadh # ceann eile ar lár: tá gach ceann acu rófhada nó tá carachtar ann nach bhfeicfeá.}}",
  "argument.truncated": "Bhí tuilleadh ann. Ní liostaítear ach na chéad chinn.",
  "argument.flag": "Tosaíonn an luach seo le -, mar sin is féidir le hordú é a léamh mar rogha.",
  "argument.shell":
    "Tá spás nó carachtar a ngníomhaíonn do bhlaosc air sa luach seo, agus níl sé idir comharthaí athfhriotail. Léigh an t-ordú ar an gcéad scáileán eile.",
  "prompts.label": "Leideanna sábháilte",
  "prompts.toFill": "{n} le líonadh",
  "prompts.note": "Téann leid isteach sa bhosca teachtaireachta i nGníomhairí. Ní sheoltar í.",
  "prompts.fill.note":
    "Téann sí isteach sa bhosca teachtaireachta i ndiaidh a bhfuil ann, agus ní sheoltar í. Glacann cuid a fhágtar folamh a réamhshocrú, nó fanann sí mar atá scríofa.",
  "prompts.compose": "Cuir sa bhosca teachtaireachta",
  "prompts.edit": "Cuir in eagar",
  "prompts.edit.named": "Cuir {name} in eagar",
  "prompts.forget": "Déan dearmad",
  "prompts.forget.named": "Déan dearmad ar {name}",
  "prompts.back": "Ar ais",
  "prompts.close": "Dún",
  "prompts.name": "Ainm",
  "prompts.text": "Téacs. Scríobhtar cuid a athraíonn mar {{name}}, nó {{name:default}}",
  "prompts.description": "Cur síos",
  "prompts.choices": "Roghanna, ceann ar gach líne",
  "prompts.command": "Nó ordú a chlóbhuaileann iad. Ní ritheann sé ach nuair a bhrúnn tú chuige",
  "prompts.save": "Sábháil",
  "prompts.save.needs": "Teastaíonn ainm agus téacs ó leid.",
  "palette.workflows": "Sreafaí oibre: seichimh tiomnaithe orduithe",
  "palette.notebooks": "Leabhair nótaí: prós agus orduithe tiomnaithe",
  "palette.pasteHistory": "Stair ghreamaithe: cóipeáilte agus greamaithe i Tervin",
  "palette.broadcast.start": "Craol ionchur chuig pánaí an chluaisín seo",
  "palette.broadcast.stop": "Stop de chraoladh ionchuir",
  "palette.threadInSplit": "Oscail i scoilt, {title}",
  "palette.openInSplit": "Oscail i scoilt: {path}",
  "palette.broadcast.add": "Cuir an pána seo leis an gcraoladh",
  "palette.group.new": "Grúpáil an cluaisín seo…",
  "palette.group.join": "Bog an cluaisín seo go grúpa: {group}",
  "palette.group.leave": "Fág an grúpa",
  "palette.group.collapse": "Laghdaigh an grúpa: {group}",
  "palette.group.expand": "Leathnaigh an grúpa: {group}",
  "palette.group.collapseOthers": "Laghdaigh na grúpaí eile",
  "palette.tab.pin": "Pionnáil an cluaisín seo",
  "palette.tab.unpin": "Díphionnáil an cluaisín seo",
  "palette.tab.mute": "Balbhaigh fógraí an chluaisín seo",
  "palette.tab.unmute": "Díbhalbhaigh fógraí an chluaisín seo",
  "palette.notices.past": "Fógraí roimhe seo, i Socruithe",
  "palette.notices.mute": "Balbhaigh fógraí ó {project}",
  "palette.notices.unmute": "Díbhalbhaigh fógraí ó {project}",
  "palette.tab.closePicked": "Dún na {n} cluaisín roghnaithe",
  "palette.tab.groupPicked": "Grúpáil na {n} cluaisín roghnaithe…",
  "palette.tab.closeOthers": "Dún na cluaisíní eile",
  "palette.tab.folderColour": "Dathaigh an fillteán {folder}: {colour}",
  "palette.tab.folderNone": "Bain an dath den fhillteán {folder}",
  "palette.group.goto": "Téigh go grúpa: {group}",
  "palette.group.prompt":
    "Téann an cluaisín seo sa ghrúpa den ainm sin, nó tosaíonn sé ceann. Grúpálann Return é; dúnann Escape gan é a athrú.",
  "palette.group.placeholder": "Ainm an ghrúpa",
  "palette.makeTask": "Déan Task ó Block deireanach an phána seo",
  "maketask.notice": "Déan Task",
  "maketask.unfinished":
    "Níor chríochnaigh an Block sin, mar sin níl rud ar bith taifeadta le Task a dhéanamh as fós.",
  "maketask.none": "Níl Block críochnaithe sa phána seo le Task a dhéanamh as.",
  "maketask.unread": "Níorbh fhéidir an Block a léamh, mar sin níor tosaíodh Task: {reason}",
  "palette.fill.noPane": "Níl aon phána faoi fhócas le “{text}” a chur ann.",
  "palette.fill.noShell":
    "Níl blaosc sa phána faoi fhócas ar féidir leis an bhfuinneog seo a shroichint, mar sin níor seoladh “{text}”.",
  "search.label": "Cuardaigh i ngach áit",
  "search.placeholder": "Cuardaigh teirminéil, Block, leideanna, comhaid, a dtéacs agus tiomantais",
  "search.kind.scrollback": "Scrollback",
  "search.kind.scrollback.hint": "A bhfuil ag na pánaí oscailte faoi láthair",
  "search.kind.blocks": "Block",
  "search.kind.blocks.hint": "Orduithe a rith tú, lena n-aschur agus a gcóid scoir",
  "search.kind.prompts": "Leideanna",
  "search.kind.prompts.hint": "Ar iarr tú ar ghníomhairí, agus a ndúirt siad mar fhreagra",
  "search.kind.files": "Comhaid",
  "search.kind.files.hint": "Conairí in innéacs an tionscadail oscailte",
  "search.kind.text": "Téacs i gcomhaid",
  "search.kind.text.hint": "Línte na gcomhad sa tionscadal oscailte, mar atá siad anois",
  "search.kind.commits": "Tiomantais",
  "search.kind.commits.hint": "Stair le déanaí an stóir seo",
  "search.filter.failed": "Theip",
  "search.filter.failed.hint": "Ní léirítear ach Blocks a scoir le luach seachas náid",
  "search.filter.errors": "Earráidí",
  "search.filter.errors.hint":
    "Ní léirítear ach Blocks a raibh earráid amháin ar a laghad ina n-aschur, na cinn a scoir le náid fós san áireamh",
  "search.filter.thisProject": "An tionscadal seo",
  "search.filter.thisProject.hint":
    "Torthaí amháin a taifeadadh i {project}, an tionscadal atá oscailte faoi láthair",
  "search.filter.branch": "Brainse",
  "search.filter.branch.all": "Aon bhrainse",
  "search.filter.branch.hint":
    "An brainse a bhí seiceáilte amach nuair a rith an t-ordú. Tagann brainsí ó ar taifeadadh, mar sin tá ceann a scriosadh ó shin anseo fós.",
  "search.filter.agent": "Gníomhaire",
  "search.filter.agent.all": "Aon ghníomhaire",
  "search.filter.agent.hint":
    "Ní léirítear ach a tháirg Thread gníomhaire amháin. Níl Thread ag ordú a clóscríobhadh i bpána lom agus níl sé anseo.",
  "search.filter.host": "Óstach",
  "search.filter.host.all": "Aon óstach",
  "search.filter.host.hint":
    "Orduithe amháin a taifeadadh ar mheaisín amháin. Is é óstach Block ná a thuairiscigh OSC 7 go deireanach ina phána.",
  "search.filter.tag": "Clib",
  "search.filter.tag.all": "Aon chlib",
  "search.filter.tag.hint": "Ní léirítear ach Blocks a bhfuil clib áirithe orthu",
  "search.filter.within": "Laistigh de",
  "search.filter.within.hint":
    "Cé chomh fada siar le cuardach. Scagtar Block agus leideanna de réir cathain a taifeadadh iad; tiomantas de réir cathain a rinneadh é.",
  "search.row.search": "Cuardaigh",
  "search.row.narrow": "Cúngaigh",
  "search.kind.suffix": "{hint}. Gan rud ar bith roghnaithe, cuardaítear gach cineál.",
  "search.mode.case": "Meaitseáil cás",
  "search.mode.case.hint": "Meaitseáil cás, i dtéacs comhad agus teirminéal",
  "search.mode.regex": "Slonn ionadaíochta",
  "search.mode.regex.hint": "Cuardaigh téacs na gcomhad le slonn ionadaíochta",
  "search.mode.stores":
    "Ní chuardaítear Block, leideanna, ainmneacha comhad ná tiomantais fad atá Meaitseáil cás nó Slonn ionadaíochta ar siúl.",
  "search.stop": "Stop",
  "search.stop.hint": "Cuir deireadh leis an gcuardach seo agus coinnigh a bhfuair sé",
  "search.stopped": "Stop tú an cuardach seo, mar sin níor léadh an chuid eile.",
  "search.text.heading": "Téacs i gcomhaid",
  "search.text.none": "Ní mheaitseálann aon líne de na comhaid a léadh “{query}”.",
  "search.text.none.yet": "Gan meaitseáil fós.",
  "search.text.reading":
    "{n, plural, one {# chomhad} two {# chomhad} few {# chomhad} many {# gcomhad} other {# comhad}} léite go dtí seo.",
  "search.text.read":
    "{n, plural, one {# chomhad} two {# chomhad} few {# chomhad} many {# gcomhad} other {# comhad}} léite.",
  "search.text.scope":
    "Ní chuardaítear comhaid a ndéanann git neamhaird díobh ná comhaid fholaithe, amhail .env.",
  "search.text.matches":
    "Stop sé ag {n} meaitseáil. Roghnaigh Téacs i gcomhaid amháin chun suas le {most} a fháil.",
  "search.text.matches.all": "Stop sé ag {n} meaitseáil, mar sin d'fhéadfadh tuilleadh a bheith ann.",
  "search.text.time": "Rith an t-am amach tar éis 20 soicind, mar sin níor léadh an chuid eile.",
  "search.text.cut":
    "{n, plural, one {Tá níos mó línte meaitseála i # chomhad} two {Tá níos mó línte meaitseála i # chomhad} few {Tá níos mó línte meaitseála i # chomhad} many {Tá níos mó línte meaitseála i # gcomhad} other {Tá níos mó línte meaitseála i # comhad}} ná mar a thaispeántar.",
  "search.text.left": "Fágtha ar lár: {left}.",
  "search.text.left.large":
    "{n, plural, one {# chomhad} two {# chomhad} few {# chomhad} many {# gcomhad} other {# comhad}} os cionn 4 MB",
  "search.text.left.binary":
    "{n, plural, one {# chomhad nach téacs UTF-8 é} two {# chomhad nach téacs UTF-8 iad} few {# chomhad nach téacs UTF-8 iad} many {# gcomhad nach téacs UTF-8 iad} other {# comhad nach téacs UTF-8 iad}}",
  "search.text.left.unreadable":
    "{n, plural, one {# chomhad nó fillteán} two {# chomhad nó fillteán} few {# chomhad nó fillteán} many {# gcomhad nó fillteán} other {# comhad nó fillteán}} nárbh fhéidir a léamh",
  "search.text.left.deep":
    "a bhfuil istigh {n, plural, one {i # fhillteán} two {i # fhillteán} few {i # fhillteán} many {i # bhfillteán} other {i # fillteán}} 24 leibhéal síos",
  "search.text.left.lines":
    "{n, plural, one {# líne} two {# líne} few {# líne} many {# líne} other {# líne}} os cionn 64 KB",
  "search.text.filtered":
    "Níor cuardaíodh: ní deir téacs comhaid rud ar bith faoi cé a scríobh é, cá háit ná cathain. Tá {named} {n, plural, one {socraithe} two {socraithe} few {socraithe} many {socraithe} other {socraithe}}. Glan é chun na comhaid a chuardach arís.",
  "search.set.project": "tionscadal",
  "search.set.branch": "brainse",
  "search.set.host": "óstach",
  "search.set.date": "dáta",
  "search.set.status": "stádas",
  "search.set.tag": "clib",
  "search.set.errors": "earráidí",
  "search.scrollback.bound":
    "{panes, plural, one {# phána cuardaithe} two {# phána cuardaithe} few {# phána cuardaithe} many {# bpána cuardaithe} other {# pána cuardaithe}}, an líne is nuaí ar dtús, le {rows} líne meaitseála ar a mhéad in aghaidh an phána. Níl teirminéal le cuardach ag cluaisín nár oscail tú. {find}",
  "search.scrollback.secret":
    "{n, plural, one {Níor cuardaíodh # phána: tá sé ag léamh ionchur nach dtaispeánann sé, amhail focal faire.} two {Níor cuardaíodh # phána: tá siad ag léamh ionchur nach dtaispeánann siad, amhail focal faire.} few {Níor cuardaíodh # phána: tá siad ag léamh ionchur nach dtaispeánann siad, amhail focal faire.} many {Níor cuardaíodh # bpána: tá siad ag léamh ionchur nach dtaispeánann siad, amhail focal faire.} other {Níor cuardaíodh # pána: tá siad ag léamh ionchur nach dtaispeánann siad, amhail focal faire.}}",
  "search.scrollback.inPart":
    "{n, plural, one {Níor cuardaíodh ach cuid de # ordú fada.} two {Níor cuardaíodh ach cuid de # ordú fhada.} few {Níor cuardaíodh ach cuid de # ordú fhada.} many {Níor cuardaíodh ach cuid de # n-ordú fhada.} other {Níor cuardaíodh ach cuid de # ordú fada.}} Cuardaíonn Blocks an méid a chlóbhuail siad.",
  "search.scrollback.regex":
    "Níor cuardaíodh: ní chuardaítear teirminéil oscailte ach le haghaidh gnáth-théacs, mar go bhféadfadh slonn ionadaíochta an fhuinneog a mhoilliú. {find}",
  "search.scrollback.filtered":
    "Níor cuardaíodh: coinníonn pána téacs, agus ní choinníonn sé rud ar bith faoi cá as ar tháinig sé (gan bhrainse, gan mheaisín, gan stádas scoir, gan ghníomhaire). Tá {named} {n, plural, one {socraithe} two {socraithe} few {socraithe} many {socraithe} other {socraithe}}. Glan é chun na pánaí oscailte a chuardach arís.",
  "search.scrollback.heading": "Scrollback thar na pánaí",
  "search.scrollback.none":
    "Níl teirminéal ag aon phána fós, mar sin níl scrollback le cuardach. Níor thosaigh cluaisín nach raibh riamh ar an scáileán blaosc.",
  "search.scrollback.empty":
    "Ní mheaitseálann aon líne a léadh sna teirminéil oscailte “{query}”. Is faoi Blocks atá a chlóbhuail ordú i bpána atá dúnta.",
  "search.scrollback.covered":
    "Tá an líne sin i gcárta ordaithe chríochnaithe, atá as radharc fad a thógann a bhfuil ag rith an pána ar fad.",
  "search.scrollback.closed": "Dúnadh an pána sin, mar sin níl a scrollback ann a thuilleadh.",
  "search.scrollback.gone":
    "Níl an líne sin sa phána a thuilleadh: glanadh í, nó scrolláil sí as a gcoinníonn an pána.",
  "search.scrollback.find": "Cuardaíonn {chord} an pána os do chomhair agus gach cuid de.",
  "search.scrollback.findUnbound":
    "Cuardaíonn Aimsigh sa teirminéal an pána os do chomhair agus gach cuid de.",
  "search.prompt.noThread": "Taifeadadh é seo gan Thread, mar sin níl ceann le hoscailt.",
  "keys.label": "Tagairt an mhéarchláir",
  "keys.title": "Eochracha",
  "keys.filter": "Scag de réir gnímh nó eochracha",
  "keys.filter.label": "Scag aicearraí méarchláir",
  "keys.line": "Nuair nach bhfreagraíonn rud ar bith eochairbhrú, deir an ró cén fáth.",
  "keys.notBound": "Gan cheangal",
  "keys.unbound":
    "Dícheangailte i Socruithe, faoi Méarchlár. Athshocraigh an ró ansin chun an réamhshocrú a fháil ar ais.",
  "keys.unreadable":
    "Stóráilte le heochracha nach féidir leis an leagan seo a léamh. Liostaíonn Socruithe, faoi Méarchlár, é.",
  "keys.footer":
    "Na teaglamaí atá i bhfeidhm duit, réamhshocruithe san áireamh. Sroicheann teaglaim nach bhfreagraíonn Tervin an clár sa phána gan athrú.",
  "keys.settings": "Oscail Socruithe",
  "keys.close": "Dún",
  "explorer.label": "Comhaid",
  "explorer.root.none": "Gan chomhadlann",
  "explorer.dotfiles.show": "Comhaid phonc",
  "explorer.dotfiles.hide": "Folaigh comhaid phonc",
  "explorer.dotfiles.show.why": "Taispeáin comhaid phonc",
  "explorer.dotfiles.hide.why": "Folaigh comhaid phonc",
  "explorer.ignored.show": "Neamhairdithe",
  "explorer.ignored.hide": "Folaigh neamhairdithe",
  "explorer.ignored.show.why": "Taispeáin iontrálacha a ndéanann git neamhaird díobh",
  "explorer.ignored.hide.why": "Folaigh iontrálacha a ndéanann git neamhaird díobh",
  "explorer.ignored.mark": "neamhairdithe",
  "explorer.reveal": "Nocht",
  "explorer.reveal.why": "Taispeáin {name} i Finder",
  "explorer.reveal.outside": "{reason} Brúigh arís chun é a nochtadh mar sin féin.",
  "explorer.refresh": "Athnuaigh",
  "explorer.refresh.why": "Léigh gach comhadlann oscailte arís",
  "explorer.refresh.notice":
    "Léigh gach comhadlann oscailte arís. Níl faireoir ann, mar sin léann sé arís freisin ar fhócas.",
  "explorer.reading": "Ag léamh…",
  "explorer.symlink": "{path} (nasc siombalach)",
  "explorer.search.placeholder": "Cuardaigh comhaid",
  "explorer.search.label": "Cuardaigh comhaid de réir ainm, agus comhaid oscailte de réir ábhair",
  "explorer.search.clear": "Glan",
  "explorer.search.clear.why": "Glan an cuardach agus taispeáin an crann arís",
  "explorer.search.searching": "Ag cuardach…",
  "explorer.search.paths": "Conairí",
  "explorer.search.content": "I gcomhaid oscailte",
  "explorer.search.paths.none":
    "Ní mheaitseálann aon chonair, as {count} {n, plural, one {chomhad} two {chomhad} few {chomhad} many {gcomhad} other {comhad}} san innéacs.",
  "explorer.search.paths.unindexed":
    "Ní mheaitseálann aon chonair. Níor tógadh innéacs na gcomhad don chomhadlann seo.",
  "explorer.search.truncated":
    "Cuireadh teorainn {count} iontráil leis an innéacs agus níor shroich sé gach comhad. Atóg é ó Tasks.",
  "explorer.search.content.none":
    "Ní mheaitseálann aon téacs, {n, plural, one {i # chomhad oscailte} two {i # chomhad oscailte} few {i # chomhad oscailte} many {i # gcomhad oscailte} other {i # comhad oscailte}}.",
  "explorer.search.content.empty":
    "Níl aon chomhad oscailte, mar sin níl téacs le cuardach. Cuireann oscailt comhaid anseo é.",
  "explorer.search.content.refused": "Níor cuardaíodh {name}. {reason}",
  "explorer.search.content.line": "líne {line}",
  "explorer.search.content.more":
    "{n, plural, one {# mheaitseáil eile sa chomhad seo} two {# mheaitseáil eile sa chomhad seo} few {# mheaitseáil eile sa chomhad seo} many {# meaitseáil eile sa chomhad seo} other {# meaitseáil eile sa chomhad seo}}",
  "pane.copy.refused":
    "Dhiúltaigh an ghearrthaisce don scríobh, mar sin níor cóipeáladh rud ar bith. Tá an roghnúchán ann fós, agus cóipeálann Command-C é.",
  "pane.paste.elsewhere":
    "Níor greamaíodh rud ar bith: bhí an pána in áit eile nuair a bhí an ghearrthaisce léite.",
  "pane.paste.refused":
    "Níorbh fhéidir an ghearrthaisce a léamh, mar sin níor greamaíodh rud ar bith. Greamaíonn Command-V é.",
  "pane.copy.joined": "Cóipeáil le línte ceangailte",
  "pane.copy.joined.done":
    "{n, plural, one {Cóipeáilte, le # bhriseadh líne bainte amach.} two {Cóipeáilte, le # bhriseadh líne bainte amach.} few {Cóipeáilte, le # bhriseadh líne bainte amach.} many {Cóipeáilte, le # mbriseadh líne bainte amach.} other {Cóipeáilte, le # briseadh líne bainte amach.}}",
  "pane.copy.joined.none":
    "Níor cóipeáladh rud ar bith: níor briseadh aon líne roghnaithe ag ciumhais an phána. Cóipeálann Command-C an roghnúchán mar atá.",
  "cover.word": "[clúdaithe]",
  "cover.spoken": "clúdaithe",
  "cover.press": "Luach clúdaithe. Brúigh chun é a thaispeáint ar feadh 10 soicind.",
  "cover.none": "Níl aon luach clúdaithe ar scáileán an phána seo.",
  "cover.copy.title": "Cóipeáil luach clúdaithe?",
  "cover.copy.body":
    "Tá luach atá clúdaithe ar an scáileán, nó líne nár léigh do phatrúin féin, sa rud atá á chóipeáil nó á shábháil agat. Scríobhtar é mar a chlóbhuail an clár é, áit ar féidir le cláir eile é a léamh.",
  "cover.copy.yes": "Cóipeáil é",
  "cover.copy.no": "Ná cóipeáil",
  "cover.pattern.invalid":
    "Ní slonn ionadaíochta é an patrún {pattern} is féidir le Tervin a léamh, mar sin ní chlúdaítear rud ar bith leis.",
  "cover.pattern.stopped":
    "Thóg an patrún {pattern} níos mó ná 2 shoicind agus stopadh é. Ní chlúdaítear rud ar bith leis go dtí go n-athraíonn tú é nó go n-atosaíonn tú Tervin.",
  "cover.pattern.unavailable":
    "Níorbh fhéidir an patrún {pattern} a rith, mar sin ní chlúdaítear rud ar bith leis go dtí go n-athraíonn tú é nó go n-atosaíonn tú Tervin.",
  "cover.settings.switch": "Clúdaigh eochracha, comharthaí agus focail faire",
  "cover.settings.switch.hint":
    "Sa teirminéal, i gcláir lánscáileáin, i gcártaí orduithe, i Stair, sa chuardach agus i dtéacs cóipeáilte. Taispeánann brú ceann ar feadh 10 soicind, agus fiafraítear sula gcóipeáiltear ceann.",
  "cover.settings.hint":
    "Athraíonn sé seo a dtarraingítear agus ní athraíonn sé rud ar bith eile. Chlóbhuail an clár an luach, taifeadtar fós i Stair é, agus léann gníomhairí agus scripteanna é mar a bhí. Aimsítear luach de réir a chrutha, mar sin is féidir le patrún ceann a chailleadh. Ní chlúdaítear faomhadh, Thread gníomhaire, Review ná eagarthóir na gcomhad.",
  "cover.settings.patterns":
    "Do phatrúin féin · slonn ionadaíochta amháin ar gach líne, coinnithe mar ghnáth-théacs, mar sin scríobh cruth luacha agus ní an luach",
  "dictation.off":
    "Tá deachtú múchta, mar sin níor osclaíodh an micreafón. Cuir ar siúl é i Socruithe, Cuma, Deachtú.",
  "dictation.nowhere": "Deachtaigh ón dromchla Teirminéil, sa bhosca teachtaireachta nó ag leid pána.",
  "dictation.noPrompt":
    "Níl an pána seo ag leid a fheiceann Tervin, agus léann clár focail mar eochracha, mar sin níor clóscríobhadh rud ar bith. Deachtaigh sa bhosca teachtaireachta, léigh é, ansin brúigh Clóscríobh.",
  "dictation.password":
    "Tá an pána seo ag léamh rud nach dtaispeánann sé, amhail focal faire. Tá an micreafón múchta agus níor clóscríobhadh rud ar bith.",
  "dictation.gone": "Níl rud ar bith ansin le deachtú isteach ann, mar sin níor clóscríobhadh rud ar bith.",
  "dictation.paneGone":
    "Tá deireadh leis an bpána ar dheachtaigh tú isteach ann. Tá an micreafón múchta agus níor coinníodh na focail.",
  "dictation.limit": "Dúnann an micreafón tar éis dhá nóiméad. Brúigh arís chun leanúint ar aghaidh.",
  "dictation.microphone": "Stop an micreafón leis féin, mar a tharlaíonn nuair a bhaintear cluasán.",
  "dictation.failed": "Stop macOS de bheith ag éisteacht: {reason}",
  "dictation.nothing": "Níor chualathas aon fhocal.",
  "dictation.unheard":
    "Níorbh fhéidir leis an bhfuinneog seo freagraí an aitheantóra a chloisteáil, mar sin níor osclaíodh an micreafón.",
  "dictation.stillOn":
    "Níorbh fhéidir le Tervin an micreafón a dhúnadh: {reason}. Dúnann sé leis féin dhá nóiméad tar éis dó oscailt.",
  "dictation.mark.asking": "Ag oscailt an mhicreafóin",
  "dictation.mark.on": "Micreafón ar siúl",
  "dictation.mark.closing": "Micreafón múchta, na focail deiridh",
  "dictation.mark.composer": "don bhosca teachtaireachta",
  "dictation.mark.pane": "do leid an phána seo",
  "dictation.mark.stop": "Stop",
  "dictation.mark.discard": "Caith uait",
  "dictation.mark.cancel": "Cealaigh",
  "dictation.button": "Deachtaigh",
  "dictation.button.stop": "Stop den deachtú",
  "dictation.settings": "Deachtú",
  "dictation.settings.hint":
    "Déanann macOS téacs de do chaint ar an Mac seo. Diúltaítear do theanga nach féidir leis a aithint ach tríd an bhfuaim a sheoladh chuig Apple. Ní choinníonn Tervin fuaim ar bith agus ní íoslódálann sé rud ar bith.",
  "dictation.settings.programs":
    "Fiafraíonn macOS díot faoi dhó an chéad uair. A luaithe a ligeann sé do Tervin an micreafón a úsáid, is féidir le clár i bpána, gníomhaire san áireamh, é a úsáid freisin, agus ní fhiafraíonn macOS arís.",
  "dictation.settings.switch": "Tairg deachtú",
  "dictation.settings.switch.hint":
    "Osclaíonn brú an micreafón, agus dúnann an dara brú, Escape nó dhá nóiméad é. Fanann na focail sa bhosca teachtaireachta nó ag an leid agus ní sheoltar iad.",
  "dictation.settings.language": "Teanga an deachtaithe",
  "dictation.settings.language.why":
    "Na teangacha a aithníonn macOS ar an Mac seo amháin. Cuir ceann leis i Socruithe an Chórais, Méarchlár, Deachtú.",
  "dictation.settings.own": "Teanga an Mhac seo",
  "dictation.settings.absent": "{language} (níl sé ar an Mac seo)",
  "dictation.settings.elsewhere":
    "{n, plural, one {Fágtar teanga amháin eile} two {Fágtar # theanga eile} few {Fágtar # theanga eile} many {Fágtar # dteanga eile} other {Fágtar # teanga eile}} ar lár, mar go seolfadh macOS an fhuaim chuig Apple.",
  "pane.mouse.keep": "Coinnigh an luch ó chláir anseo",
  "pane.mouse.give": "Lig do chláir anseo an luch a úsáid",
  "pane.mouse.kept": "Ní fhaigheann cláir sa phána seo an luch a thuilleadh: roghnaíonn tarraingt téacs.",
  "pane.mouse.given": "Faigheann cláir sa phána seo an luch arís nuair a iarrann siad í.",
  "pane.mouse.none": "Níl teirminéal anseo a bhféadfaí a luch a athrú.",
  "pane.duplicate.noCommand":
    "Níor dúblaíodh rud ar bith. Níl ordú ag Tervin a thuilleadh a shroicheann óstach an phána seo, agus bheadh blaosc anseo ar an meaisín seo.",
  "pane.link.remoteFile":
    "Tá an comhad sin ar óstach an phána. Níor oscail Tervin rud ar bith, ós rud é gur comhad eile an chonair chéanna ar an meaisín seo.",
  "pane.attachScreen": "Lig do ghníomhaire an scáileán seo a léamh nó a fhaire uair amháin",
  "pane.attachScreen.noTerminal": "Níl teirminéal beo ag an bpána seo le léamh.",
  "pane.attachScreen.done":
    "Laistigh de chúig nóiméad, is féidir le gníomhaire an scáileán seo a fháil uair amháin le tervin ctl read-screen, nó an pána a fhaire uair amháin ar lorg téacs le wait-text, nach n-insítear dó ach tá nó níl.",
  "pane.watchScreen.began":
    "Tá gníomhaire ag faire ar phána a cheangail tú ar lorg téacs. Tá Tóg an scáileán seo ar ais ina roghchlár.",
  "pane.takeScreenBack": "Tóg an scáileán seo ar ais",
  "pane.takeScreenBack.done": "Ní féidir le haon ghníomhaire an scáileán sin a léamh ná a fhaire anois.",
  "pane.takeScreenBack.late":
    "Ní raibh rud ar bith le tógáil ar ais: bhí sé úsáidte ag gníomhaire cheana, nó bhí cúig nóiméad caite.",
  "explorer.copyPath": "Cóipeáil an chonair",
  "explorer.menu.label": "Gníomhartha do {name}",
  "explorer.menu.open": "Oscail",
  "explorer.menu.insert": "Ionsáigh an chonair sa teirminéal",
  "explorer.menu.agent": "Ceangail le leid gníomhaire",
  "explorer.menu.file": "Comhad nua",
  "explorer.menu.folder": "Fillteán nua",
  "explorer.menu.rename": "Athainmnigh",
  "explorer.menu.trash": "Bog go dtí an Bruscar",
  "explorer.new": "Nua",
  "explorer.new.why": "Déan comhad nó fillteán i {name}.",
  "explorer.change.name": "Ainm",
  "explorer.change.cancel": "Cealaigh",
  "explorer.change.keep": "Coinnigh é",
  "explorer.change.file.title": "Comhad nua in",
  "explorer.change.file.go": "Déan an comhad",
  "explorer.change.folder.title": "Fillteán nua in",
  "explorer.change.folder.go": "Déan an fillteán",
  "explorer.change.rename.title": "Athainmnigh",
  "explorer.change.rename.go": "Athainmnigh",
  "explorer.change.trash.title": "Bog go dtí an Bruscar:",
  "explorer.change.trash.go": "Bog go dtí an Bruscar",
  "explorer.change.trash.folder": "agus gach rud ann.",
  "explorer.change.trash.unsaved":
    "{n, plural, one {Tá athrú amháin gan sábháil anseo, agus imíonn sé freisin. Níl sé in aon chomhad, mar sin ní féidir le Tervin é a thabhairt ar ais.} two {Tá # athrú gan sábháil anseo, agus imíonn siad freisin. Níl siad in aon chomhad, mar sin ní féidir le Tervin iad a thabhairt ar ais.} few {Tá # athrú gan sábháil anseo, agus imíonn siad freisin. Níl siad in aon chomhad, mar sin ní féidir le Tervin iad a thabhairt ar ais.} many {Tá # n-athrú gan sábháil anseo, agus imíonn siad freisin. Níl siad in aon chomhad, mar sin ní féidir le Tervin iad a thabhairt ar ais.} other {Tá # athrú gan sábháil anseo, agus imíonn siad freisin. Níl siad in aon chomhad, mar sin ní féidir le Tervin iad a thabhairt ar ais.}}",
  "explorer.change.rename.unsaved":
    "{n, plural, one {Tá athrú amháin gan sábháil anseo. Téann sé go dtí an t-ainm nua leis an gcomhad agus níl sé sábháilte fós.} two {Tá # athrú gan sábháil anseo. Téann siad go dtí an t-ainm nua lena gcomhaid agus níl siad sábháilte fós.} few {Tá # athrú gan sábháil anseo. Téann siad go dtí an t-ainm nua lena gcomhaid agus níl siad sábháilte fós.} many {Tá # n-athrú gan sábháil anseo. Téann siad go dtí an t-ainm nua lena gcomhaid agus níl siad sábháilte fós.} other {Tá # athrú gan sábháil anseo. Téann siad go dtí an t-ainm nua lena gcomhaid agus níl siad sábháilte fós.}}",
  "explorer.change.busy": "Iarrtha, agus ag feitheamh leis an bhfreagra.",
  "explorer.change.needsName": "Clóscríobh ainm nua ar dtús.",
  "explorer.change.reads": "Tá carachtar folaithe san ainm:",
  "explorer.change.editLeft":
    "Tá athrú gan sábháil á choinneáil ag Tervin fós faoi {path}, áit nach bhfuil comhad anois. Déan comhad den ainm sin agus oscail é chun an t-athrú a fháil ar ais.",
  "explorer.change.editThere":
    "Níor athainmníodh rud ar bith. Tá athrú gan sábháil á choinneáil ag Tervin fós faoin ainm sin, agus chuirfí an ceann seo ina áit.",
  "explorer.menu.insert.nopane": "Níl pána oscailte, mar sin níl áit ar bith leis an gconair a scríobh.",
  "explorer.copyPath.why": "Cóipeáil an chonair chuig {name}.",
  "explorer.copyPath.done": "Cóipeáladh {path}.",
  "explorer.copyPath.refused":
    "Dhiúltaigh an ghearrthaisce don scríobh, mar sin níor cóipeáladh rud ar bith. Tá an chonair i leid uirlise an ró seo.",
  "explorer.footer.click":
    "Osclaíonn cliceáil an comhad i bpainéal: markdown rindreáilte, pictiúr nó PDF taispeánta, aon rud eile mar a théacs féin, ineagarthóireachta nuair is féidir le Tervin é a scríobh.",
  "explorer.footer.menu":
    "Deaschliceáil ró, nó brúigh Shift-F10, chun oscailt, cóipeáil, ionsá, nochtadh, déanamh, athainmniú nó cur sa bhruscar. Clóscríobhann Ionsá an chonair ag an leid gan Return.",
  "viewer.document": "Doiciméad",
  "viewer.file": "Comhad",
  "viewer.picture": "Pictiúr",
  "viewer.bytes": " · {n} beart",
  "viewer.back": "Ar ais",
  "viewer.split": "Oscail i scoilt",
  "viewer.split.why":
    "Taispeáin an comhad seo i bpána in aice leis an gceann faoi fhócas. Téann athrú gan sábháil leis.",
  "viewer.save.otherView":
    "tá sé oscailte faoi dhó anseo, agus oibríonn an freastalaí teanga leis an gceann eile",
  "threadPane.name": "Comhrá",
  "threadPane.reading": "Ag léamh an Thread seo…",
  "threadPane.missing":
    "Níl an Thread seo anseo. Rinneadh dearmad air, d'imigh sé as an stair de bharr aoise, nó thaifead cóip eile de Tervin é. Coinnítear an pána: dún é nuair a bheidh tú réidh leis.",
  "threadPane.unread": "Níorbh fhéidir an Thread seo a léamh: {reason}",
  "threadPane.again": "Léigh arís é",
  "threadPane.deaf":
    "Ní ghlacann an Thread seo teachtaireacht anois: níl a ghníomhaire ag rith. Coinnítear anseo a gclóscríobhann tú, agus ní sheoltar rud ar bith.",
  "threadPane.astray":
    "Tá sé seo dírithe ar “{title}”, agus ní sheolann an pána seo ach chuig a Thread féin. Seol ón mbosca faoi na teirminéil é, nó bain an @name amach.",
  "threadPane.notTerminal":
    "Taispeánann an pána seo comhrá gníomhaire, ní teirminéal. Cuir fócas ar theirminéal ar dtús.",
  "threadPane.noFind": "Oibríonn Aimsigh i dteirminéal nó i gcomhad, agus taispeánann an pána seo comhrá.",
  "pagePane.name": "Leathanach gréasáin",
  "pagePane.bar": "An leathanach seo",
  "pagePane.back": "Ar ais",
  "pagePane.forward": "Ar aghaidh",
  "pagePane.reload": "Athlódáil",
  "pagePane.stop": "Stop den lódáil",
  "pagePane.opening": "Ag oscailt…",
  "pagePane.local": "Leathanach gréasáin ar an Mac seo",
  "pagePane.internet": "Leathanach idirlín",
  "pagePane.keys": "Téann eochracha chuig an leathanach. Tugann ⌘L ar ais iad",
  "pagePane.hidden":
    "Tá an leathanach i bhfolach fad atá rud éigin os a chionn, nó fad atá cuid den phána seo as radharc. Brúigh Return anseo chun clóscríobh ann nuair a bheidh sé ar ais.",
  "pagePane.gone": "Tá an leathanach dúnta. Níor coinníodh rud ar bith de.",
  "pagePane.again": "Oscail arís é",
  "pagePane.notKept":
    "Ní bhreacann Tervin síos cá ndeachaigh tú ar an idirlíon, mar sin níl seoladh an leathanaigh seo anseo a thuilleadh. Cuir isteach é chun an leathanach a oscailt arís.",
  "pagePane.address": "Seoladh",
  "pagePane.open": "Oscail",
  "pagePane.notTerminal":
    "Taispeánann an pána seo leathanach gréasáin, ní teirminéal. Cuir fócas ar theirminéal ar dtús.",
  "pagePane.noFind":
    "Oibríonn Aimsigh i dteirminéal nó i gcomhad, agus taispeánann an pána seo leathanach gréasáin.",
  "previews.split": "Oscail i scoilt",
  "previews.split.why":
    "Oscail an seoladh seo arís i bpána in aice leis an gceann faoi fhócas. Fanann an fhuinneog seo.",
  "filePane.unsaved": "Gan sábháil",
  "filePane.kept":
    "Coinnítear téacs gan sábháil {path} san fhuinneog seo go dtí go scoireann Tervin. Oscail an comhad arís chun é a shábháil.",
  "filePane.notTerminal": "Taispeánann an pána seo comhad, ní teirminéal. Cuir fócas ar theirminéal ar dtús.",
  "filePane.noFind": "Níl an comhad seo oscailte in eagarthóir, mar sin níl rud ar bith le cuardach anseo.",
  "viewer.closeAll":
    "{n, plural, one {Dún} two {Dún an # cheann} few {Dún na # cinn} many {Dún na # gcinn} other {Dún na # ceann}}",
  "viewer.tabs.label": "Comhaid oscailte sa phainéal seo",
  "viewer.tabs.close": "Dún {name}",
  "viewer.changed.reloaded": "D'athraigh an comhad seo ar an diosca agus d'athlódáil an painéal é.",
  "viewer.changed.goneClean": "Níl an comhad seo ar an diosca a thuilleadh. Is é seo a bhí ann.",
  "viewer.changed.gone": "Níl an comhad seo ar an diosca a thuilleadh. Tá d'athrú anseo fós.",
  "viewer.changed.conflict": "D'athraigh an comhad seo ar an diosca fad a bhí tú á chur in eagar.",
  "viewer.changed.counts":
    "{added, plural, one {# líne} two {# líne} few {# líne} many {# líne} other {# líne}} curtha leis agus {removed, plural, one {# bainte} two {# bainte} few {# bainte} many {# bainte} other {# bainte}} ar an diosca.",
  "viewer.changed.reading": "Ag léamh an leagain ar an diosca…",
  "viewer.changed.others":
    "{n, plural, one {D'athraigh # chomhad oscailte eile ar an diosca} two {D'athraigh # chomhad oscailte eile ar an diosca} few {D'athraigh # chomhad oscailte eile ar an diosca} many {D'athraigh # gcomhad oscailte eile ar an diosca} other {D'athraigh # comhad oscailte eile ar an diosca}}: {names}.",
  "viewer.changed.notWatched":
    "Níl Tervin ag faire ar an gcomhad seo, mar sin ní féidir leis a insint duit má athraíonn sé: {reason} Cuireann sábháil an comhad iomlán i gcomparáid fós agus diúltaíonn sí fós scríobh thar athrú duine eile.",
  "viewer.keepMine": "Coinnigh mo cheannsa",
  "viewer.keepMine.why":
    "Coinníonn sé d'athrú agus déanann sé den leagan ar an diosca an rud a chuirfeadh sábháil rud eile ina áit. Ní scríobhtar rud ar bith go dtí go mbrúnn tú Sábháil.",
  "viewer.takeTheirs": "Glac leis an gceann eile",
  "viewer.takeTheirs.why": "Cuireann sé an leagan ar an diosca in áit d'athraithe; iarrfar ort é a dheimhniú",
  "viewer.takeTheirs.ask":
    "Glac leis an leagan ar an diosca? Imíonn d'athrú, agus ní féidir le Tervin é a thabhairt ar ais.",
  "viewer.takeTheirs.confirm": "Glac leis an gceann eile",
  "viewer.takeTheirs.cancel": "Coinnigh mo cheannsa",
  "viewer.compare": "Cuir i gcomparáid",
  "viewer.compare.close": "Ar ais chuig an gcomhad",
  "viewer.compare.why":
    "Taispeánann sé d'athrú agus an leagan ar an diosca taobh le taobh. Ní scríobhtar ceachtar acu.",
  "viewer.compare.mine": "D'athrú",
  "viewer.compare.theirs": "Ar an diosca",
  "viewer.reading": "Ag léamh…",
  "viewer.mode.label": "Conas a thaispeántar an comhad seo",
  "viewer.mode.edit": "Cuir in eagar",
  "viewer.mode.edit.why": "Na carachtair sa chomhad, i mbosca inar féidir leat clóscríobh",
  "viewer.mode.preview": "Réamhamharc",
  "viewer.mode.preview.why": "An doiciméad a dhéanann na carachtair sin, d'athrú gan sábháil san áireamh",
  "viewer.discard.ask": "Caith uait an t-athrú seo? Ní féidir le Tervin é a thabhairt ar ais.",
  "viewer.discard.confirm": "Caith uait",
  "viewer.discard.cancel": "Coinnigh é",
  "viewer.discard": "Caith uait an t-athrú",
  "viewer.discard.why": "Caitheann sé amach an t-athrú seo; iarrfar ort é a dheimhniú",
  "viewer.state.edited": "Níl an t-athrú seo sa chomhad fós.",
  "viewer.state.saved": "Meaitseálann an comhad a bhfuil ar an scáileán.",
  "viewer.save": "Sábháil",
  "viewer.saving": "Á shábháil…",
  "viewer.save.why": "Scríobh é seo ar ais chuig {path}, in áit a bhfuil ann",
  "viewer.save.nothing": "Níor athraíodh rud ar bith fós",
  "viewer.save.unformatted": "Níor formáidíodh é: {why}",
  "viewer.autosave.done": "Sábháilte leis féin.",
  "viewer.autosave.held":
    "Ní shábháiltear leis féin é, mar ní hé an comhad an rud ar thosaigh an t-athrú seo uaidh nó diúltaíodh don tsábháil dheireanach. Brúigh Sábháil chun triail a bhaint as.",
  "viewer.picture.damaged":
    "Tá an pictiúr damáistithe nó is de chineál é nach féidir leis an bhfuinneog seo a tharraingt.",
  "viewer.pdf.page": "Leathanach {page} as {pages}",
  "viewer.pdf.previous": "An leathanach roimhe",
  "viewer.pdf.next": "An chéad leathanach eile",
  "viewer.code.prompt": "Cuir ag an leid",
  "viewer.code.prompt.why":
    "Clóscríobhann sé seo ag leid an phána faoi fhócas agus dúnann sé an painéal seo. Ní sheoltar aon Return leis; tá feidhm ag ceangail eochracha do bhlaoisce.",
  "viewer.code.noPane": "Níl pána ar bith le seo a chlóscríobh ann.",
  "viewer.code.password":
    "Tá an pána faoi fhócas ag léamh ionchur nach macallaíonn sé, amhail focal faire, mar sin níor clóscríobhadh rud ar bith ansin.",
  "viewer.code.noPrompt":
    "Ní fheiceann Tervin leid sa phána faoi fhócas: d'fhéadfadh clár a bheith ag léamh ansin, nó ní deir a bhlaosc cá bhfuil a leid. Níor clóscríobhadh rud ar bith.",
  "viewer.code.lines":
    "Tá an bloc seo níos faide ná líne amháin, agus ritheann blaosc gach líne a chríochnaíonn briseadh líne, mar sin níor clóscríobhadh rud ar bith. Roghnaigh an líne atá uait agus cóipeáil í.",
  "viewer.diagram.alt": "Léaráid tarraingthe ón téacs Mermaid sa chomhad seo, a thaispeánann Cuir in eagar",
  "viewer.diagram.broken": "Gan tarraingt, mar sin taispeántar a téacs. {why}",
  "viewer.editable.label": "{name}, ineagarthóireachta",
  "viewer.refused.copyPath": "Cóipeáil an chonair",
  "viewer.refused.copyPath.why": "Cóipeálann sé {path} ionas gur féidir leat é a oscailt in áit eile",
  "viewer.find": "Aimsigh",
  "viewer.vim.missing":
    "Tá eochracha Vim ar siúl i Socruithe agus níor lódáil siad, mar sin níl ceann ar bith ag an eagarthóir seo.",
  "viewer.find.why": "Aimsigh agus ionadaigh sa chomhad seo",
  "viewer.language.none": "Gnáth-théacs",
  "viewer.language.none.why":
    "Níl gramadach ag Tervin don chineál seo comhaid, mar sin níl sé daite. Níl an comhad athraithe ar aon chaoi.",
  "viewer.language.why":
    "Parsáilte mar {name}, roghnaithe de réir ainm an chomhaid seo. Is í an pharsáil sin an dath agus níor seiceáladh rud ar bith eile.",
  "viewer.footer.editor":
    "Coinnítear athrú gan sábháil fad a fhéachann tú ar chomhaid eile agus fad atá an painéal seo dúnta, agus tagann sé ar ais nuair a thagann an comhad. Is parsáil é an dath: roghnaíonn ainm an chomhaid gramadach amháin as tábla seasta, ní dhathaítear ainm nach bhfuil in aon iontráil, agus ní sheiceálann Tervin an dtiomsaíonn an comhad. Tá a ndeir freastalaí teanga a chuir tú ar siúl sa bharra thuas.",
  "viewer.footer.editor.press": "Ní scríobhtar rud ar bith go dtí go mbrúnn tú Sábháil.",
  "viewer.footer.editor.autosave":
    "Scríobhtar athrú soicind tar éis duit stopadh de chlóscríobh, fad atá an comhad seo ar an scáileán. Ní scríobhtar nuair a d'athraigh an comhad ar an diosca.",
  "viewer.footer.picture":
    "Léite nuair a osclaíodh é. Taispeántar athrú ar an gcomhad nuair a osclaíonn tú arís é.",
  "viewer.footer.svg":
    "An pictiúr a tharraingíonn an téacs seo. Ní ritheann aon script ann, agus ní fhaightear rud ar bith a ainmníonn sé.",
  "viewer.footer.pdf":
    "Tarraingítear gach leathanach mar phictiúr. Ní tharraingítear naisc, nótaí ná réimsí foirme, ní ritheann rud ar bith sa chomhad, agus ní féidir a théacs a roghnú anseo.",
  "viewer.footer.rendered.edit": "d'athrú gan sábháil",
  "viewer.footer.rendered.file": "téacs an chomhaid féin",
  "viewer.footer.rendered":
    "Rindreáilte ó {from}. Taispeántar HTML mar atá scríofa seachas é a tharraingt, ainmnítear íomhánna seachas iad a fháil, agus osclaíonn nasc trí Tervin (i do bhrabhsálaí, i d'eagarthóir, nó anseo) agus ní san fhuinneog seo riamh.",
  "viewer.footer.plain":
    "Ní dhathaítear rud ar bith de réir teanga: buille faoi thuairim óna ainm a bheadh ann cén teanga ina bhfuil comhad, agus ní dhathaíonn Tervin buille faoi thuairim.",
  "viewer.footer.noEditor":
    " Níl eagarthóir anseo: níorbh fhéidir scríobh chuig an gcomhad seo, agus tá an chúis thuas.",
  "viewer.noNewline": "Gan líne nua ag deireadh an chomhaid.",
  "lsp.label": "Freastalaí teanga",
  "lsp.off": "Tá earráidí, ainliú agus téigh chuig sainmhíniú ó {server} múchta don tionscadal seo.",
  "lsp.absent": "Gan earráidí, ainliú ná sainmhínithe anseo: {why}",
  "lsp.idle": "Tá {server} ar siúl don tionscadal seo agus níl sé ag rith.",
  "lsp.starting": "Tá {server} ag tosú.",
  "lsp.stopped": "Stop {server}, mar sin ní sheiceálann rud ar bith an comhad seo: {why}",
  "lsp.waiting": "Tá {server} ag rith agus níor fhreagair sé faoin téacs seo fós.",
  "lsp.busy": "Tá sé ag obair fós: {what}.",
  "lsp.nothing": "Níor thuairiscigh {server} rud ar bith faoin téacs seo.",
  "lsp.nothingYet": "Níor thuairiscigh {server} rud ar bith faoin téacs seo go dtí seo.",
  "lsp.counts":
    "{server}: {errors, plural, one {# earráid} two {# earráid} few {# earráid} many {# n-earráid} other {# earráid}}, {warnings, plural, one {# rabhadh} two {# rabhadh} few {# rabhadh} many {# rabhadh} other {# rabhadh}}, {notes, plural, one {# nóta} two {# nóta} few {# nóta} many {# nóta} other {# nóta}} sa téacs seo.",
  "lsp.unnumbered":
    "Ní deir sé cén t-athrú lena mbaineann a thuairiscí, mar sin d'fhéadfaidís baint le ceann níos luaithe.",
  "lsp.notRead": "Níor léigh an freastalaí teanga an téacs seo fós. Bain triail eile as i gceann nóiméid.",
  "lsp.moved": "D'athraigh an téacs fad a bhí an freastalaí teanga ag freagairt.",
  "lsp.said": "Deir {server}: {words}",
  "lsp.refused": "D'iarr {server} ar Tervin {what}. Dhiúltaigh Tervin.",
  "lsp.severity.error": "Earráid",
  "lsp.severity.warning": "Rabhadh",
  "lsp.severity.information": "Nóta",
  "lsp.severity.hint": "Leid",
  "lsp.list.show": "Taispeáin an liosta",
  "lsp.list.hide": "Folaigh an liosta",
  "lsp.list.more":
    "{n, plural, one {Níl # cheann eile liostaithe.} two {Níl # cheann eile liostaithe.} few {Níl # cinn eile liostaithe.} many {Níl # gcinn eile liostaithe.} other {Níl # ceann eile liostaithe.}}",
  "lsp.describe": "Déan cur síos",
  "lsp.describe.why": "A ndeir an freastalaí teanga faoin ainm ag an gcúrsóir",
  "lsp.describe.none": "Níl rud ar bith le rá ag an bhfreastalaí teanga faoin áit seo.",
  "lsp.define": "Téigh chuig an sainmhíniú",
  "lsp.define.why": "Osclaíonn sé an áit a sainmhínítear an t-ainm ag an gcúrsóir ({key} san eagarthóir)",
  "lsp.define.none": "Ní bhfuair an freastalaí teanga sainmhíniú don áit seo.",
  "lsp.define.closed": "Níor osclaíodh: {why}",
  "lsp.format.none": "Níl freastalaí teanga ag Tervin don chineál seo comhaid.",
  "lsp.format.notRunning": "Níl {server} ag rith don tionscadal seo.",
  "lsp.format.cannot": "Deir {server} nach ndéanann sé formáidiú.",
  "lsp.format.notYet": "Níor lorg Tervin freastalaí teanga an chomhaid seo fós.",
  "lsp.format.outside": "D'iarr {server} línte a athrú nach bhfuil sa chomhad seo.",
  "lsp.format.large": "Formáidithe, bheadh sé níos mó ná mar a shábhálann an painéal seo.",
  "lsp.format.slow": "Níor fhreagair {server} in am.",
  "lsp.look": "Féach arís",
  "lsp.turnOn": "Cuir ar siúl…",
  "lsp.turnOff": "Múch",
  "lsp.turnOff.why": "Stopann sé é, agus déanann sé dearmad ar do thoiliú don tionscadal seo",
  "lsp.again": "Tosaigh arís",
  "lsp.consent.what":
    "Tosaigh {server} don tionscadal seo? Tosaíonn Tervin anois é, agus gach uair a osclaíonn tú comhad a léann sé anseo, go dtí go múchann tú é.",
  "lsp.consent.program": "Clár",
  "lsp.consent.real": "Is é sin",
  "lsp.consent.args": "Argóintí",
  "lsp.consent.noArgs": "gan aon cheann",
  "lsp.consent.folder": "Fillteán",
  "lsp.consent.can":
    "Ritheann sé le do chearta: is féidir leis cód an tionscadail seo a rith agus an líonra a úsáid, agus ní fhaireann ná ní stopann Tervin é sin. Tugtar dó téacs na gcomhad a osclaíonn tú anseo, athruithe gan sábháil san áireamh.",
  "lsp.consent.yes": "Tosaigh é don tionscadal seo",
  "lsp.consent.no": "Ní anois",
  "viewer.link.external": "Osclaíonn sé {url} i do bhrabhsálaí, nó san aip a roghnaigh tú dó",
  "viewer.link.here": "Osclaíonn sé {path} anseo",
  "viewer.link.anchor": "Bogann sé chuig an áit sin sa doiciméad seo",
  "viewer.link.noOpener": "Níorbh fhéidir {url} a oscailt: níl osclóir sa leagan seo.",
  "review.count":
    "{n, plural, one {# tacar athruithe} two {# thacar athruithe} few {# thacar athruithe} many {# dtacar athruithe} other {# tacar athruithe}}",
  "review.files":
    "{n, plural, one {# chomhad} two {# chomhad} few {# chomhad} many {# gcomhad} other {# comhad}}",
  "review.filesChanged":
    "{n, plural, one {athraíodh # chomhad} two {athraíodh # chomhad} few {athraíodh # chomhad} many {athraíodh # gcomhad} other {athraíodh # comhad}}",
  "review.position": "Comhad {i} as {n}",
  "review.more":
    "{n, plural, one {Taispeáin # chomhad eile} two {Taispeáin # chomhad eile} few {Taispeáin # chomhad eile} many {Taispeáin # gcomhad eile} other {Taispeáin # comhad eile}}",
  "review.scopeWord.uncommitted": "Gan tiomnú",
  "review.refresh": "Athnuaigh",
  "review.refresh.busy": "Á athnuachan",
  "review.checkout.project": "Comhadlann do thionscadail",
  "review.notice.noChangeInScope": "Níl athrú gan tiomnú ag {path}. Tá Review ag taispeáint a bhfuil.",
  "review.notice.worktreeGone":
    "Níl cóip an ghníomhaire sin féin den stór oscailte a thuilleadh. Tá Review ag taispeáint chomhadlann an tionscadail.",
  "review.changedBy": "athraithe ag {who}",
  "review.changedBy.none": "níor thuairiscigh aon ghníomhaire gur athraigh sé é",
  "review.empty.worktree":
    "Níl athruithe gan tiomnú i {branch}. Ní thaispeántar anseo obair a thiomnaigh an gníomhaire sin chuig an mbrainse.",
  "review.empty.committed": "Níl athruithe gan tiomnú i {branch}. Tá an méid a thiomnaigh a bhrainse thuas.",
  "review.empty.project":
    "Níl ceann ar bith ag aon chóip den stór atá liostaithe anseo ach oiread. Níl cóip Task ar an liosta seo: taispeántar í nuair atá an Task faoi athbhreithniú agus roghnaithe thuas. Ní thiomnaíonn Tervin choíche ar do shon.",
  "review.acceptFile": "Glac leis an gcomhad",
  "review.rejectFile": "Diúltaigh don chomhad",
  "review.acceptHunk": "Glac leis an hunk",
  "review.rejectHunk": "Diúltaigh don hunk",
  "review.reject.hunk.confirm":
    "Caith uait an hunk seo de {path}? Níl sé in aon tiomantas ná san innéacs, mar sin ní féidir le Tervin é a thabhairt ar ais.",
  "review.acceptAll":
    "{n, plural, one {Glac le # chomhad} two {Glac leis an # chomhad ar fad} few {Glac leis na # chomhad ar fad} many {Glac leis na # gcomhad ar fad} other {Glac leis na # comhad ar fad}}",
  "review.rejectAll": "Diúltaigh do gach ceann",
  "review.reject.file.confirm":
    "Caith uait na hathruithe ar {path} nár glacadh leo? Níl siad in aon tiomantas ná san innéacs, mar sin ní féidir le Tervin iad a thabhairt ar ais.",
  "review.reject.all.confirm":
    "Caith uait na hathruithe nár glacadh leo {n, plural, one {i # chomhad} two {i # chomhad} few {i # chomhad} many {i # gcomhad} other {i # comhad}}? Níl siad in aon tiomantas ná san innéacs, mar sin ní féidir le Tervin iad a thabhairt ar ais.",
  "review.reject.do": "Caith uait",
  "review.reject.cancel": "Cealaigh",
  "review.applying": "Á chur i bhfeidhm",
  "review.applied":
    "{done} as {n, plural, one {# chomhad} two {# chomhad} few {# chomhad} many {# gcomhad} other {# comhad}} curtha i bhfeidhm.",
  "review.failed": "Níor cuireadh {path} i bhfeidhm: {reason}",
  "review.changedSince":
    "d'athraigh sé tar éis do Review é a léamh. Féach air arís sula nglacann tú leis nó sula ndiúltaíonn tú dó.",
  "review.nothingToAccept":
    "Níl rud ar bith anseo ar féidir glacadh leis: tá gach athrú stáitsithe, nó i gcomhad nach féidir le Tervin a stáitsiú.",
  "review.accepted": "Tá gach athrú ar an gcomhad seo stáitsithe.",
  "review.cannot.untracked":
    "Níl git ag rianú an chomhaid seo fós, mar sin ní féidir le Tervin é a stáitsiú ná a chaitheamh uait. Úsáid git add, nó scrios é, i mblaosc.",
  "review.cannot.outside":
    "Ní Tervin a rinne an chóip seo den stór, mar sin ní stáitsíonn ná ní chaitheann sé amach rud ar bith inti. Úsáid git i mblaosc.",
  "review.cannot.binary":
    "Ní féidir le Tervin comhad dénártha a stáitsiú ná a chaitheamh uait. Úsáid git i mblaosc.",
  "review.cannot.unmerged":
    "Tá coinbhleacht chumaisc sa chomhad seo. Socraigh faoi Coinbhleachtaí, thuas, é.",
  "review.binary": "Is comhad dénártha é {path}. Taispeánann Tervin gur athraigh sé, ní conas.",
  "review.tests": "Tástálacha: d'éirigh le {passed}, theip ar {failed}",
  "review.tests.skipped": ", {n} fágtha ar lár",
  "review.tests.from": "an rith is déanaí a thaifead an gníomhaire seo: {command}",
  "review.tests.show": "Taispeáin an tástáil a theip",
  "review.attribution.noMerge": "Ní chumascann Tervin iad seo.",
  "review.attribution.fileLevel":
    "Is ag leibhéal comhaid atá an t-údar: ainmníonn na himeachtaí an comhad a d'athraigh, ní na línte.",
  "review.attribution.fileLevel.overlap":
    "Is ag leibhéal comhaid atá an t-údar: ainmníonn na himeachtaí an comhad a d'athraigh, ní na línte, mar sin is é seo an comhad céanna agus ní gá gurb é an réigiún céanna é.",
  "connections.forwards.idle":
    "Osclaíonn Tosaigh nasc ssh amháin a iompraíonn gach cur ar aghaidh atá fógartha thuas.",
  "connections.shortcut.palette": "Naisc i bpailéad na n-orduithe",
  "palette.id.fixed": "Seasta: is é ainm an chomhaid é agus a stórálann an spás oibre.",
  "palette.id.new": "Ainm an chomhaid a scríobhann easpórtáil, agus a stórálann an spás oibre.",
  "settings.acp.addedRunner":
    "Cuireadh {name} leis. Fuarthas {runner}; níor rith cur leis na próifíle seo {package}.",
  "settings.acp.replaces":
    "Tá próifíl agat cheana lena mbaineann an t-ainm seo, {name}. Cuireann Cuir leis ina háit í, lena hordú, a timpeallacht agus a socruithe.",
  "settings.acp.thePackage": "an pacáiste a ainmníonn sé",
  "settings.acp.unconfirmed": "Níorbh fhéidir le Tervin a dheimhniú go ritheann an t-ordú.",
  "settings.binding.noChord":
    "Taifead teaglaim nó seicheamh ar dtús: níl rud ar bith ag an gceangal le scaoileadh air.",
  "settings.binding.pressChord": "Brúigh an teaglaim. Cealaíonn Escape.",
  "settings.binding.pressFirst": "Brúigh céad teaglaim an tseichimh. Cealaíonn Escape.",
  "settings.composer.emacs": "Emacs / readline",
  "settings.composer.emacs.note":
    "Sroicheann eochracha nár aithníodh an t-ardán fós, mar sin leanann eochracha marbha agus ionchur IME ag obair.",
  "settings.composer.emacs.why": "C-a, C-e, C-k, C-u, C-w, C-y, M-b, M-f: a ndéanann do bhlaosc.",
  "settings.composer.native": "Dúchasach",
  "settings.composer.native.note":
    "Ní éilítear aon cheangal. Roghnaigh mód má bhíonn do lámha ag súil le ceann.",
  "settings.composer.native.why": "Go beacht a ndéanann gach réimse téacs eile ar an gcóras seo.",
  "settings.composer.vim": "Vim",
  "settings.composer.vim.note":
    "Fágann Escape mód ionsáite. Taispeánann an bosca teachtaireachta GNÁTH nó IONSÁ, mar is measa staid mhódúil dofheicthe ná gan eagarthóireacht mhódúil ar chor ar bith.",
  "settings.composer.vim.why":
    "Móid ghnáth agus ionsáite, leis na gluaiseachtaí agus na hoibreoirí a dhéanann an obair.",
  "settings.discovered.found": "Aimsithe",
  "settings.discovered.runnerFound": "{runner} aimsithe",
  "settings.discovered.runnerFound.why":
    "Fuair Tervin {runner}, a fhaigheann agus a ritheann {name}. Níor sheiceáil sé an féidir leis.",
  "settings.discovered.runnerAbsent.why":
    "Ní bhfuair Tervin {runner}, a fhaigheann agus a ritheann {name}. Deir an nóta thíos cad a lorgaíodh.",
  "settings.tools.runner": "{runner}, do {name}",
  "settings.discovered.foundNotReady": "Aimsithe, gan a bheith réidh",
  "settings.discovered.notFound": "Gan aimsiú",
  "settings.discovered.unproven": "Níorbh fhéidir a sheiceáil",
  "settings.discovered.checked": "Seiceáilte {time}",
  "settings.label.announcing": "Aschur an teirminéil á fhógairt",
  "settings.label.notAnnouncing": "Ní fhógraítear aschur an teirminéil",
  "settings.notice.fallbackCleared":
    "Glanadh an taifead cúltaca. Bainfidh pánaí a osclaítear as seo amach triail as WebGL arís; coinníonn na cinn atá oscailte cheana an rindreálaí a cheangail siad.",
  "settings.notice.pasteHistoryEmptied": "Folmhaíodh an stair greamaithe. Ní choinneofar rud ar bith eile.",
  "settings.notice.rendererAutomatic":
    "Cuireadh rogha an rindreálaí ar ais go huathoibríoch, agus glanadh aon taifead de chéim síos níos luaithe.",
  "session.unread":
    "Níorbh fhéidir le Tervin do sheisiún deireanach a léamh. Coinnítear é mar atá, agus ní shábháiltear cluaisíní na fuinneoige seo os a chionn. Chun éirí as agus sábháil arís, múch Athoscail an seisiún deireanach i Socruithe, rud a scriosann seisiún sábháilte gach fuinneoige, agus cuir ar siúl ansin é.",
  "settings.notice.sessionDeleted": "Scriosadh an leagan amach sábháilte agus an t-aschur teirminéil.",
  "settings.notice.sessionNotDeleted":
    "Níor scriosadh an leagan amach sábháilte agus an t-aschur teirminéil ar fad, mar sin d'fhéadfadh cuid de a bheith ar an Mac seo fós. Baineann Tervin triail eile as aon uair a shábhálfadh sé. An chúis: {reason}",
  "settings.notice.reopenNotStored":
    "Níorbh fhéidir Athoscail an seisiún deireanach a shábháil, mar sin d'fhéadfadh an chéad lainseáil eile imeacht de réir a shocraithe roimhe. Má bhí sé sin múchta, scriosann an lainseáil an leagan amach sábháilte agus an t-aschur teirminéil. Athraigh arís é chun triail eile a bhaint as. An chúis: {reason}",
  "settings.profile.loginShell": "do bhlaosc logála isteach",
  "settings.profile.needsName": "Teastaíonn ainm ó phróifíl teirminéil. Is é a thaispeánann an roghnóir.",
  "settings.profile.unreadable":
    "Níorbh fhéidir le Tervin do phróifílí teirminéil a léamh. Tá an chúis sa ráille fógraí; níor athraíodh rud ar bith anseo.",
  "settings.renderer.auto": "Uathoibríoch",
  "settings.renderer.auto.why": "WebGL, ag céimniú síos uaidh féin mura dtagann rith slán uaidh.",
  "settings.renderer.dom.why":
    "Rindreálaí ionsuite xterm. An ceann is moille den dá cheann agus an ceann gan GPU sa bhealach.",
  "settings.renderer.none": "Níor cheangail aon phána rindreálaí fós, mar sin níl rud ar bith le tuairisciú.",
  "settings.renderer.webgl.why":
    "An ceann is tapúla, agus an ceann ar féidir leis an fhuinneog a thabhairt anuas leis.",
  "settings.newTab.terminal": "Teirminéal",
  "settings.newTab.worktree": "Worktree Git",
  "settings.newTab.gone": "leagan amach atá imithe",
  "settings.newTab.why":
    "Cad a osclaíonn Cluaisín nua. Osclaíonn Teirminéal nua agus an cnaipe + teirminéal i gcónaí. Is éard is leagan amach ón liosta seo ann ná ceann a shábháil tú; clóscríobhtar nó taispeántar duit a chuid orduithe ar dtús, mar a dhéantar nuair a osclaíonn tú féin é.",
  "settings.folder.default": "Réamhshocrú",
  "settings.folder.focused": "San áit a bhfuil tú ag obair",
  "settings.folder.project": "An tionscadal oscailte",
  "settings.folder.home": "D'fhillteán baile",
  "settings.folder.choose": "Roghnaigh fillteán…",
  "settings.folder.why":
    "Is é an Réamhshocrú fillteán do phróifíl réamhshocraithe teirminéil. Gan ceann, tosaíonn cluaisín agus pána san áit a bhfuil tú ag obair, agus fuinneog sa tionscadal oscailte. Má tá fillteán a roghnaíonn tú anseo imithe, tosaíonn an teirminéal sa tionscadal oscailte.",
  "settings.label.newTabOpens": "Osclaíonn Cluaisín nua",
  "settings.label.newWindowFolder": "Tosaíonn fuinneog nua in",
  "settings.label.newTabFolder": "Tosaíonn cluaisín nua in",
  "settings.label.newPaneFolder": "Tosaíonn pána nua in",
  "settings.newTerminal.tab": "Osclaíonn an cnaipe + agus Teirminéal nua cluaisín nua le blaosc ann.",
  "settings.newTerminal.pane": "Scoilteann an cnaipe + agus Teirminéal nua an pána faoi fhócas.",
  "settings.newTerminal.window": "Osclaíonn an cnaipe + agus Teirminéal nua fuinneog eile le blaosc inti.",
  "settings.title.useAsDefault": "Úsáid mar réamhshocrú",
  "triggers.consent.given": "Tá .tervin/ an tionscadail seo faofa.",
  "triggers.consent.none": "Níor faomhadh .tervin/ an tionscadail seo.",
  "triggers.consent.otherFiles":
    "Tá .tervin/ an tionscadail seo faofa, agus léadh na truicir seo ó chomhaid eile seachas na cinn fhaofa.",
  "triggers.consent.stale":
    "Faomhadh .tervin/ an tionscadail seo agus d'athraigh sé ó shin, mar sin ní chlúdaíonn an freagra é a thuilleadh.",
  "triggers.notOffered.highlight":
    "Ní dhéantar an líne mheaitseáilte a mharcáil laistigh den phána in aon áit sa leagan seo. Is é an marc a fhágann meaitseáil an líne thanaí os cionn an nóta ar an Block, arb é an gníomh thuas.",
  "connections.field.arrangementName": "Ainm an tsocraithe",
  "connections.field.connectionName": "Ainm an naisc",
  "connections.field.workingDirectory": "Comhadlann oibre",
  "connections.label.launchConfigurations": "Cumraíochtaí lainseála",
  "connections.label.savedConnections": "Naisc shábháilte",
  "connections.label.shells": "Blaoscanna",
  "connections.label.sshHosts": "Óstaigh SSH",
  "connections.label.tmux": "tmux",
  "connections.label.wsl": "WSL",
  "connections.placeholder.commandToTypeHere": "Ordú le clóscríobh anseo (roghnach)",
  "connections.placeholder.name": "Ainm",
  "connections.title.attachAsTabs":
    "Ceangail sa mhód rialaithe: cluaisín do gach fuinneog tmux, scoilt do gach pána. Deir an nóta thuas cad a chlúdaíonn sé sin.",
  "connections.title.check": "Seiceáil an bhfreagraíonn an t-óstach seo ar a phort SSH",
  "connections.title.connectTime":
    "An t-am chun nasc TCP a oscailt leis an bport SSH, ní am turais SSH, rud nach dtuairiscíonn SSH",
  "connections.title.detach":
    "Dícheangail nasc mhód rialaithe na fuinneoige seo. Leanann an seisiún agus gach rud ann ag rith faoi tmux.",
  "connections.title.forgetArrangement":
    "Déan dearmad ar an socrú seo. Ní dhéantar difear do rud ar bith oscailte.",
  "connections.title.forgetConnection":
    "Déan dearmad ar an nasc sábháilte seo. Ní bhaintear leis an óstach féin.",
  "connections.title.launchArrangement": "Oscail an socrú seo in aice leis an méid atá oscailte cheana",
  "connections.title.name": "Tabhair ainm de do chuid féin don nasc seo, coinnithe ag Tervin",
  "connections.title.noAnswer":
    "Gan freagra. Balla dóiteáin, ina chodladh nó imithe: ní féidir iad a idirdhealú ón áit seo",
  "connections.title.refused": "D'fhreagair an t-óstach ach níl rud ar bith ag éisteacht ar an bport sin",
  "connections.title.rename": "Athraigh ainm an naisc seo",
  "connections.title.unresolved": "Níor réitíodh ainm an óstaigh",
  "host.lost": "Gan cheangal le {host}. Ní féidir le Tervin an bhlaosc sin a fheiceáil anois.",
  "host.lost.heard":
    "Gan cheangal le {host}. Chualathas go deireanach ag {at}. Ní féidir le Tervin an bhlaosc sin a fheiceáil anois.",
  "host.lost.task": "Tá Ceangail arís ar chárta an Task, ar an Board.",
  "host.here.files": "Is comhaid ar an Mac seo iad seo. Tá an pána seo ar {host}.",
  "host.here.git": "Is é seo Git ar an Mac seo. Tá an pána faoi fhócas ar {host}.",
  "host.here.review":
    "Léann Review cóip oibre an Mhac seo. Faigh brainse ó {host} chun é a athbhreithniú anseo.",
  "host.here.board":
    "Baineann an Board seo leis an tionscadal ar an Mac seo. Tá an pána faoi fhócas ar {host}.",
  "hostRead.open.files": "Léigh comhaid ar {host}",
  "hostRead.open.git": "Léigh Git ar {host}",
  "hostRead.open.review": "Taispeáin cad a d'athraigh ar {host}",
  "hostRead.open.board": "Taispeáin Board an fhillteáin ar {host}",
  "hostRead.sheet": "Léigh ar {host}",
  "hostRead.sheet.asking": "Ag léamh do chumraíochta ssh…",
  "hostRead.folder": "Fillteán ansin",
  "hostRead.start": "Tosaíonn gach script le",
  "hostRead.agree":
    "Níor seoladh rud ar bith fós. Trí Aontaigh a bhrú ligeann tú do gach brú anseo, agus do gach líne a iarrann tusa nó uirlis ar Tervin a chlóscríobh sa bhlaosc seo, ceann acu seo a sheoladh chuig {host}, go dtí go ndúnann Tervin. Fiafraítear díot fós faoi gach líne.",
  "hostRead.press": "Aontaigh agus léigh",
  "hostRead.back": "Taispeáin an Mac seo",
  "hostRead.files": "Comhaid",
  "hostRead.changes": "Athruithe",
  "hostRead.search": "Cuardaigh",
  "hostRead.says": "An freagra a thug {host} ag {at}. Ní fhairtear rud ar bith ansin.",
  "hostRead.asking": "Ag fiafraí de {host}…",
  "hostRead.busy": "Tá Tervin ag léamh ó {host} fós. Brúigh arís nuair a bheidh a fhreagra aige.",
  "hostRead.again": "Léigh arís",
  "hostRead.readFolder": "Léigh an fillteán",
  "hostRead.readStatus": "Léigh stádas Git",
  "hostRead.emptyFolder": "Tá an fillteán seo folamh.",
  "hostRead.clean": "Ní thuairiscíonn Git ansin aon chomhad athraithe.",
  "hostRead.unopened": "ní comhad é is féidir le Tervin a léamh",
  "hostRead.link": "nasc",
  "hostRead.words": "Cuardaigh {host}",
  "hostRead.inText": "I dtéacs",
  "hostRead.inNames": "In ainmneacha",
  "hostRead.none": "Ní bhfuarthas rud ar bith ar {host}, san fhillteán inar osclaíodh an bhlaosc seo.",
  "hostRead.untrackedFolder": "Ní rianaíonn Git ansin an fillteán seo. Oscail faoi Comhaid é.",
  "hostRead.outside":
    "Tá an comhad seo lasmuigh de {folder}, an áit inar osclaíodh an bhlaosc seo, agus ní rianaíonn Git ansin é. Úsáid an bhlaosc chun é a léamh.",
  "hostRead.close": "Dún",
  "hostRead.emptyFile": "Tá an comhad seo folamh.",
  "hostRead.noDiff": "Ní thuairiscíonn Git ansin aon athrú i dtéacs an chomhaid seo.",
  "hostRead.binary": "Ní téacs é {path}, mar sin níl línte le tarraingt.",
  "hostRead.unmerged": "Tá {path} i gcoinbhleacht chumaisc. Socraigh sa bhlaosc ansin é.",
  "host.link.localhost":
    "Sa phána seo is é {host} localhost, ní an Mac seo, mar sin níor osclaíodh rud ar bith. Cuir an port ar aghaidh i Naisc.",
  "host.reconnect": "Ceangail arís",
  "host.reconnecting": "Ag ceangal…",
  "keptShell.label": "Blaoscanna a fhanann ar óstach",
  "keptShell.hint":
    "Coinnithe ag tmux an óstaigh féin, mar sin maireann siad níos faide ná an nasc agus Tervin. Ní shroichtear rud ar bith go dtí go mbrúnn tú Ceangail arís nó Cuir deireadh. Coinníonn an tmux sin a gclóscríobhann tú ina loga teachtaireachtaí ar feadh tamaill, focal faire san áireamh.",
  "connections.mosh": "Oscail le mosh",
  "tailscale.label": "Tailscale",
  "tailscale.hint":
    "Léite le do tailscale féin nuair a bhrúnn tú, agus ní roimhe sin. Osclaítear meaisín thar ssh, mar aon óstach.",
  "tailscale.ask": "Liostaigh meaisíní",
  "tailscale.asking": "Ag fiafraí de tailscale…",
  "tailscale.online": "Deir Tailscale: ar líne",
  "tailscale.offline": "Deir Tailscale: as líne",
  "tailscale.unsaid": "Ní dúirt Tailscale an bhfuil sé ar líne",
  "tailscale.byAddress": "Oscail de réir seolta",
  "tailscale.byAddress.why": "ssh chuig {ip}, nuair nach n-úsáideann an Mac seo DNS Tailscale",
  "tailscale.none": "Níl aon mheaisín eile ar eolas ag Tailscale ar do tailnet.",
  "tailscale.unreadable": "Gan liostú, mar nárbh fhéidir a n-ainm agus a seoladh a léamh: {n}",
  "hostCopy.open": "Cóipeáil comhaid",
  "hostCopy.open.why": "Taispeánann sé an t-ordú ar dtús. Brúnn tusa Return air.",
  "hostCopy.sheet": "Cóipeáil comhaid: {host}",
  "hostCopy.from": "Comhad ó {host}",
  "hostCopy.folder": "Fillteán ó {host}",
  "hostCopy.to": "Chuig {host}",
  "hostCopy.remote.from":
    "Comhad ar {host}, ceann ag an am. Gan / chun tosaigh tosaíonn sé i d'fhillteán baile ansin.",
  "hostCopy.remote.folder": "Fillteán ar {host}. Gan / chun tosaigh tosaíonn sé i d'fhillteán baile ansin.",
  "hostCopy.leaveOut": "Fág naisc agus rudaí eile nach comhaid ná fillteáin iad ar lár",
  "hostCopy.asks":
    "Iarrann Taispeáin an t-ordú ar {host} na hainmneacha san fhillteán sin. Ní chóipeáiltear rud ar bith fós.",
  "hostCopy.asking": "Ag iarraidh na n-ainmneacha ar {host}…",
  "hostCopy.names":
    "{n, plural, one {Ainm amháin} two {# ainm} few {# ainm} many {# n-ainm} other {# ainm}} le cóipeáil",
  "hostCopy.leftOut":
    "{n, plural, one {Ainm amháin} two {# ainm} few {# ainm} many {# n-ainm} other {# ainm}} fágtha ar lár",
  "hostCopy.remote.to":
    "Cá dtéann sé ar {host}: fillteán, nó ainm nua. Is ionann folamh agus d'fhillteán baile ansin.",
  "hostCopy.local.into": "Cá dtéann an fillteán nua ar an Mac seo",
  "hostCopy.local.what": "Comhad nó fillteán ar an Mac seo",
  "hostCopy.name":
    "Ainm an fhillteáin nua a dtéann sé isteach ann. Má fhágtar folamh é ainmnítear é de réir a gcóipeáiltear agus an óstaigh.",
  "hostCopy.pick.file": "Roghnaigh comhad",
  "hostCopy.pick.folder": "Roghnaigh fillteán",
  "hostCopy.show": "Taispeáin an t-ordú",
  "hostCopy.agree":
    "Osclaíonn sé pána leis an ordú seo ag feitheamh. Ní chóipeáiltear rud ar bith go dtí go mbrúnn tú Return ansin.",
  "hostCopy.press": "Oscail pána leis",
  "hostCopy.pane": "Cóip · {host}",
  "hostCopy.shell":
    "Léann do bhlaosc comhartha athfhriotail, cúlslais nó && ar a bealach féin, mar sin ní féidir le Tervin an t-ordú seo a scríobh di.",
  "keptShell.open": "Oscail blaosc a fhanann",
  "keptShell.open.why":
    "Coinnithe ag tmux an óstaigh féin. Léann tú cad a dhéanann sé ansin sula seoltar rud ar bith.",
  "keptShell.sheet": "Oscail blaosc a fhanann ar {host}",
  "keptShell.folder": "Fillteán ar {host}",
  "keptShell.show": "Taispeáin cad a dhéanann sé",
  "keptShell.reaches": "Sroicheann sé",
  "keptShell.key": "Eochair an óstaigh",
  "keptShell.options": "Roghanna ssh",
  "keptShell.runs": "Ritheann ansin",
  "keptShell.script": "Mar seo atá sé",
  "keptShell.attach": "Ansin, agus ag gach Ceangail arís",
  "keptShell.agree": "Trí Oscail a bhrú aontaíonn tú go gcuirfear é seo ar {host}.",
  "keptShell.press": "Oscail ar {host}",
  "keptShell.opening": "Á oscailt…",
  "keptShell.connected": "ceangailte",
  "keptShell.heard": "chualathas go deireanach {at}",
  "keptShell.unconfirmed": "Níorbh fhéidir le Tervin a dheimhniú go ndearnadh é",
  "keptShell.missing":
    "ní raibh sé ar {host} a thuilleadh nuair a fiafraíodh ag {at}; níor breathnaíodh aon scoir",
  "keptShell.end": "Cuir deireadh le blaosc ar {host}",
  "keptShell.end.sure": "Cuir deireadh léi agus lena bhfuil ag rith inti",
  "keptShell.keep": "Coinnigh í",
  "keptShell.forget": "Déan dearmad",
  "keptShell.forget.why": "Baineann sé den liosta í. Ní chuirtear deireadh le blaosc atá fós ar an óstach.",
  "palette.placeholder.hex": "#rrggbb",
  "palette.title.terminalPalette": "Pailéad teirminéil",
  "palette.title.textAndCursor": "Téacs agus cúrsóir",
  "palette.title.background": "Cúlra",
  "palette.background.label": "Taobh thiar de gach rud sa teirminéal",
  "palette.background.hint":
    "Má fhágtar folamh é cuirtear an teirminéal ar ais ar chúlra, téacs agus cúrsóir théama na fuinneoige. Tarraingítear téacs atá róghar dó le bheith inléite níos éadroime nó níos dorcha.",
  "palette.background.own":
    "Is leo seo a tharraingíonn cláir iad féin, agus is orthu a tharraingítear an teirminéal taobh thiar díobh. Ní athraíonn rud ar bith lasmuigh den teirminéal.",
  "palette.background.theme":
    "Is leo seo a tharraingíonn cláir iad féin. Is é cúlra théama na fuinneoige atá taobh thiar díobh.",
  "settings.field.action": "Gníomh",
  "settings.field.argument": "Argóint",
  "settings.field.cursorStyle": "Stíl an chúrsóra",
  "settings.field.dimInactivePanes": "Doiléirigh pánaí neamhghníomhacha",
  "settings.field.fontWeight": "Meáchan cló an teirminéil",
  "settings.field.fontWeightBold": "Meáchan trom an teirminéil",
  "settings.field.letterSpacing": "Spásáil litreacha an teirminéil",
  "settings.field.minimumContrast": "An chodarsnacht is lú",
  "settings.field.interfaceZoom": "Méid an chomhéadain",
  "settings.label.focusFollowsMouse": "Glacann an pána faoin bpointeoir an méarchlár",
  "settings.focusFollowsMouse.hint":
    "Nuair a bhogann an pointeoir isteach ann, agus ní fad atá rud ar bith oscailte os cionn na bpánaí, cnaipe brúite ná tú ag clóscríobh i mbosca téacs.",
  "settings.label.tmuxKeys": "Eochracha tmux",
  "settings.tmuxKeys.switch": "Úsáid eochracha réamhshocraithe tmux taobh thiar de Ctrl-b",
  "settings.tmuxKeys.hint":
    "I bpána teirminéil, fanann Ctrl-b le dara heochair, mar a dhéanann tmux. Seolann Ctrl-b faoi dhó ceann chuig an gclár. Tagann do cheangail féin ar dtús, agus comhairtear uimhir chluaisín ó 1.",
  "settings.tmuxKeys.absent":
    "Níl gníomh ag Tervin do na heochracha tmux seo. Tar éis Ctrl-b, ghníomhódh tmux orthu agus seolann Tervin an eochair chuig an gclár: {keys}",
  "settings.label.pasteOnClick": "Greamaigh le cliceáil",
  "settings.pasteOnClick.off": "Osclaíonn deaschliceáil roghchlár an phána.",
  "settings.pasteOnClick.middle":
    "Greamaíonn lárchliceáil mar a dhéanann Command-V, mura n-úsáideann an clár sa phána an luch.",
  "settings.pasteOnClick.right":
    "Greamaíonn deaschliceáil mar a dhéanann Command-V, mura n-úsáideann an clár sa phána an luch. Osclaíonn Control-chliceáil roghchlár an phána.",
  "settings.field.terminalPaddingX": "Spás taobh le téacs an teirminéil",
  "settings.field.terminalPaddingY": "Spás os cionn agus faoi théacs an teirminéil",
  "settings.terminalPadding.hint":
    "Ó imeall an phána go dtí an téacs, i ngach pána. Tá 3 px breise ar chlé, áit a dtarraingítear fráma ordaithe, agus 2 px breise ag an mbun. Fágann níos mó spáis níos lú colún agus rónna.",
  "settings.label.fullScreenPadding": "Corrlach timpeall ar chláir lánscáileáin",
  "settings.label.compactCommands": "Dlúthaigh orduithe críochnaithe",
  "settings.fontWeight.hint":
    "Tarraingíonn an cló an meáchan is gaire atá aige. Tá 400 agus 500 ag an JetBrains Mono a thagann leis, agus déantar a chló trom astu.",
  "settings.minimumContrast.hint":
    "Tarraingítear téacs teirminéil atá níos gaire dá chúlra ná seo níos éadroime nó níos dorcha. Fágann 1 gach dath mar a shocraigh an clár é; is é 4.5 an figiúr is gnách do théacs coirp.",
  "settings.label.terminalImage": "Pictiúr taobh thiar den teirminéal",
  "settings.terminalImage.hint":
    "PNG nó JPEG ón Mac seo, suas le 20 MB. Coinníonn Tervin cóip ina fhillteán féin agus tarraingíonn sé doiléir í, taobh thiar den teirminéal agus in aon áit eile ní tharraingíonn.",
  "settings.field.terminalImageStrength": "Neart an phictiúir",
  "settings.terminalImage.limit":
    "Is é {limit}% an méid is mó a cheadaíonn an pictiúr seo le {palette} sula mbíonn téacs i ndathanna an teirminéil féin deacair le léamh. Cuirtear teorainn dá cuid féin ar phána a bhfuil pailéad eile ag a phróifíl.",
  "settings.terminalImage.noRoom":
    "Ní tharraingítear é le {palette}: ag neart ar bith déanann an pictiúr seo ceann dá dhathanna deacair le léamh. D'fhéadfadh spás a bheith ag pailéad nó pictiúr eile.",
  "settings.terminalImage.failed": "Gan tarraingt, mar sin tá a dhath lom ag an teirminéal. {why}",
  "settings.fullScreenPadding.hint":
    "Ar siúl, coinníonn clár ar nós vim nó htop an spás a socraíodh thuas. Múchta, tugann sé an pána ar fad dó, is cuma cad atá socraithe. Athraítear méid an phána de réir mar a osclaíonn agus a dhúnann an clár.",
  "settings.interfaceZoom.hint":
    "An fhuinneog ar fad, an teirminéal san áireamh. Ní athraíonn Command-plus ná Command-minus ach cló an teirminéil.",
  "settings.interfaceZoom.failed": "Níorbh fhéidir méid an chomhéadain a athrú: {reason}",
  "settings.field.keyVariable": "Ainm athróg na heochrach (roghnach)",
  "settings.field.name": "Ainm",
  "settings.field.endpointUrl": "Seoladh",
  "settings.field.acpCommand": "Ordú",
  "settings.placeholder.workspacePalette": "Pailéad an spáis oibre",
  "settings.nav.appearance": "Cuma",
  "settings.nav.appearance.line":
    "An fhuinneog, dathanna agus cló an teirminéil, agus mar a iompraíonn pána.",
  "settings.nav.approvals": "Faomhadh",
  "settings.nav.approvals.line":
    "Coinníonn Tervin an gníomhaire agus fiafraíonn sé díot ar dtús nuair a iarrann sé aon cheann díobh seo a rith. Taifeadtar gach freagra i Stair.",
  "settings.nav.providers": "Soláthraithe samhlacha",
  "settings.nav.providers.line":
    "Cén soláthraí a fhreastalaíonn ar gach gníomhaire, an bhfuil a athróg eochrach socraithe, agus cad a thuairiscíonn tástáil a bhrúnn tú.",
  "providers.cli.manages": "Bainistíonn {binary} a shíniú isteach féin; ní léann Tervin é.",
  "providers.cli.unread":
    "Níor léigh Tervin PATH do bhlaoisce logála isteach fós, mar sin níor lorg sé {binary}.",
  "providers.cli.absent": "Níl {binary} ar PATH Tervin ná ar PATH do bhlaoisce logála isteach.",
  "providers.cli.unproven": "Níorbh fhéidir a sheiceáil an bhfuil {binary} suiteáilte: {reason}.",
  "providers.variable.set": "Tá {name} socraithe i dtimpeallacht Tervin{namedBy}.",
  "providers.variable.notSet": "Níl {name} socraithe i dtimpeallacht Tervin{namedBy}.",
  "providers.variable.namedBy": ", ainmnithe ag próifíl {profiles}",
  "providers.result.answered":
    "Sroicheadh {host}, {models, plural, one {# samhail} two {# shamhail} few {# shamhail} many {# samhail} other {# samhail}} liostaithe, {time}.",
  "providers.result.answeredMore":
    "Sroicheadh {host}, {models, plural, one {# samhail} two {# shamhail} few {# shamhail} many {# samhail} other {# samhail}} liostaithe sa fhreagra seo, {time}; deir an soláthraí go bhfuil tuilleadh ann.",
  "providers.result.fromLoginShell": "Léadh an eochair ó do bhlaosc logála isteach.",
  "providers.result.refused": "Níl rud ar bith ag freagairt ag {host}. Seiceáilte {time}.",
  "providers.result.undecided":
    "Níorbh fhéidir a fháil amach cad atá ag {host}: {reason}. Seiceáilte {time}.",
  "providers.result.signedIn": "Tuairiscíonn {command} go bhfuil sé sínithe isteach, {time}.",
  "providers.result.notSignedIn": "Tuairiscíonn {command} nach bhfuil sé sínithe isteach, {time}.",
  "providers.result.noKey": "Níl eochair socraithe. Ní bhfuarthas {binary} ar PATH ach oiread.",
  "providers.result.unset":
    "Níl {name} socraithe i do thimpeallacht: níl sé i dtimpeallacht Tervin ná i dtimpeallacht do bhlaoisce logála isteach. Níor seoladh rud ar bith.",
  "providers.result.unusable": "{name} {where}: {reason}, mar sin níor seoladh rud ar bith.",
  "providers.result.unusable.tervin": "i dtimpeallacht Tervin",
  "providers.result.unusable.loginShell": "i do bhlaosc logála isteach",
  "providers.result.couldNotCheckVariable":
    "Níorbh fhéidir a sheiceáil an bhfuil {name} socraithe: {reason}.",
  "providers.result.couldNotCheckCli": "Níorbh fhéidir seiceáil le {command}: {reason}.",
  "providers.reading": "Ag léamh na soláthraithe ó Tervin.",
  "providers.error": "Níorbh fhéidir na soláthraithe a léamh: {error}",
  "providers.runtimes": "Freastalaíonn sé ar {ids}.",
  "providers.runtimes.none": "Ní fhreastalaíonn {name} ar aon runtime cláraithe sa leagan seo.",
  "providers.ownConfiguration": "{names}: roghnaíodh an soláthraí ina gcumraíocht féin; ní léann Tervin í.",
  "providers.local.notRun": "Níor rith an t-aimsiú san fhuinneog seo fós.",
  "providers.local.checked": "Seiceáilte {time}.",
  "providers.local.none": "Níl críochphointe samhlacha cláraithe sa leagan seo.",
  "providers.local.answeredNamed":
    "D'fhreagair {product} ag {address} le {models, plural, one {# samhail} two {# shamhail} few {# shamhail} many {# samhail} other {# samhail}}.",
  "providers.local.answered":
    "D'fhreagair {address} le {models, plural, one {# samhail} two {# shamhail} few {# shamhail} many {# samhail} other {# samhail}}.",
  "providers.local.refused": "Gan freagra: {names}.",
  "providers.local.undecided": "Níorbh fhéidir a fháil amach cad atá ag {address}: {reason}.",
  "providers.local.unsetKey":
    "Níl {variable} socraithe sa timpeallacht inar lainseáladh Tervin, mar sin ní iompraíonn iarratais chuig {address} eochair.",
  "providers.button.request": "Tástáil: GET {host}{path} le {variable}",
  "providers.button.requestLoginShell":
    "Tástáil: GET {host}{path} le {variable}, léite ó do bhlaosc logála isteach mura bhfuil sé i dtimpeallacht Tervin",
  "providers.button.cli": "Tástáil: {command}",
  "providers.button.pending": "Ag feitheamh leis an bhfreagra ar thástáil {name}.",
  "providers.refused": "Níor ritheadh an tástáil: {error}",
  "providers.muse.button": "Léigh samhlacha Muse",
  "providers.muse.why":
    "Tosaíonn sé `muse serve --provider echo` le `MUSE_NO_AUTO_UPDATE=1`, iarrann sé a liosta samhlacha air agus dúnann sé é. Níor bhreathnaigh Tervin an ndéanann `muse serve` iarrachtaí líonra nó an dtosaíonn sé aon rud ó do chumraíocht Muse.",
  "providers.muse.busy": "Ag feitheamh le Muse freagra a thabhairt lena liosta samhlacha.",
  "providers.muse.read":
    "{models, plural, one {# samhail} two {# shamhail} few {# shamhail} many {# samhail} other {# samhail}} léite ó thosaigh Tervin. Cuireann lainseáil ar fáil iad.",
  "providers.muse.failed": "Níor léadh samhlacha Muse: {error}",
  "settings.nav.isolation": "Réamhshocruithe leithlisithe",
  "settings.nav.isolation.line":
    "An freagra a thug docker, an tsraith agus an íomhá a dtosaíonn lainseáil anseo uathu, agus seiceáil nach dtosaíonn coimeádáin ach nuair a bhrúitear í.",
  "settings.nav.integrations": "Comhtháthuithe",
  "settings.nav.integrations.line":
    "Roghnaigh athróga timpeallachta agus tástáil naisc le GitHub, Slack agus seacht rianaire.",
  "integrations.reading": "Ag léamh comhtháthuithe…",
  "integrations.notTested": "Gan tástáil",
  "integrations.connected": "Ceangailte",
  "integrations.noAnswer": "Gan freagra",
  "integrations.failed": "Theip",
  "integrations.unsetSlack": "{variable}. Níl webhook socraithe.",
  "integrations.untested": "{variable}, gan tástáil",
  "integrations.sends": "Seolann sé: {fields}",
  "integrations.variable": "Ainm athróg timpeallachta do {name}",
  "integrations.save": "Sábháil",
  "integrations.saving": "Á shábháil…",
  "integrations.test": "Tástáil an nasc: seolann sé chuig {hosts}",
  "integrations.saveFirst": "Sábháil {variable} chun é a thástáil.",
  "integrations.testing": "Á thástáil…",
  "integrations.board": "Sioncrónú boird",
  "integrations.board.none": "{trackers}. Níl ceann ar bith ceangailte.",
  "integrations.board.answered": "D'fhreagair {name} {time}",
  "integrations.board.rest": "Gan cheangal: {trackers}",
  "integrations.board.scope":
    "Iarrann tástáil do chuntas agus coinníonn sí a ainm agus an t-am. Ní léitear ná ní scríobhtar aon cheist (issue).",
  "integrations.host": "Óstach {name}",
  "integrations.hostFirst": "Sábháil óstach {name} chun é a thástáil.",
  "integrations.mcp": "Nascóirí MCP",
  "integrations.mcp.count": "{n} cláraithe",
  "integrations.mcp.none": "Ní ainmnítear freastalaí MCP in aon chomhad cumraíochta a léigh Tervin.",
  "integrations.mcp.session": "{name}: {status} i {thread}",
  "settings.nav.notifications": "Fógraí",
  "settings.nav.notifications.line":
    "Cathain atá gníomhaire ag feitheamh leat, agus cad a ligeann macOS do Tervin a phostáil.",
  "notices.how": "Conas a thagann fógra macOS",
  "notices.length": "Ritheann ordú fada ar a laghad",
  "notices.length.line": "Críochnaíonn cinn níos giorra gan fógra, ar macOS agus ar Slack.",
  "notices.seconds":
    "{n, plural, one {# soicind} two {# shoicind} few {# shoicind} many {# soicind} other {# soicind}}",
  "notices.minutes":
    "{n, plural, one {# nóiméad} two {# nóiméad} few {# nóiméad} many {# nóiméad} other {# nóiméad}}",
  "notices.sound.approval": "Fuaim nuair a theastaíonn faomhadh ó ghníomhaire",
  "notices.sound.password": "Fuaim nuair a iarrann ordú focal faire",
  "notices.sound.threadEnd": "Fuaim nuair a chríochnaíonn Thread",
  "notices.sound.longCommand": "Fuaim nuair a chríochnaíonn ordú fada",
  "notices.sound.program": "Fuaim nuair a chuireann clár fógra chugat",
  "notices.dock": "Preab deilbhín an Dock",
  "notices.dock.line": "Uair amháin do gach fógra, fad atá Tervin sa chúlra.",
  "notices.quiet": "Uaireanta ciúine",
  "notices.quiet.line":
    "Fanann fógraí macOS agus tagann siad le chéile ag an deireadh, gan fuaim. Taispeántar fós a bhfuil ag feitheamh leat i Tervin. Ní choinnítear Slack siar.",
  "notices.quiet.from": "Tosaíonn na huaireanta ciúine",
  "notices.quiet.until": "go dtí",
  "notices.quiet.to": "Críochnaíonn na huaireanta ciúine",
  "notices.past": "Fógraí roimhe seo",
  "notices.past.line":
    "An fiche ceann deireanach de gach cineál ó osclaíodh Tervin. Níl an liosta ach sa chuimhne, mar sin tosaíonn sé folamh ag gach lainseáil.",
  "notices.past.none": "Níl fógra ar bith ó osclaíodh Tervin.",
  "notices.past.muted": "balbhaithe",
  "notices.past.gone": "Níl an rud a raibh an fógra sin faoi oscailte a thuilleadh.",
  "notices.past.nowhere": "Ní raibh an fógra sin faoi phána ná faoi Thread.",
  "notices.past.back": "Ar ais chuig fógraí roimhe seo",
  "notices.kind.approval": "Faomhadh",
  "notices.kind.password": "Focal faire",
  "notices.kind.threadEnd": "Thread",
  "notices.kind.longCommand": "Ordú",
  "notices.kind.program": "Clár",
  "notices.which": "Fuaim na bhfógraí",
  "notices.which.line":
    "Do na cineálacha atá curtha ar siúl thuas. Seinneann Tervin féin gach ceann seachas réamhshocrú macOS, agus ní chiúnaíonn Focus iad sin. Ciúnaíonn uaireanta ciúine, balbhú agus lasc na fuaime i Socruithe an Chórais gach ceann.",
  "notices.which.default": "Réamhshocrú macOS",
  "notices.which.own": "Do chomhad féin",
  "notices.which.choose": "Roghnaigh comhad",
  "notices.which.play": "Seinn",
  "notices.volume": "Airde na bhfógraí",
  "notices.volume.line":
    "D'airde an Mhac seo féin. Ní thugann macOS airde do Tervin dá fhuaim réamhshocraithe.",
  "notices.mutes": "Tionscadail bhalbhaithe",
  "notices.mutes.line":
    "Gan meirge, fuaim ná preabadh macOS ó fhillteán tionscadail ná óna worktree Git. Taispeántar fós a bhfuil ag feitheamh leat i Tervin, agus téann Slack de réir a lasc féin. Coinnithe ar an Mac seo, ní sa tionscadal riamh.",
  "notices.mutes.none": "Níl aon tionscadal balbhaithe.",
  "notices.mutes.add": "Balbhaigh {project}",
  "notices.mutes.remove": "Díbhalbhaigh",
  "notices.mutes.removeNamed": "Díbhalbhaigh {project}",
  "notifications.slack": "Slack",
  "notifications.approval": "Faomhadh iarrtha",
  "notifications.runFailed": "Theip ar run",
  "notifications.gateRefused": "Dhiúltaigh geata ordú",
  "notifications.threadEnd": "Chríochnaigh Thread",
  "notifications.longCommand": "Chríochnaigh ordú fada",
  "notifications.program": "Iarrann clár fógra a chur chugat",
  "notifications.program.local": "Fanann téacs cláir ar an Mac seo.",
  "notifications.noWebhook": "níl webhook socraithe",
  "notifications.includeCommand": "Cuir téacs an ordaithe i bpoist Slack",
  "notifications.includeCommand.line": "Is féidir rúin a bheith in argóintí ordaithe.",
  "notifications.sends": "Seolann sé chuig hooks.slack.com: {fields}",
  "notifications.log": "Loga seachadta",
  "notifications.log.empty": "Níor seoladh rud ar bith chuig Slack fós.",
  "settings.nav.readouts": "Léamha amach",
  "settings.nav.readouts.line":
    "Folaithe mura gcuireann tú ar siúl iad. Tá gach ceann ar fáil ó phailéad na n-orduithe freisin. Taispeántar fadhbanna agus cinntí ar feitheamh i gcónaí.",
  "settings.nav.agentTools": "Uirlisí gníomhaire",
  "settings.nav.agentTools.line":
    "Na gníomhairí a fuair Tervin ar an meaisín seo, agus na próifílí a lainseálann iad.",
  "settings.nav.advanced": "Casta",
  "settings.nav.advanced.line":
    "An méarchlár, crúca na blaoisce, róil, óstaigh, an Ledger, macOS, agus cad é an leagan seo. Coinnítear cuma, eochracha agus conas a sheinneann fógraí i settings.toml freisin i gcomhadlann chumraíochta Tervin.",
  "settings.other": "Socruithe ó theirminéal eile",
  "settings.other.line":
    "A bhfuil iTerm2, Terminal nó Alacritty socraithe aige, taispeánta sula nglacann tú aon chuid de.",
  "settings.other.hint":
    "Léitear comhad nuair a bhrúnn tú cnaipe anseo, agus ní scríobhtar riamh é. Ní ghlactar ach na línte a gcuireann tú tic leo.",
  "settings.other.read": "Léigh",
  "settings.other.readNamed": "Léigh socruithe {app}",
  "settings.other.choose": "Roghnaigh comhad…",
  "settings.other.chooseNamed": "Roghnaigh comhad socruithe de chuid {app}",
  "settings.other.none": "Ní bhfuarthas socruithe {app} san áit ghnách. Is féidir leat comhad a roghnú.",
  "settings.other.partly": "{path}: {problem}",
  "settings.other.settings": "Socruithe ó {app}",
  "settings.other.keys": "Eochracha ó {app}",
  "settings.other.profiles": "Próifílí ó {app}, gach ceann curtha leis mar phróifíl teirminéil",
  "settings.other.offer": "{to}, ó {from}",
  "settings.other.same": "Mar an gcéanna le anois.",
  "settings.other.twice": "Socraíonn líne níos luaithe é.",
  "settings.other.unnamed": "Gan ainm",
  "settings.other.colours": "Dathanna",
  "settings.other.itsColours": "a dhathanna",
  "settings.other.colours.note": "Tógtha ó {app}.",
  "settings.other.colours.some": "Tá {n} de na 16 dhath sa chomhad. Is le Tervin féin na cinn eile.",
  "settings.other.colours.space": "Tá cuid acu i spás datha eile agus léitear iad mar sRGB.",
  "settings.other.colours.background": "Fanann an cúlra mar chúlra Tervin.",
  "settings.other.profile": "Próifíl teirminéil",
  "settings.other.profile.there": "Tá próifíl teirminéil mar í ann cheana.",
  "settings.other.profile.size":
    "Is é {size} méid a cló, agus glacann próifíl teirminéil slánuimhir ó 9 go 24.",
  "settings.other.command": "Ordú",
  "settings.other.command.note":
    "Ritheann sé gach uair a osclaítear pána ón bpróifíl seo. Ní ghlactar é ach in éineacht leis an bpróifíl.",
  "settings.other.command.there": "Tá an phróifíl ann cheana.",
  "settings.other.key.unread": "Ní féidir le Tervin an eochair sin a léamh.",
  "settings.other.key.second":
    "Tagann eochair eile don ghníomh céanna ar dtús, agus tá ceann amháin ag Tervin do gach ceann.",
  "settings.other.key.chosen": "Roghnaigh tú an eochair don ghníomh sin i Tervin.",
  "settings.other.key.yours": "Thug tú an eochair sin do {name} i Tervin.",
  "settings.other.key.twice": "Tá an eochair sin ag líne níos luaithe.",
  "settings.other.command.covered":
    "Tá cuid de clúdaithe ag an socrú Eochracha agus focail faire ar an scáileán, mar sin ní féidir é a ghlacadh gan léamh.",
  "settings.other.key.took": "In ionad eochair Tervin do {names}.",
  "settings.other.key.layer": "Tógann sé an eochair ó {names}.",
  "settings.other.key.tmux": "eochracha tmux, a stopann leis",
  "settings.other.left": "Gan glacadh: {n}",
  "settings.other.leftList": "A bhfágann Tervin ar lár ó {app}",
  "settings.other.take": "Glac leis an méid a bhfuil tic leis",
  "settings.other.nothing": "Níl tic le rud ar bith.",
  "settings.other.done": "Glactha: {n}. Cuirtear pailéid agus próifílí teirminéil le do chuidse.",
  "settings.other.profiles.unread":
    "Níorbh fhéidir do phróifílí teirminéil a léamh, mar sin níor cuireadh ceann ar bith leo.",
  "settings.other.profiles.refused": "Níor sábháladh na próifílí teirminéil.",
  "settings.sets": "Tacair socruithe",
  "settings.sets.line":
    "Cóipeanna ainmnithe de do chuma, socruithe teirminéil agus eochracha, le malartú eatarthu.",
  "settings.sets.hint":
    "Tá gach ceann i bpailéad na n-orduithe freisin. Ní i dtacar: cé mhéad a mhíníonn Tervin, lasc Ghostty, an leanann teirminéil ag rith agus an gcuirtear gníomhairí ar sos, eochracha a rinne tú féin, ná aon rud a chosnaíonn a bhféadfadh clár nó gníomhaire a dhéanamh.",
  "settings.sets.name": "Ainm",
  "settings.sets.save": "Sábháil na socruithe mar atá siad anois",
  "settings.sets.needsName": "Tabhair ainm don tacar ar dtús.",
  "settings.sets.nameTaken": "Tá tacar darb ainm {name} ann cheana.",
  "settings.sets.full": "Coinníonn Tervin {n} tacar ar a mhéad. Scrios ceann ar dtús.",
  "settings.sets.gone": "Níl tacar darb ainm {name} ann a thuilleadh.",
  "settings.sets.saved": "Sábháilte mar {name}.",
  "settings.sets.none": "Níl tacair ar bith fós.",
  "settings.sets.unread": "Níorbh fhéidir na tacair a léamh.",
  "settings.sets.list": "Do thacair socruithe",
  "settings.sets.inUse": "In úsáid",
  "settings.sets.use": "Athraigh",
  "settings.sets.useNamed": "Athraigh go {name}",
  "settings.sets.rename": "Athainmnigh",
  "settings.sets.renameNamed": "Athainmnigh {name}",
  "settings.sets.renamed": "Is é {next} ainm {name} anois.",
  "settings.sets.delete": "Scrios",
  "settings.sets.deleteNamed": "Scrios {name}",
  "settings.sets.deleted": "Scriosadh {name}.",
  "settings.sets.same": "Níl rud ar bith difriúil ó {name}.",
  "settings.sets.used": "Athraíodh go {name}. Socruithe athraithe: {n}.",
  "settings.sets.history": "Is féidir le stair na n-athruithe socruithe agus eochracha a chur ar ais.",
  "settings.sets.palette": "Níl a phailéad teirminéil ann a thuilleadh, mar sin fanann do cheannsa.",
  "settings.sets.key":
    "Fágadh an eochair do {name} mar a bhí, mar go bhfuil an eochair sin ag rud éigin eile anois.",
  "settings.changes.press": "Cuir ar ais gach ceann den {n} a athraíodh leis an mbrú seo",
  "settings.changes.press.done": "Cuireadh ar ais a athraíodh le chéile: {n}.",
  "palette.settingsSet": "Úsáid na socruithe {name}",
  "settings.ghostty": "Cumraíocht Ghostty",
  "settings.ghostty.switch": "Úsáid mo chumraíocht Ghostty",
  "settings.ghostty.hint":
    "Cló, sé dhath déag an téama, cúrsóir, scrollback i línte, cóipeáil, doiléiriú agus eochracha, léite ó chomhaid Ghostty féin, nach scríobhann Tervin chucu choíche. Is ag an méid a shocraigh tú i Tervin atá an lámh in uachtar.",
  "settings.ghostty.none": "Ní bhfuarthas cumraíocht Ghostty ar bith.",
  "settings.ghostty.again": "Léigh arís é",
  "settings.ghostty.values": "Socruithe i do chumraíocht Ghostty",
  "settings.ghostty.keys": "Eochracha ó do chumraíocht Ghostty",
  "settings.ghostty.from": "Ó do chumraíocht Ghostty: {line} ({at})",
  "settings.ghostty.inUse": "Ó Ghostty",
  "settings.ghostty.otherMode": "Gan úsáid: is don cheann eile de sholas agus dorchadas é",
  "settings.ghostty.tervins": "Socraithe i Tervin, a bhfuil an lámh in uachtar aige",
  "settings.ghostty.take": "Úsáid luach Ghostty",
  "settings.ghostty.takeNamed": "Úsáid luach Ghostty do {name}",
  "settings.ghostty.took": "In ionad eochair Tervin do {names}",
  "settings.ghostty.unused": "Línte nach n-úsáideann Tervin: {n}",
  "settings.ghostty.unusedList": "Línte de do chumraíocht Ghostty nach n-úsáideann Tervin",
  "settings.ghostty.keyTaken":
    "Úsáideann do chumraíocht Ghostty an eochair seo do {name}. Taifead ceann anseo chun é a fháil ar ais.",
  "settings.theme": "Téama",
  "settings.theme.line": "Baineann sé leis an bhfuinneog timpeall an teirminéil.",
  "settings.theme.system": "Córas",
  "settings.theme.dark": "Dorcha",
  "settings.theme.light": "Geal",
  "settings.theme.unreadable":
    "Níor fhreagair an meaisín seo nuair a d'iarr Tervin a chuma, mar sin tá Córas dorcha.",
  "settings.terminalColours": "Dathanna an teirminéil",
  "settings.terminalColours.line": "Coinníonn an teirminéal a phailéad féin.",
  "settings.terminalColours.follow": "Lean an téama",
  "settings.terminalColours.dark": "Dorcha i gcónaí",
  "settings.on": "Ar siúl",
  "settings.off": "Múchta",
  "settings.rules.title": "Do rialacha",
  "settings.rules.readOnly":
    "Diúltaíonn rialacha a chuireann tú leis anseo d'ordú aon uair a chuirtear faoi bhráid Tervin Rules é: ag gníomhaire a gcuireann Tervin geata air, céim sreabhaidh oibre, truicear nó tervin ctl. Tagann rialacha ionsuite le Tervin agus ní féidir iad a bhaint; is féidir ceann a fhiafraíonn a mhúchadh.",
  "settings.rules.none": "Níl aon rialacha cumraithe.",
  "settings.rules.readAsGit": "agus gach litriú a léann Tervin mar an t-ordú git céanna",
  "settings.rules.whose.builtIn": "Ionsuite",
  "settings.rules.whose.yours": "Do chuidse",
  "settings.rules.whose.project": "Tionscadal {name}",
  "settings.rules.try.title": "Triail ordú",
  "settings.rules.try.line":
    "A d'fhreagródh Tervin Rules dá rithfeá anseo é. Ní ritear, ní choinnítear ná ní thaifeadtar rud ar bith. Fiafraíonn gníomhaire an rud céanna le tervin ctl try-command.",
  "settings.rules.try.field": "Ordú le triail",
  "settings.rules.try.go": "Triail",
  "settings.rules.try.allow": "Rithfeadh sé",
  "settings.rules.try.ask": "D'fhiafrófaí díot",
  "settings.rules.try.deny": "Dhiúltófaí dó",
  "settings.rules.try.rule": "Arna chinneadh ag an riail “{name}”.",
  "settings.rules.try.check": "Arna fhiafraí ag seiceáil {check} de chuid Tervin.",
  "settings.rules.try.risk": "Léann Tervin an líne seo mar riosca {level}.",
  "settings.rules.try.expansion": "Léann na rialacha é mar: {line}",
  "settings.rules.project.title": ".tervin/policy.yaml",
  "settings.rules.project.absent":
    "Níl sé sa tionscadal seo. Ní scríobhann Tervin é choíche. Is féidir le comhad atá tiomnaithe anseo rialacha a chur leis a dhiúltaíonn nó a fhiafraíonn; teastaíonn d'fhaomhadh ar an gcomhad ó riail a cheadaíonn.",
  "settings.rules.project.unusable": "Níl aon riail uaidh i bhfeidhm: {reason}",
  "settings.rules.project.inForce":
    "Tá a chuid rialacha a dhiúltaíonn nó a fhiafraíonn i bhfeidhm laistigh den tionscadal seo. Níl riail a cheadaíonn i bhfeidhm ach amháin fad atá na bearta beachta seo faofa agat; cuireann aon athrú ar an gcomhad deireadh leis an bhfaomhadh.",
  "settings.rules.project.needsApproval":
    "Tá {count, plural, one {# riail} two {# riail} few {# riail} many {# riail} other {# riail}} ann a cheadaíonn gan fiafraí. Níl siad i bhfeidhm. Léigh an comhad thíos; ní fhaomhann a fhaomhadh ach na bearta seo.",
  "settings.rules.project.approved":
    "D'fhaomh tú na bearta seo, mar sin tá a chuid rialacha a cheadaíonn i bhfeidhm anseo.",
  "settings.rules.project.approve": "Faomh an comhad seo",
  "settings.rules.project.withdraw": "Tarraing siar an faomhadh",
  "settings.rules.remove": "Bain",
  "settings.rules.add": "Cuir riail diúltaithe leis",
  "settings.rules.form.name": "Ainm na rialach",
  "settings.rules.form.match": "Meaitseálann",
  "settings.rules.form.pattern": "Patrún",
  "settings.rules.form.reason": "An chúis a insítear don ghníomhaire",
  "settings.rules.form.reasonDefault": "Riail a mheaitseáil “name”.",
  "settings.rules.form.effect":
    "Diúltaigh i gcónaí. Ní dhéanann na rialacha a chuirtear leis anseo ach diúltú; ní chuirtear fiafraí ná ceadú leis ón bhfuinneog sa leagan seo.",
  "settings.rules.kind.prefix": "Tosaíonn le",
  "settings.rules.kind.exact": "Beacht",
  "settings.rules.kind.program": "Clár",
  "settings.rules.kind.regex": "Regex",
  "settings.rules.contract":
    "Cinneann athrú anseo cad a iarrtar tar éis é a dhéanamh; is leatsa fós iarratas atá ag feitheamh leat cheana a fhreagairt, ach amháin go ndiúltaíonn faomhadh ceann a chlúdaíonn riail diúltaithe anois dó. Léann Tervin eile atá oscailte cheana an t-athrú nuair a thosaíonn sé an chéad uair eile.",
  "settings.rules.category.deleting": "Comhaid á scriosadh",
  "settings.rules.category.deleting.line":
    "rm le -r nó -f, find -delete agus git clean, sa tionscadal nó lasmuigh de.",
  "settings.rules.category.git": "Push éigeantach nó reset crua",
  "settings.rules.category.git.line":
    "Gach git push, mar ní deir an t-ordú i gcónaí cad a fhorscríobhann sé, agus git reset --hard.",
  "settings.rules.category.installing": "Pacáistí á suiteáil",
  "settings.rules.category.installing.line":
    "npm install, pip install, brew install agus orduithe cosúil leo.",
  "settings.rules.category.publishing": "Pacáistí á bhfoilsiú",
  "settings.rules.category.publishing.line":
    "npm publish, cargo publish, docker push agus orduithe cosúil leo.",
  "settings.rules.category.sudo": "Orduithe a úsáideann sudo",
  "settings.rules.category.sudo.line": "sudo agus doas, nuair atá an t-ordú a ritheann siad ar an líne.",
  "settings.rules.category.ssh": "Eochracha SSH á n-athrú",
  "settings.rules.category.ssh.line": "ssh-keygen agus ssh-add.",
  "settings.rules.category.network": "Iarratais líonra",
  "settings.rules.category.network.line": "curl, wget, ssh, scp agus orduithe cosúil leo, chuig aon óstach.",
  "settings.rules.category.some": "Tá cuid acu seo múchta thíos.",
  "settings.rules.switch": "Fiafraigh faoi {name}",
  "settings.rules.off.title": "Stop den fhiafraí faoi seo?",
  "settings.rules.off.warning":
    "Ligfidh Tervin dóibh seo rith gan fiafraí díot: {names}. Áirítear air sin gníomhaire, céim sreabhaidh oibre, truicear agus tervin ctl. B'fhéidir nach féidir a n-athraíonn siad a chealú.",
  "settings.rules.off.rest":
    "Diúltaíonn rialacha a dhiúltaíonn fós, agus fiafraíonn Tervin fós faoi aon rud eile a mheasann sé a bheith rioscúil ar an líne chéanna. Is féidir leat é seo a chur ar siúl arís anseo.",
  "settings.rules.off.keep": "Lean den fhiafraí",
  "settings.rules.off.confirm": "Stop den fhiafraí",
  "settings.rules.unread":
    "Níorbh fhéidir le Tervin a rialacha a léamh, mar sin níl aon cheann liostaithe. Cuireann an t-inneall a chóip féin i bhfeidhm fós. {reason}",
  "settings.rules.effect.allow": "Ceadaigh",
  "settings.rules.effect.ask": "Fiafraigh gach uair",
  "settings.rules.effect.classified": "Fiafraigh mura bhfaomh tú é",
  "settings.rules.effect.deny": "Diúltaigh i gcónaí",
  "settings.rules.disabled": "Múchta",
  "settings.observed.title": "Gníomhairí a tosaíodh lasmuigh de Tervin",
  "settings.observed.line":
    "Breathnaithe amháin. Taifeadann Tervin a gcuid orduithe ach ní féidir leis iad a chur ar sos ná a stopadh, mar sin níl feidhm ag na rialacha seo.",
  "settings.readout.tokens": "Úsáid token",
  "settings.readout.tokens.line": "Taispeánta i gceanntásc phána an ghníomhaire lena mbaineann sé.",
  "settings.readout.cost": "Costas",
  "settings.readout.cost.line":
    "Taispeáin airgead a thuairiscíonn runtime i léamh amach an teirminéil. Taispeánann Úsáid freisin meastacháin dhátaithe do thuairiscí token incháilithe.",
  "settings.readout.load": "Ualach an mheaisín",
  "settings.readout.versions": "Leaganacha uirlisí",
  "settings.readout.python": "Timpeallacht Python",
  "settings.readout.python.line":
    "In aice le brainse gach pána: an timpeallacht fhíorúil nó timpeallacht conda atá gníomhach ina bhlaosc.",
  "settings.readout.node": "Leagan Node",
  "settings.readout.node.line":
    "In aice le brainse gach pána: an leagan i bhfillteán an node a thosódh a bhlaosc. Ní ritheann Tervin clár ar bith dó, mar sin ní thaispeánann node nach n-ainmníonn a fhillteán leagan rud ar bith.",
  "settings.readout.kube": "Comhthéacs Kubernetes",
  "settings.readout.kube.line":
    "In aice le brainse gach pána: an comhthéacs reatha sa chomhad a thugann a bhlaosc do kubectl. Ní osclaíonn Tervin an comhad sin ach don ainm seo.",
  "settings.tools.unread":
    "Níorbh fhéidir le Tervin a sheiceáil cé na huirlisí gníomhaire atá suiteáilte. {reason}",
  "settings.tools.checking": "Ag seiceáil cé na huirlisí gníomhaire atá suiteáilte.",
  "settings.tools.none": "Níl aon uirlisí gníomhaire ar eolas ag Tervin le lorg.",
  "settings.hostPlugins.reading": "Ag fiafraí de claude, codex agus muse cé na breiseáin atá acu.",
  "settings.hostPlugins.unknotPane": "Ní iompraíonn óstach a thosaítear i bpána aon TERVIN_AGENT.",
  "settings.hostPlugins.unread":
    "Níorbh fhéidir le Tervin fiafraí de na hóstaigh cé na breiseáin atá acu. {reason}",
  "settings.hostPlugins.readAt": "Breiseáin, mar a liostaigh gach óstach iad ag {time}.",
  "settings.hostPlugins.notInstalled": "Ní bhfuarthas {binary} ar an PATH logála isteach.",
  "settings.hostPlugins.unproven": "Níorbh fhéidir a insint an bhfuil {binary} suiteáilte: {reason}",
  "settings.hostPlugins.failed": "Theip ar `{command}`: {reason}",
  "settings.hostPlugins.timedOut": "Níor fhreagair `{command}` laistigh de 10 s.",
  "settings.hostPlugins.noPlugins": "Ní thuairiscíonn {binary} aon bhreiseáin.",
  "settings.hostPlugins.cell": "{host} {version}",
  "settings.hostPlugins.cellDisabled": "{host} {version}, díchumasaithe",
  "settings.hostPlugins.from": " ó {marketplace}",
  "settings.hostPlugins.skills": "Scileanna {host}: {names}",
  "settings.hostPlugins.family": ", léite mar {family}",
  "settings.hostPlugins.codexRemote":
    "Fiafraítear de Codex gan a chatalóg chian, a d'fhéadfadh nóiméid a thógáil: ní liostaítear breiseán a choinníonn sé ag OpenAI.",
  "settings.hostPlugins.museSkills": "Scileanna Muse sa tionscadal seo: {names}",
  "settings.hostPlugins.museSkillsNone": "Ní liostaíonn Muse aon scileanna sa tionscadal seo.",
  "settings.hostPlugins.museSaid": "Deir Muse: {said}",
  "settings.hostPlugins.codexSkills": "Scileanna Codex sa tionscadal seo: {names}",
  "settings.hostPlugins.codexSkillsNone": "Ní liostaíonn Codex aon scileanna sa tionscadal seo.",
  "settings.hostPlugins.codexSkillsNote": "Liosta scileanna Codex: {said}.",
  "settings.hostPlugins.notListed": "Ní liostaíonn {host} é.",
  "settings.hostPlugins.notAsked":
    "Níor fiafraíodh de {host}, mar sin ní fios an bhfuil an breiseán seo aige.",
  "settings.hostPlugins.notRead":
    "Níor thug {host} aon liosta breiseán a d'fhéadfadh Tervin a léamh, mar sin ní fios an bhfuil an breiseán seo aige.",
  "settings.hostPlugins.held": "Coinníonn Muse é seo go dtí go bhfaomhann tú é.",
  "settings.hostPlugins.activate": "Gníomhachtaigh ar Muse",
  "settings.hostPlugins.museMarketplaces":
    "Ní dúirt Muse cé na margaí atá aige, mar sin ní thairgtear suiteáil ar bith air.",
  "settings.hostPlugins.museTrust":
    "Coinníonn Muse crúcaí agus freastalaithe MCP an bhreiseáin go dtí go bhfaomhann tú iad; liostaíonn Tervin anseo ar dtús iad.",
  "settings.hostPlugins.museActivate":
    "Ligeann gach líne approve do Muse ceann de na rudaí atá liostaithe thuas a rith. Stopann an líne roimpi an rith má tá sé sin athraithe ó shin.",
  "settings.hostPlugins.disabled": "Díchumasaithe",
  "settings.hostPlugins.install": "Suiteáil ar {host}",
  "settings.hostPlugins.consent":
    "Clóscríobhann Rith na línte seo sa phána faoi fhócas ceann ar cheann, agus cuirtear gach ceann faoi bhráid Tervin Rules ar dtús. Ní sheoltar rud ar bith sula mbrúnn tú Rith.",
  "settings.hostPlugins.codexTrust":
    "Coinníonn Codex crúcaí an bhreiseáin gan iontaoibh go dtí go gcuireann tú muinín iontu i codex; ní scipeálann Tervin é sin riamh.",
  "settings.hostPlugins.run": "Rith",
  "settings.hostPlugins.cancel": "Cealaigh",
  "settings.hostPlugins.noPane": "Níl pána le seo a rith ann.",
  "settings.diagnostics": "Diagnóisic",
  "settings.diagnostics.line": "Logaí, an deamhan, innéacs na gconairí, agus leaganacha uirlisí.",
  "settings.diagnostics.open": "Oscail diagnóisic",
  "settings.skills": "Scileanna an tionscadail",
  "settings.skills.none":
    "Ní scríobhann Tervin .tervin/skills/ ach nuair a ardaíonn tú nóta faofa go scil i nDiagnóisic, agus níl ceann sa tionscadal seo.",
  "settings.skills.some":
    "{n, plural, one {# scil} two {# scil} few {# scil} many {# scil} other {# scil}} i .tervin/skills/: {names}. Ní chuireann Tervin ceann leis ach nuair a ardaíonn tú nóta faofa.",
  "settings.skills.reading": "Ag léamh .tervin/skills/…",
  "settings.skills.open": "Oscail Diagnóisic",
  "settings.warden": "Warden",
  "settings.warden.reading": "Ag lorg CLI Warden…",
  "settings.warden.line": "CLI {cli} · stór {store}",
  "settings.warden.notFound": "Gan aimsiú",
  "settings.warden.check": "Seiceáil an leagan",
  "settings.decisions": "Stair na gcinntí",
  "settings.decisions.line":
    "Gach Ceadaigh uair amháin, Diúltaigh, agus ordú breathnaithe, leis an tseiceáil séala agus an easpórtáil.",
  "settings.decisions.open": "Oscail i Stair",
  "settings.field.scope": "Raon",
  "settings.field.scrollbackLinesPerPane": "Línte scrollback in aghaidh an phána",
  "settings.field.settings": "Socruithe",
  "template.newBranch": "Ainm an bhrainse nua. Ní mór gan é a bheith ann fós.",
  "template.base": "An brainse le tosú uaidh. Ciallaíonn folamh an tiomantas atá seiceáilte amach anois.",
  "template.pickFolder": "Roghnaigh fillteán…",
  "template.worktree.whole":
    "Déanann Oscail worktree Git ag {path} ar an mbrainse nua {branch}, ag tosú ó {base} ({commit}). Ní bhaineann Tervin é riamh.",
  "template.worktree.head": "an tiomantas atá seiceáilte amach anois",
  "template.worktree.leftUnopened":
    "Rinneadh an worktree ag {path} agus tá sé ann fós. Níor osclaíodh rud ar bith ann agus níor ritheadh aon ordú, mar gur dúnadh a athbhreithniú nó gur athraigh an tionscadal ar dtús.",
  "template.worktree.elsewhere":
    "Níor ritheadh aon ordú. Sa worktree nua, téann {path} go fillteán eile seachas an ceann a chonaic tú. Tairgtear gach ordú ina theirminéal.",
  "template.offered": "Níor ritheadh é. Tairgtear ina theirminéal é, agus brúnn tusa Return.",
  "template.noShell": "Níor thosaigh a bhlaosc.",
  "template.worktree.dirs": "Osclaíonn pána nach bhfuil a fhillteán sa tiomantas sin ag fréamh an worktree.",
  "template.asksFirst":
    "Fiafraíonn an leagan amach seo sula n-osclaíonn sé. Le do fhreagraí ann, taispeántar anseo ar dtús gach rud a d'osclódh agus a rithfeadh sé.",
  "template.startsNothing": "Ní thosaítear aon ordú.",
  "template.starts":
    "Ritear gach ordú thuas ina theirminéal féin, ach amháin nuair a deir sé a mhalairt, tar éis do Tervin Rules é a léamh. Tosaíonn cluaisín a osclaíonn taobh thiar de cheann eile a chuid orduithe nuair a théann tú chuige an chéad uair.",
  "template.open": "Oscail",
  "template.openAndStart":
    "Oscail agus rith {n, plural, one {# ordú} two {# ordú} few {# ordú} many {# n-ordú} other {# ordú}}",
  "template.review": "Athbhreithnigh",
  "template.back": "Ar ais",
  "template.cancel": "Cealaigh",
  "template.window": "Fuinneog {n}",
  "template.windows": "{n} fuinneog",
  "template.asks": "iarrann sé {names}",
  "template.in": "in",
  "template.runs": "Osclaíonn",
  "template.notStarted": "Níor ritheadh {command} i {title}. {reason}",
  "template.chosenGone":
    "Tá an leagan amach a osclaíonn Cluaisín nua imithe, mar sin is teirminéal é seo. Deir Socruithe, Cuma cad a osclaíonn Cluaisín nua.",
  "template.opensIn": "Osclaíonn in",
  "template.opensIn.saved": "Na fillteáin chéanna",
  "template.opensIn.folder": "Fillteán a roghnaíonn tú",
  "template.opensIn.worktree": "Worktree Git nua",
  "template.kind.text": "Iarr téacs",
  "template.kind.folder": "Iarr fillteán",
  "template.kind.branch": "Iarr brainse",
  "template.kind.host": "Iarr óstach",
  "template.kind.none": "Ní ceist í",
  "template.everyWindow": "Gach fuinneog, ní an ceann seo amháin",
  "template.editorHint":
    "Scríobh {example} in ordú chun go n-iarrfaí ort é. Taispeánann leagan amach a fhiafraíonn gach ordú duit le do fhreagraí ann, agus ritheann sé iad nuair a bhrúnn tú Oscail.",
  "commandFile.title": "Rith an comhad seo?",
  "commandFile.where": "Comhad",
  "commandFile.target": "Téann go",
  "commandFile.internet": "Mharcáil macOS an comhad seo mar cheann ón idirlíon.",
  "commandFile.internetFrom": "Mharcáil macOS an comhad seo mar cheann ón idirlíon, tugtha ag {app}.",
  "commandFile.hiddenText":
    "Tá carachtair sa téacs nach dtarraingíonn rud ar bith nó a athraíonn ord a léitear ({marks}). Ainmnítear gach ceann san áit a bhfuil sé.",
  "commandFile.hiddenName":
    "Tá carachtair i gconair an chomhaid nach dtarraingíonn rud ar bith nó a athraíonn ord a léitear ({marks}), mar sin ní ritear é ón áit seo.",
  "commandFile.what": "Osclaíonn Rith cluaisín nua i {cwd} agus cuireann sé isteach",
  "commandFile.run": "Rith",
  "commandFile.cancel": "Cealaigh",
  "commandFile.close": "Dún",
  "commandFile.notRun": "Níor ritheadh {path}. {reason}",
  "commandFile.tabEnded": "Chríochnaigh blaosc an chluaisín nua ar dtús.",
  "commandFile.remote":
    "Osclaíonn do phróifíl réamhshocraithe teirminéil blaosc ar mheaisín eile, agus is ar an gceann seo atá an comhad.",
  "commandFile.denied": "Níor faomhadh iarratas faoina bhfuil ann.",
  "commandFile.typed": "Ní raibh leid fholamh ag a chluaisín nua a thuilleadh.",
  "commandFile.noPrompt":
    "Níor thaispeáin blaosc an chluaisín nua aon leid fholamh laistigh de 20 soicind. D'fhéadfadh sí a bheith ag fiafraí rud éigin, nó líne a thosaigh tú a bheith aici.",
  "settings.app.editor": "Oscail comhaid in",
  "settings.app.editor.line":
    "An áit a n-osclaíonn brú ar chonair chomhaid i bpána í, ag an líne a ainmníonn an t-aschur, agus an colún nuair a ghlacann an eagarthóir ceann.",
  "settings.app.editor.panel": "Painéal comhad Tervin",
  "settings.app.editor.own": "M'ordú féin",
  "settings.app.editor.missing":
    "Ní bhfuarthas aon chlár a osclaíonn comhaid do: {names}. Is féidir aip a shuiteáil gan a huirlis líne ordaithe.",
  "settings.app.editor.unproven": "Níorbh fhéidir a sheiceáil: {names}. {reason}",
  "settings.app.editor.gone":
    "Roghnaíodh {name} agus ní bhfuarthas aon chlár a osclaíonn comhaid dó, mar sin osclaíonn comhaid i bpainéal comhad Tervin.",
  "settings.app.editor.command": "D'ordú",
  "settings.app.editor.command.line":
    "Clár agus a argóintí, tosaithe go díreach agus ní trí bhlaosc riamh. Scríobh {file}, {line} agus {column} san áit a dtéann siad; gan {file}, is é an comhad an argóint dheireanach.",
  "settings.app.editor.save": "Úsáid an t-ordú seo",
  "settings.app.web": "Oscail seoltaí gréasáin in",
  "settings.app.web.line":
    "Roghnaigh aip do shuíomh: github.com, *.example.com do gach suíomh faoi, nó github.com/acme do chuid amháin. Is ag an riail is beaichte atá an lámh in uachtar. Gan riail, osclaíonn do bhrabhsálaí réamhshocraithe é.",
  "settings.app.web.site": "Suíomh",
  "settings.app.web.add": "Roghnaigh aip…",
  "settings.app.web.opens": "Osclaíonn sé i {name}.",
  "settings.app.web.gone":
    "Níl {name} ag {app} a thuilleadh. Deir brú ar sheoladh é sin agus tairgeann sé do bhrabhsálaí réamhshocraithe.",
  "settings.app.web.remove": "Bain",
  "settings.app.web.removeWhat": "Bain an riail do {site}",
  "link.layout.unreadable":
    "D'ainmnigh nasc leagan amach sábháilte nárbh fhéidir a léamh. Níor osclaíodh rud ar bith.",
  "link.busy": "Níor osclaíodh nasc, mar go raibh rud éigin eile oscailte. Dún é agus úsáid an nasc arís.",
  "settings.app.login": "Tosaigh ag logáil isteach",
  "settings.app.login.line":
    "Osclaíonn macOS Tervin nuair a logálann tú isteach. Múchta go dtí go gcuireann tú ar siúl é.",
  "settings.app.dock.stored": "Tá an folú stóráilte, agus baineann an chéad tosú eile triail as arís.",
  "settings.app.dock.keep": "Coinnigh an deilbhín",
  "settings.app.icon": "Deilbhín na haipe",
  "settings.app.icon.line":
    "Deilbhín an Dock fad atá Tervin ag rith. Coinníonn Finder, agus an Dock fad atá Tervin dúnta, an deilbhín caighdeánach, mar is cuid den aip shínithe é.",
  "settings.app.icon.standard": "Caighdeánach",
  "settings.app.icon.light": "Geal",
  "settings.app.icon.grey": "Liath",
  "settings.app.icon.mono": "Dubh agus bán",
  "settings.app.dock": "Folaigh deilbhín an Dock",
  "settings.app.dock.line":
    "Fágann Tervin an Dock agus malartóir na n-aipeanna, agus fágann a chuid roghchlár an barra roghchláir. Tugann a mhír sa bharra roghchláir an fhuinneog ar ais, agus déanann oscailt Tervin arís ó Finder nó Spotlight é sin freisin.",
  "pane.link.openInEditor": "Oscail i m'eagarthóir",
  "settings.search": "Cuardaigh socruithe",
  "settings.search.results": "Socruithe aimsithe",
  "settings.search.none":
    "Ní mheaitseálann aon socrú. Cuardaíodh na hainmneacha agus na mínithe ar an leathanach seo.",
  "settings.search.one": "1 socrú. Osclaíonn Return é.",
  "settings.search.count": "{count} socrú. Osclaíonn Return an chéad cheann.",
  "settings.field.terminalFont": "Cló an teirminéil",
  "settings.field.terminalFontSize": "Méid cló an teirminéil",
  "settings.field.terminalLineHeight": "Airde líne an teirminéil",
  "settings.label.accessibility": "Inrochtaineacht",
  "settings.label.adapters": "Oiriúnaitheoirí",
  "settings.label.addAModelEndpoint": "Cuir críochphointe samhla leis",
  "settings.label.addAnAcpAgent": "Cuir gníomhaire ACP leis",
  "settings.label.agentProfiles": "Próifílí gníomhaire",
  "settings.label.keepRunning": "Lean ag rith nuair a dhúnann Tervin",
  "settings.label.acpVersion": "Leagan ACP",
  "settings.label.secretAddress": "Rúin trí sheoladh logánta",
  "settings.label.mcpFile": "Freastalaithe MCP do ghníomhairí ACP",
  "settings.label.routingRules": "Do rialacha ródaithe",
  "settings.label.aliasesAndFunctions": "Ailiasanna agus feidhmeanna",
  "settings.label.allowExternalControl": "Ceadaigh rialú seachtrach",
  "settings.label.audibleBell": "Cloigín inchloiste",
  "settings.label.auditLog": "Loga iniúchta",
  "settings.label.blinkingCursor": "Cúrsóir caochta",
  "settings.label.bypasspermissions": "bypassPermissions",
  "settings.label.chrome": "Chrome",
  "settings.label.clipboardWritesFromPrograms": "Scríobh chuig an ngearrthaisce ó chláir",
  "settings.label.completion": "Comhlánú",
  "settings.label.copyOnSelect": "Cóipeáil ag roghnú",
  "settings.label.cursor": "Cúrsóir",
  "settings.label.discoveredRuntimes": "Runtime aimsithe",
  "settings.label.lookAgain": "Féach arís",
  "settings.lookAgain.why":
    "Rith an t-aimsiú nuair a osclaíodh an fhuinneog seo. Níl gníomhaire a tosaíodh ó shin ar an liosta seo fós.",
  "settings.lookAgain.busy": "Ag féachaint…",
  "settings.lookAgain.found":
    "Féachadh arís: {observed} aimsithe, {absent} gan aimsiú, {unproven} nárbh fhéidir a sheiceáil. {names}",
  "settings.label.externalControl": "Rialú seachtrach",
  "settings.label.agentTeams": "Oscail foirne gníomhaire Claude mar scoilteanna",
  "settings.label.ctlMode": "Cé a fhreagraíonn rialú seachtrach",
  "settings.ctlMode.spawned": "Cláir a tosaíodh i bpána Tervin",
  "settings.ctlMode.sameUser": "Aon chlár ag rith mar thusa",
  "settings.label.flagCompletionFromHelp": "Comhlánú bratach ó --help",
  "settings.label.followTheSystemLight": "Lean socrú geal/dorcha an chórais",
  "settings.label.foundOnThisMachine": "Aimsithe ar an meaisín seo",
  "settings.label.globalHotkey": "Eochair theo dhomhanda",
  "settings.label.quickTerminalHotkey": "Teirminéal tapa",
  "settings.label.howMuchTervinExplains": "Cé mhéad a mhíníonn Tervin",
  "settings.label.editorVim": "Eochracha Vim in eagarthóir na gcomhad",
  "settings.label.fileAutosave": "Sábháil comhaid leo féin",
  "settings.label.formatOnSave": "Formáidigh ag sábháil",
  "settings.label.jumpToTheBottom": "Léim go bun nuair a chlóscríobhann tú",
  "settings.label.keyboard": "Méarchlár",
  "settings.label.keyboardHintBar": "Barra leideanna méarchláir",
  "settings.label.layout": "Leagan amach",
  "settings.label.ligaturesInTheInterface": "Ligatúir sa chomhéadan",
  "settings.label.emojiWidths": "Leithid emoji",
  "settings.label.localFirst": "Logánta ar dtús",
  "settings.label.mcpServer": "Freastalaí MCP",
  "settings.label.knowledge": "Eolas an tionscadail thar MCP",
  "settings.label.serveKnowledge": "Lig do ghníomhairí nótaí tionscadail a mholadh agus a léamh",
  "settings.label.passages": "Comhaid an tionscadail thar MCP",
  "settings.label.servePassages":
    "Lig do ghníomhairí comhaid tionscadail a chuardach agus na línte a aimsítear a léamh",
  "settings.label.mcpServers": "Freastalaithe MCP",
  "settings.label.orphanBindings": "Athruithe ar ghníomhartha atá imithe",
  "settings.label.paneSupervisor": "Maoirseoir pánaí",
  "settings.label.pasteHistory": "Stair ghreamaithe",
  "settings.label.policyRules": "Rialacha polasaí",
  "settings.label.projectInstructions": "A insíonn an tionscadal seo do ghníomhairí cheana",
  "settings.label.promptEditing": "Eagarthóireacht leide",
  "settings.label.reopenLastSession": "Athoscail an seisiún deireanach",
  "settings.label.retentionWindow": "Tréimhse choinneála",
  "settings.label.runHelp": "Rith an t-ordú le --help nuair nach dtairgeann an bhlaosc rud ar bith",
  "settings.label.sealCheck": "Seiceáil an tséala",
  "settings.label.serveTheLedgerOver": "Freastail an Ledger thar MCP",
  "settings.label.shellIntegration": "Comhtháthú blaoisce",
  "settings.label.show": "Taispeáin",
  "settings.label.signature": "Síniú",
  "settings.label.terminalFont": "Cló an teirminéil",
  "settings.label.terminalPalette": "Pailéad teirminéil",
  "settings.label.terminalProfiles": "Próifílí teirminéil",
  "settings.label.terminalRenderer": "Rindreálaí teirminéil",
  "settings.label.translucency": "Teimhneacht fuinneoige agus doiléiriú cúlra · ní thairgtear",
  "settings.label.unclassified": "Teachtaireachtaí nárbh fhéidir le Tervin a rangú",
  "settings.label.visualBell": "Cloigín amhairc",
  "settings.label.whatThisTabReports": "A thuairiscíonn an cluaisín seo",
  "settings.label.yourBindings": "Do cheangail",
  "settings.placeholder.acpCommand": "gemini --acp",
  "settings.placeholder.endpointUrl": "http://127.0.0.1:1234",
  "settings.placeholder.keyVariable": "OPENAI_API_KEY",
  "settings.placeholder.name": "Ainm",
  "settings.placeholder.work": "~/work",
  "settings.placeholder.workspace": "spás oibre",
  "settings.placeholder.workspaceFont": "cló an spáis oibre",
  "settings.placeholder.yourLoginShell": "do bhlaosc logála isteach",
  "settings.title.tervinGates":
    "Fiafraíonn an runtime seo de Tervin sula ngníomhaíonn sé, mar sin is iad Tervin Rules a chinneann.",
  "triggers.field.commandToRun": "Ordú le rith",
  "triggers.field.pattern": "Patrún",
  "triggers.field.promptForTheThread": "Leid don Thread",
  "triggers.field.sampleOutput": "Aschur samplach",
  "triggers.field.triggerName": "Ainm an truiceir",
  "triggers.label.thisProjectSOwn": "Truicir an tionscadail seo féin",
  "triggers.label.yourTriggers": "Do thruicir",
  "triggers.placeholder.command": "cargo check --message-format short",
  "triggers.placeholder.prompt": "Theip ar an tógáil seo. Faigh amach cén fáth.",
  "triggers.placeholder.sample": "error[E0308]: mismatched types",
  "triggers.title.offInFile": "Mhúch an comhad tiomnaithe an truicear seo.",
  "settings.section.appearance": "Cé mhéad a mhíníonn Tervin é féin, agus an chuma atá air á dhéanamh.",
  "settings.section.keys":
    "An teaglaim atá i bhfeidhm do gach gníomh, agus na cinn a choinníonn an teirminéal dó féin.",
  "settings.section.shell":
    "An crúca a dhéanann Block de a gclóscríobhann tú, agus cé na blaoscanna anseo a iompraíonn é.",
  "settings.label.variables": "Tacair athróg",
  "settings.section.variables":
    "Tacair ainmnithe athróg le cluaisín teirminéil a oscailt leo, le rúin i do Keychain.",
  "settings.variables.hint":
    "Oscail ceann ón áit seo nó ó phailéad na n-orduithe. Tosaíonn sé a dtosaíonn Teirminéal nua, do phróifíl réamhshocraithe teirminéil, leis an tacar. Ní fhaigheann pána a scoilteann tú uaidh an tacar.",
  "settings.variables.whoReads":
    "Is féidir le gach clár a ritheann tú sa chluaisín sin iad seo ar fad a léamh, na rúin freisin, agus is féidir le cláir eile de do chuid iad a chuardach fad atá sé ag rith. Cuireann ordú a chlóbhuaileann ceann é in aschur an phána, a thaifeadann Tervin. Coinnítear na hathróga i variables.toml mar a chlóscríobhann tú iad. Coinnítear rún i do Keychain agus ní thaispeántar arís é.",
  "settings.variables.new": "Tacar nua",
  "settings.variables.name": "Ainm",
  "settings.variables.plain": "Athróga, NAME=value ar gach líne. Ní d'fhocail faire: tá siad seo i gcomhad",
  "settings.variables.line": "Níl líne {n} mar NAME=value.",
  "settings.variables.twice": "Ainmníonn líne {n} athróg atá ann cheana.",
  "settings.variables.secret": "Ainm athróg an rúin",
  "settings.variables.secretName": "{name} (rún)",
  "settings.variables.value": "Luach",
  "settings.variables.replace": "Luach nua, nó folamh chun an ceann atá aige a choinneáil",
  "settings.variables.addSecret": "Cuir rún leis",
  "settings.variables.takeOut": "Tóg amach",
  "settings.variables.save": "Sábháil",
  "settings.variables.cancel": "Cealaigh",
  "settings.variables.open": "Oscail cluaisín",
  "settings.variables.open.named": "Oscail cluaisín le {name}",
  "settings.variables.edit": "Cuir in eagar",
  "settings.variables.edit.named": "Cuir {name} in eagar",
  "settings.variables.delete": "Scrios",
  "settings.variables.delete.named": "Scrios {name} agus a rúin",
  "settings.section.terminals": "Bealach sábháilte chun teirminéal a oscailt: blaosc, óstach SSH, nó tmux.",
  "settings.section.ledger":
    "A sroicheann an glanadh ag tosú, a bhféadfaidh seiceáil séala a insint duit, agus cá háit ar féidir rian amháin a chóipeáil.",
  "settings.section.agents":
    "Aimsithe ar an meaisín seo ag lainseáil seachas cumraithe de láimh, agus is féidir aon rud a labhraíonn ACP a chur leis gan eisiúint.",
  "launch.skills.named": "ainmnithe sa leid; lódálann an t-óstach é, ní sheolann Tervin aon chomhad dá chuid",
  "thread.skills.toggle": "Scileanna",
  "thread.skills.reading": "Ag léamh na gcomhadlann scileanna…",
  "thread.skills.unread": "Níorbh fhéidir na comhadlanna scileanna a léamh: {reason}",
  "thread.skills.unconfirmed":
    "Níor dheimhnigh Tervin cá has a lódálann an t-óstach seo scileanna, mar sin ní mhaíonn sé ceann ar bith.",
  "thread.skills.outside":
    "Léadh fillteáin scileanna an tionscadail i {project}, ní i bhfillteán an Thread seo, mar sin ní mheaitseáiltear anseo ach do chuid féin.",
  "thread.skills.none":
    "Ní bhfuarthas scil ar bith san áit a bhfuil sé doiciméadaithe go lorgaíonn an t-óstach seo.",
  "thread.skills.found": "aimsithe ar an diosca i {dirs}",
  "thread.skills.reported": "tuairiscithe ag an óstach, agus aimsithe ar an diosca i {dirs}",
  "thread.skills.reportedMany":
    "tuairiscithe ag an óstach de réir ainm; tá an t-ainm sin ag {n} fillteán, agus ní dúirt sé cé acu",
  "thread.skills.reportedOnly": "tuairiscithe ag an óstach, gan aimsiú ar an diosca",
  "thread.skills.elsewhere": "ní i gcomhadlann a léann an t-óstach seo",
  "settings.nav.agentSkills": "Scileanna",
  "settings.section.agentSkills":
    "Fillteáin scileanna a aimsíodh san áit a bhfuil sé doiciméadaithe go lorgaíonn gach óstach, léite agus gan rith riamh.",
  "settings.agentSkills.hint":
    "Ainmníonn gach ró an chomhadlann inar aimsíodh é agus na hóstaigh atá doiciméadaithe leis an gcomhadlann sin a léamh. Ní hionann aimsithe ansin agus lódáilte: fiafraigh den óstach cé acu a d'úsáid sé.",
  "settings.agentSkills.reading": "Ag léamh na gcomhadlann scileanna…",
  "settings.agentSkills.asWritten": "A fhillteán agus a frontmatter, mar atá scríofa",
  "settings.agentSkills.unread": "Níorbh fhéidir na comhadlanna scileanna a léamh: {reason}",
  "settings.agentSkills.user": "Do chuidse, i ~/{dir}",
  "settings.agentSkills.project": "Cuid an tionscadail seo, i {dir}",
  "settings.agentSkills.readBy": "doiciméadaithe go léann {hosts} é",
  "settings.agentSkills.readByNone": "ní léann aon óstach a dheimhnigh Tervin an chomhadlann seo",
  "settings.agentSkills.projectNotOffered":
    "Ní thairgtear ar Role é: níl toiliú do scileanna tionscadail tógtha. D'fhéadfadh óstach é a lódáil ón tionscadal is cuma cad a shocraítear anseo.",
  "settings.agentSkills.scripts":
    "{n, plural, one {# script. Ní ritheann Tervin é.} two {# script. Ní ritheann Tervin ceann ar bith acu.} few {# script. Ní ritheann Tervin ceann ar bith acu.} many {# script. Ní ritheann Tervin ceann ar bith acu.} other {# script. Ní ritheann Tervin ceann ar bith acu.}}",
  "settings.agentSkills.other": "Tá scil eile darb ainm {name} i {folder}.",
  "settings.agentSkills.problems": "Gan liostú mar scileanna",
  "settings.agentSkills.partial":
    "Is liosta páirteach é seo: tá níos mó i gcomhadlann thíos ná mar a léann Tervin, nó níorbh fhéidir í a léamh.",
  "settings.agentSkills.searched": "Lorgaíodh in",
  "settings.agentSkills.state.absent": "níl sé ann",
  "settings.agentSkills.state.read": "léite",
  "settings.agentSkills.state.partial": "léite go páirteach, thar theorainn Tervin",
  "settings.agentSkills.state.unreadable": "níorbh fhéidir a léamh: {detail}",
  "settings.agentSkills.state.inside_project":
    "laistigh den tionscadal seo, mar sin léite uair amháin, mar chuid an tionscadail",
  "settings.section.bridge":
    "A dtrasnaíonn idir Tervin agus runtime, agus a ndeir gach oiriúnaitheoir nach féidir leis a iompar.",
  "settings.section.hosts": "Na naisc SSH a insíodh do Tervin, curtha in eagar anseo agus athraithe ó ⌘K.",
  "settings.section.triggers": "A thosaíonn gan chlóscríobh; téann gach ceann trí Tervin Rules fós.",
  "settings.section.rules":
    "Conas a rangaítear riosca, a bhfreagraíonn an polasaí, agus an taifead ar an dá rud.",
  "settings.section.macos":
    "An méid a dhéanann Tervin go dúchasach ar an meaisín seo, agus an méid nach ndéanann sé.",
  "settings.section.roles":
    "Na rudaí ar féidir Task a lainseáil mar iad, sainithe in aghaidh an tionscadail, agus cad a chosnódh scriosadh ceann acu.",
  "settings.section.boardRules":
    "Nuair a bhogann Task go stádas amháin, bog go ceann eile é; ní lainseálann ná ní chríochnaíonn riail Task riamh.",
  "settings.section.routines":
    "Ag am ar na laethanta a roghnaíonn tú, lainseáil na Task atá réidh do ghníomhaire.",
  "settings.section.checks":
    "Na horduithe a ritheann an tionscadal seo ar bhrainse Task nuair a chríochnaíonn a ghníomhaire.",
  "settings.section.reviewers":
    "Cláir ar féidir le Review tacar athruithe a thabhairt dóibh, mar a ainmníonn do chomhad athbhreithneoirí iad, nach ndéanann Tervin ach a léamh.",
  "settings.section.reviewVoice":
    "Stór d'athbhreithneora cóid féin: a bhfuil taifeadta aige, agus na rialacha a mholann sé ó d'aiseolas.",
  "settings.changes": "Stair na n-athruithe",
  "settings.changes.line":
    "Na hathruithe deireanacha ar do ghnáthshocruithe, agus bealach chun ceann a chur ar ais.",
  "settings.changes.covers":
    "Na {n} athrú deireanach ar chuma, leagan amach, léamha amach, cé mhéad a mhíníonn Tervin agus aicearraí méarchláir, coinnithe ar an meaisín seo.",
  "settings.changes.leftOut":
    "Ní thaifeadtar, agus ní chuirtear ar ais ón áit seo: rialacha agus faomhadh, scríobh chuig an ngearrthaisce, stair greamaithe, athoscailt an tseisiúin dheireanaigh, truicir, fógraí, gníomhairí agus a gceadanna, rialú seachtrach, nascóirí, comharthaí, próifílí teirminéil, do cheangail agus do phailéid féin, an dá aicearra a fhaomhann iarratas nó a athraíonn mód gníomhaire, agus an bhfuil an taiscéalaí comhad oscailte. Athraigh iad sin san áit a socraítear iad.",
  "settings.changes.none": "Níl aon athruithe taifeadta fós.",
  "settings.changes.unread":
    "Níorbh fhéidir stair na n-athruithe a léamh, mar sin níl athruithe á dtaifeadadh san fhuinneog seo.",
  "settings.changes.list": "Athruithe le déanaí",
  "settings.changes.fromTo": "{before} go {after}",
  "settings.changes.putBack": "Cuir ar ais",
  "settings.changes.putBackNamed": "Cuir {name} ar ais, go {value}",
  "settings.changes.movedOn": "Athraíodh arís ó shin. Is é {value} anois é.",
  "settings.changes.done": "Tá {name} ar ais ag {value}.",
  "settings.changes.refused.movedOn":
    "Tá {name} athraithe arís ó shin, go {value}. Níor athraíodh rud ar bith.",
  "settings.changes.refused.palette":
    "Níl an pailéad {value} suiteáilte a thuilleadh. Níor athraíodh rud ar bith.",
  "settings.changes.refused.chord":
    "Ritheann {value} {rivals} anois. Athraigh an t-aicearra sin ar dtús, faoi Méarchlár. Níor athraíodh rud ar bith.",
  "settings.changes.chord": "Aicearra: {name}",
  "settings.changes.chord.none": "gan aicearra",
  "settings.changes.chord.default": "an réamhshocrú ({value})",
  "settings.changes.empty": "folamh",
  "settings.changes.unset": "gan socrú i Tervin",
  "settings.changes.name.gridLigatures": "Ligatúir i ngreille an teirminéil",
  "settings.changes.name.inlineSuggestions": "Moltaí inlíne",
  "settings.changes.name.commandColours": "Dathanna orduithe",
  "settings.changes.name.hideSecrets": "Eochracha agus focail faire ar an scáileán",
  "settings.changes.name.shellSuggestions": "Moltaí ó chomhlánuithe na blaoisce",
  "settings.changes.name.completions": "Cathain a thaispeántar comhlánuithe",
  "settings.changes.name.suggestionAcceptKey": "Eochair a ghlacann le moladh",
  "settings.changes.name.graphemes": "Emoji tomhaiste de réir braisle graiféime",
  "settings.changes.name.blocksEnabled": "Block",
  "settings.changes.name.wordSeparators": "Carachtair a chuireann deireadh le focal",
  "settings.changes.name.optionAsMeta": "Option mar Meta",
  "settings.changes.name.tabBarPosition": "Suíomh na gcluaisíní",
  "settings.changes.name.explorerSide": "Taobh an taiscéalaí comhad",
  "settings.changes.name.explorerShowHidden": "Comhaid fholaithe sa taiscéalaí",
  "settings.changes.name.explorerShowIgnored": "Comhaid neamhairdithe sa taiscéalaí",
  "settings.changes.name.newButtonAction": "A osclaíonn Teirminéal nua agus an cnaipe +",
  "settings.section.about":
    "Cad é an leagan seo, cá gcoinníonn sé do shonraí, agus cá sroicheann sé an líonra.",
  "settings.group.show": "Taispeáin {name}",
  "settings.group.hide": "Folaigh {name}",
  "settings.group.showLabel": "Taispeáin",
  "settings.advanced.more": "Tuilleadh socruithe casta",
  "settings.fold.terminal": "Cló an teirminéil agus tuilleadh",
  "settings.fold.terminal.line":
    "Pailéad, cló agus méid, cúrsóir, scrollback, ligatúir, rindreálaí, seisiún, stair greamaithe, inrochtaineacht, leagan amach agus eagarthóireacht leide.",
  "settings.fold.approvals": "Tuilleadh socruithe faofa",
  "settings.fold.approvals.line":
    "Cé mhéad a mhíníonn Tervin, scríobh chuig an ngearrthaisce ó chláir, rialacha polasaí agus an loga iniúchta.",
  "settings.group.hideLabel": "Folaigh",
  "settings.retention.hint":
    "Gearrann sé siar trascríbhinní gníomhaire, aschur sábháilte agus an loga iniúchta ag lainseáil; múchann náid é. Tá an ledger díolmhaithe: diúltaíonn an bunachar sonraí run séalaithe a scriosadh.",
  "settings.retention.never": "Ní ghearrann sé siar choíche",
  "settings.retention.days": "{n, plural, one {# lá} two {# lá} few {# lá} many {# lá} other {# lá}}",
  "settings.retention.unread":
    "Níorbh fhéidir le Tervin é a léamh. Ní scriosann fuinneog nach féidir leis í a léamh rud ar bith.",
  "settings.retention.open": "Oscail Stair",
  "settings.retention.route":
    "Dúnann sé Socruithe agus osclaíonn sé Stair, áit a socraítear an tréimhse in aice leis na trascríbhinní a ghearrann sí siar.",
  "settings.seal.hint":
    "Ainmníonn sé an chéad ró nach n-aontaíonn leis an gceann roimhe, nó ró deireanach nach é an deireadh taifeadta é. Feictear má bhaintear dó, ach níl sé sínithe: an rud ar féidir leis scríobh chuig an mbunachar sonraí seo is féidir leis gach ró ann a athshéalú freisin.",
  "settings.seal.unread": "Níor chríochnaigh an siúl: {reason}. Níor athraigh rud ar bith faoin séala.",
  "settings.export.hint":
    "Ní easpórtálann aon bhealach an ledger mar aonad; is féidir rian amháin a chóipeáil i Runs, mar Markdown nó mar ráiteas in-toto gan síniú. Léiríonn an séala má bhaintear dó, agus is é cruthúnas an t-aon fhocal nach ceadmhach cur síos a dhéanamh air leis.",
  "settings.export.control": "Easpórtáil",
  "settings.aboutKeyboard.hint":
    "Na teaglamaí atá i bhfeidhm; tá gach gníomh sa rannán Méarchlár agus is ansin a athraítear iad.",
  "settings.signature.refused":
    "Gan síniú de réir cinnidh. Tá an checksum ag déanamh na hoibre a dhéanfadh síniú.",
  "settings.signature.why":
    "Cosnaíonn Developer ID $99 in aghaidh na bliana, mar sin foilsíonn gach eisiúint checksum agus diúltaíonn na bealaí suiteála d'íoslódáil nach meaitseálann. Deir SECURITY.md cad a chosnaíonn sé sin agus cad nach gcosnaíonn.",
  "settings.phone": "Fón",
  "settings.phone.line":
    "Diúltaigh do ghníomhaire atá ag feitheamh ó d'fhón féin, nach féidir leis ceann a cheadú riamh.",
  "settings.phone.switch": "Lig do m'fhón iarratais a dhiúltú",
  "settings.phone.hint":
    "Liostaíonn leathanach ar d'fhón na gníomhairí atá ag feitheamh agus is féidir leis iad a dhiúltú. Deir sé cén cineál gnímh é agus cé chomh rioscúil, agus ní deir sé an t-ordú, an teideal ná an tionscadal riamh. Fanann ceadú ar an Mac seo.",
  "settings.phone.needs":
    "Oibríonn sé fad atá Tervin oscailte agus an Mac seo ina dhúiseacht, thar do Tailscale féin. Agus https Tailscale ar siúl, tá ainm an Mhac seo poiblí i logaí na dteastas.",
  "settings.phone.open": "Oscailte ar an Mac seo amháin, ag port {port}.",
  "settings.phone.run":
    "Rith é seo tú féin, uair amháin. Ní ritheann Tervin é. Glacann sé áit aon rud a fhreastalaíonn Tailscale ag an seoladh sin anois:",
  "settings.phone.end":
    "Chun deireadh a chur leis, rith {line}. Ní chuireann múchadh na lasca seo deireadh leis.",
  "settings.phone.address": "Ansin oscail é seo ar d'fhón:",
  "settings.phone.never":
    "Níor shínigh aon fhón isteach fós, mar sin ní féidir le Tervin a rá an féidir le do cheannsa an Mac seo a shroichint.",
  "settings.phone.seen":
    "Shínigh sé isteach go deireanach {time}, mar sin d'fhéadfadh sé an Mac seo a shroichint an uair sin.",
  "settings.phone.pair": "Péireáil fón",
  "settings.phone.code": "Clóscríobh an cód seo ar d'fhón laistigh de dhá nóiméad. Oibríonn sé uair amháin.",
  "settings.phone.yours": "An leatsa é seo?",
  "settings.phone.asking": "Bhí an cód ar eolas ag fón a thugann {name} air féin agus rinne sé passkey.",
  "settings.phone.login":
    "Deir ceanntásc Tailscale {login}. Is féidir le clár eile ar an Mac seo é sin a scríobh freisin, mar sin ní cruthúnas é.",
  "settings.phone.yes": "Is liom, péireáil é",
  "settings.phone.no": "Ní liom",
  "settings.phone.paired": "{name}, péireáilte {time}. Ní mór é a phéireáil arís tar éis 30 lá.",
  "settings.phone.forget": "Déan dearmad ar an bhfón seo",
  "settings.phone.lost":
    "Má chaill tú é, bain de do chuntas Tailscale é freisin. Ní féidir le Tervin é sin a dhéanamh. Go dtí go mbrúnn tú Déan dearmad, oibríonn a passkey freisin ar do ghléasanna eile a roinneann é.",
  "settings.newer": "Seiceáil le haghaidh leagan níos nuaí",
  "settings.newer.hint":
    "Iarrann sé ar api.github.com an eisiúint is déanaí de Tervin, uair sa lá fad atá Tervin oscailte agus ar Seiceáil anois. Ní sheoltar rud ar bith fút, faoin Mac seo ná faoin leagan seo; feiceann GitHub do sheoladh líonra.",
  "settings.newer.check": "Seiceáil anois",
  "settings.newer.checking": "Ag seiceáil…",
  "settings.newer.notChecked": "Gan seiceáil fós.",
  "settings.newer.newer": "Tá Tervin {latest} foilsithe. Deir an leagan seo {build}.",
  "settings.newer.same":
    "Níl eisiúint níos nuaí ann. Is é {latest} an ceann is déanaí, agus sin a deir an leagan seo faoi féin.",
  "settings.newer.ahead":
    "Níl eisiúint níos nuaí ann. Deir an leagan seo {build}, atá chun tosaigh ar an eisiúint is déanaí, {latest}.",
  "settings.newer.failed": "Níorbh fhéidir seiceáil. {reason}",
  "settings.newer.asked": "Fiafraíodh {time}.",
  "settings.newer.numbers":
    "Ní chuirtear i gcomparáid ach uimhreacha na leaganacha. Is féidir le leagan tógtha ón bhfoinse cód eile a bheith ann seachas an cód a deir a uimhir.",
  "settings.newer.steps": "Ní shuiteálann Tervin é. Chun é a thógáil, i do chóip oibre de Tervin:",
  "settings.newer.releases":
    "Ansin scoir Tervin agus oscail an leagan nua. Tá na heisiúintí ag https://github.com/QuintinBotes/tervin/releases.",
  "settings.newer.stops":
    "Ní leanann Thread ar aghaidh nuair a scoireann Tervin: cailleann na gníomhairí a thosaigh sé ar an Mac seo a nasc leis, agus d'fhéadfadh ceann a dhéanann neamhaird de sin leanúint ag rith. Stoptar na cur ar aghaidh port, na geataí, na sidecars, na hathbhreithnithe agus na runanna comhpháirtí a thosaigh sé, agus leanann na blaoscanna ina phánaí orthu, mura bhfuil coinneáil teirminéal ag rith múchta. B'fhéidir nach mbeadh leagan nua in ann an próiseas a choinníonn iad a úsáid. Ainmníonn sé ansin iad agus fiafraíonn sé sula gcuireann sé deireadh le ceann ar bith.",
  "settings.localFirst.hint":
    "Ní sheolann Tervin mar ábhar babhta ach do leid agus na ceangaltáin a roghnaíonn tú.",
  "settings.auditLog.hint":
    "Taifeadann sé cad a iarradh, cad a cinneadh, cé a chinn, agus cad a rith. Scriostar iontrálacha atá níos sine ná socrú na staire.",
  "settings.policyRules.hint":
    "Is le Tervin an faomhadh, is cuma cén gníomhaire atá ag gníomhú. Tá faomhadh ceangailte leis an ngníomh beacht: ní fhaomhann faomhadh ar `rm -rf build` an t-ordú `rm -rf /` choíche.",
  "settings.label.boardRules": "Rialacha Board",
  "settings.boardRules.hint":
    "10 mbogadh ar a mhéad in aghaidh na rialach tar éis athraithe amháin. Múchann riail a sháraíonn é í féin agus deir sí é sin anseo.",
  "settings.label.routines": "Gnáthaimh",
  "settings.routines.hint":
    "Fad atá Tervin oscailte, lainseálann gnáthamh atá ar siúl Task an tionscadail seo atá réidh do ghníomhaire, 10 gcinn ar a mhéad in aghaidh an scaoilte, gan aon duine ag brú. Is féidir le gach ceann token íoctha a úsáid. Fanann a dteastaíonn d'fhaomhadh leat.",
  "routines.unread":
    "Níorbh fhéidir le Tervin gnáthaimh an tionscadail seo a léamh, mar sin níl aon cheann liostaithe. {problem}",
  "routines.unreadable": "Ní scaoileann {name} riamh: níorbh fhéidir a sceideal a léamh. {why}",
  "routines.line": "{name}: ag {at} ar {days}, lainseáil Task atá réidh do ghníomhaire le {agent}.",
  "routines.name": "Ainm",
  "routines.at": "Am, 24 uair an chloig",
  "routines.days": "Laethanta",
  "routines.agent": "Gníomhaire",
  "routines.unmet": "{agent}: {why}",
  "routines.change": "Athraigh",
  "routines.change.off": "Sábháiltear athrú agus é múchta. Cuir ar siúl arís é óna ró.",
  "routines.change.named": "Athraigh {name}",
  "roles.level.ask": "fiafraíonn sé roimh athruithe",
  "roles.level.plan": "plean amháin",
  "settings.label.checks": "Seiceálacha",
  "settings.checks.hint":
    "Ritear san ord seo iad i worktree Task gach uair a chríochnaíonn a ghníomhaire, go dtí an chéad cheann nach n-éiríonn leis. Léann Rules gach ordú ar dtús, agus fanann ceann a dteastaíonn faomhadh uaidh leat.",
  "settings.checks.noproject":
    "Níor léadh an tionscadal oscailte fós, mar sin ní féidir a chuid seiceálacha a léamh.",
  "settings.roleForm.instructions":
    "Cumtha isteach sa leid lainseála a dtoilíonn tú léi; is é leid séalaithe an Ledger an taifead ar a rith.",
  "settings.roleForm.skillsNoneLeft": "Ní bhfuarthas scil eile de do chuid le cur leis.",
  "settings.roleForm.skillsProject": "Ní thairgtear scileanna tionscadail: níl toiliú dá mbearta tógtha.",
  "settings.roleForm.skillsLaunch":
    "Ainmníonn lainseáil gach ceann ina leid san áit a bhfuil sé doiciméadaithe go léann an t-óstach é, agus deir sí cén fáth nach ndéanann san áit nach bhfuil.",
  "settings.roles.hint":
    "Na rudaí a lainseáiltear Task mar iad: ainm, tíl, dath béime, agus an téacs dó. Sainithe in aghaidh an tionscadail, agus taifeadann lainseáil an ceann a roghnaíonn tú.",
  "settings.roleForm.hint":
    "Tá cruth na tíle ar cheann de chúig chruth an dearaidh agus is é a dhath dath béime an Role. Tarraingítear in aice leis an ainm é, mar sin ní hé an t-aon rud riamh a deir cén Role é seo.",
  "settings.roles.held":
    "Á choinneáil ag {live, plural, one {# Task ar an mbord} two {# Task ar an mbord} few {# Task ar an mbord} many {# Task ar an mbord} other {# Task ar an mbord}} agus {archived, plural, one {# Task cartlannaithe} two {# Task cartlannaithe} few {# Task cartlannaithe} many {# Task cartlannaithe} other {# Task cartlannaithe}}, comhairthe nuair a léadh an liosta seo.",
  "settings.roles.unassign":
    "Má scriostar é díshanntar é ó {live, plural, one {# Task ar an mbord} two {# Task ar an mbord} few {# Task ar an mbord} many {# Task ar an mbord} other {# Task ar an mbord}} agus {archived, plural, one {# Task cartlannaithe} two {# Task cartlannaithe} few {# Task cartlannaithe} many {# Task cartlannaithe} other {# Task cartlannaithe}}. Coinníonn gach ceann a bhrainse, a stádas agus a stair.",
  "settings.roles.unassigned":
    "Tá {name} imithe. Díshannadh é ó {live, plural, one {# Task ar an mbord} two {# Task ar an mbord} few {# Task ar an mbord} many {# Task ar an mbord} other {# Task ar an mbord}} agus {archived, plural, one {# Task cartlannaithe} two {# Task cartlannaithe} few {# Task cartlannaithe} many {# Task cartlannaithe} other {# Task cartlannaithe}}.",
  "settings.roles.recount":
    "Dúirt an liosta {live} ar an mbord agus {archived} cartlannaithe; is iad seo a chomhair an scriosadh.",
  "settings.roles.unbound":
    "Sainithe sular bhain Role le tionscadail ar leith, mar sin tairgtear é i ngach tionscadal agus is féidir le Task in aon cheann acu é a choinneáil. Má shábhálann tú anseo é ceanglaítear leis an gceann seo é.",
  "settings.clipboard.hint":
    "Is féidir le clár i bpána an ghearrthaisce a iarraidh le OSC 52, agus thar SSH is ar mheaisín eile atá an clár sin. Ainmníonn Fiafraigh an t-óstach agus an chéad líne sa ráille fógraí. Níl Ceadaigh anseo d'aon ghnó: chlúdódh sé gach pána agus óstach ag an am céanna. Freagraítear ceadú i gcónaí faoi mheaisín ainmnithe amháin, thíos. Is é an t-óstach cibé rud a thuairiscigh an bhlaosc trí OSC 7, mar sin cuimhnítear ar sheisiún ssh gan chomhtháthú blaoisce mar an meaisín seo seachas é féin.",
  "settings.label.clipboardReadsFromPrograms": "Léamh na gearrthaisce ó chláir",
  "settings.clipboardReads.hint":
    "Fiafraíonn Tervin gach uair, leis an méid agus ní an téacs. Tar éis diúltaithe, ní féidir le pána fiafraí ar feadh nóiméid. Is féidir le hóstach fiafraí a luaithe a ligeann tú dó; is é ainm na blaoisce cianda féin a ainm, agus cailltear ssh a thosaigh script.",
  "settings.clipboardReads.asks": "is féidir fiafraí",
  "settings.acpAgent.hint":
    "Faigheann aon ghníomhaire a labhraíonn an Agent Client Protocol geata ceada fíor anseo, mar go bhfiafraíonn sé de Tervin sula ngníomhaíonn sé. Tabhair an t-ordú a thosaíonn é sa mhód ACP.",
  "settings.registry.read": "Léigh clárlann ACP ó cdn.agentclientprotocol.com",
  "settings.registry.reading": "Ag léamh chlárlann ACP…",
  "settings.registry.head":
    "Léite {time} ó {url}. Foilsithe ag an tionscadal ACP. Ní ritheann ná ní fhíoraíonn léamh an liosta seo a chuid iontrálacha.",
  "settings.registry.empty": "Ní liostaíonn an chlárlann aon ghníomhaire.",
  "settings.registry.unreadable":
    "{n, plural, one {Níorbh fhéidir iontráil amháin a léamh, nó bhí sí rómhór, agus níl sí liostaithe.} two {Níorbh fhéidir # iontráil a léamh, nó bhí siad rómhór, agus níl siad liostaithe.} few {Níorbh fhéidir # iontráil a léamh, nó bhí siad rómhór, agus níl siad liostaithe.} many {Níorbh fhéidir # n-iontráil a léamh, nó bhí siad rómhór, agus níl siad liostaithe.} other {Níorbh fhéidir # iontráil a léamh, nó bhí siad rómhór, agus níl siad liostaithe.}}",
  "settings.registry.version": "Leagan foilsithe",
  "settings.registry.choose": "Roghnaigh {kind}",
  "settings.registry.chooseFor": "Roghnaigh {kind} do {name}",
  "settings.registry.noDistribution": "Ní ainmníonn an chlárlann aon bhealach chun é a thosú.",
  "settings.registry.unknownKind": "Ní féidir le Tervin an dáileadh seo a léamh:",
  "settings.registry.command": "Ordú foilsithe:",
  "settings.registry.npx":
    "Nuair a lainseáiltear é, cuireann an t-ordú seo ar npm {package} a fháil agus a rith le do phribhléidí. Scipeálann `-y` deimhniú npm féin, mar is é an prótacal ionchur an ghníomhaire. D'fhéadfadh npm cóip atá ar an meaisín seo cheana a rith seachas ceann a fháil.",
  "settings.registry.uvx":
    "Nuair a lainseáiltear é, cuireann an t-ordú seo ar uv {package} a fháil agus a rith le do phribhléidí. D'fhéadfadh uv cóip atá ar an meaisín seo cheana a rith seachas ceann a fháil.",
  "settings.registry.needsEnv":
    "Teastaíonn ón iontráil seo athróga timpeallachta nach féidir leis an bhfoirm Cuir leis a iompar; socraigh in agents.toml í.",
  "settings.registry.notTypable":
    "Ní féidir ordú na hiontrála seo a chlóscríobh sa réimse líne ordaithe gan é a athrú; socraigh in agents.toml é.",
  "settings.registry.notPinned":
    "Ní ainmníonn an iontráil seo leagan amháin de phacáiste amháin, mar sin ní féidir le Tervin a rá cad a rithfeadh a hordú; socraigh in agents.toml í.",
  "settings.registry.archive": "Cartlann fhoilsithe:",
  "settings.registry.noArchive": "Ní fhoilsíonn an chlárlann cartlann don ardán seo, {platform}.",
  "settings.registry.digest": "SHA-256 foilsithe na clárlainne:",
  "settings.registry.noDigest": "Níor fhoilsigh an chlárlann SHA-256 dó.",
  "settings.registry.install":
    "Suiteáil é, ansin clóscríobh a chonair anseo. Ní íoslódálann Tervin rud ar bith.",
  "settings.modelEndpoint.hint":
    "Aon rud a labhraíonn canúint OpenAI ag seoladh nach ndéanann Tervin tóireadóireacht air cheana. Freagraíonn samhail ceisteanna agus iompraíonn sí comhthéacs idir gníomhairí; ní féidir léi orduithe a rith ná comhaid a chur in eagar.",
  "settings.unclassified.hint":
    "Aon rud a sheol runtime nárbh fhéidir le haon oiriúnaitheoir a shamhaltú, coinnítear agus comhairtear anseo é, ní chaitear amach é. Is é an teachtaireacht stóráilte a chonaic Tervin, ní an rud a rinne sé de.",
  "settings.externalControl.hint":
    "Múchta de réir réamhshocraithe. Ar siúl, freastalaíonn Tervin soicéad logánta do tervin ctl (pánaí a liostú, Block a léamh, téacs a chur ag leid, cluaisín a iarraidh, iarratais cheada choinnithe a liostú agus ceann a dhiúltú) agus freagraíonn sé dhá bhriathar AppleScript, cluaisín nua agus rith sreabhadh oibre; múchta, níl soicéad ann agus diúltaíonn an dá bhriathar i bhfocail a ainmníonn an lasc seo. Clóscríobhtar téacs a chuirtear ag leid gan Return agus gan charachtar rialaithe. Téann ordú a sheoltar le --submit trí Tervin Rules mar ghníomhaí seachtrach, cuirtear chugat anseo é má theastaíonn faomhadh uaidh, agus téann sé sa loga iniúchta ar aon chaoi. Freagraíonn trí airí inléite amháin an fhoclóra (líon pánaí, fréamh an tionscadail, leagan) ar aon chaoi agus ní féidir leo gníomhú. Is féidir le haon rud atá ag rith mar d'úsáideoir an soicéad a shroichint fad atá sé ar siúl; cinneann an rogha thíos cé na cláir sin a fhreagraíonn sé.",
  "settings.ctlMode.spawned.why":
    "Clár a tosaíodh i bpána Tervin amháin, seiceáilte ar gach iarratas, cluaisín nua agus rith sreabhadh oibre san áireamh. Is cúngú é seo, ní teorainn: is féidir le clár atá ag rith mar thusa clóscríobh isteach i bpána fós.",
  "settings.ctlMode.sameUser.why":
    "Freagraíonn Tervin gach clár a ritheann tú, áit ar bith ar an Mac seo, mar a rinne sé sula raibh an rogha seo ann, cluaisín nua agus rith sreabhadh oibre san áireamh. Ní féidir ach le sidecar agus na cláir a thosaíonn sé gníomhú faoina ainm.",
  "settings.agentTeams.why":
    "Múchta de réir réamhshocraithe. Ar siúl, deirtear le claude a thosaítear ag leid i bpána nua go bhfuil sé ag rith laistigh de tmux agus tugtar dó ionadaí Tervin dó, mar sin osclaíonn gach ball d'fhoireann gníomhaire mar scoilt, ceithre cinn ar a mhéad. Faomhann tú gach ball sula dtosaíonn sé, uair amháin an ceann, is cuma cad a cheadaíonn do rialacha. Ritheann aon ghlao tmux eile do tmux féin. Ní osclaíonn Claude Code pánaí ach nuair atá foirne gníomhaire ar siúl agus teammateMode socraithe mar auto ina shocruithe. Fad atá sé seo ar siúl, fillte do tmux atá a íomhánna, a fhógraí agus a chóipeanna agus b'fhéidir nach sroichfidís Tervin. Ní thugtar aon chuid de do bhlaosc ar mheaisín eile nó i gcoimeádán.",
  "settings.agentTeams.needs":
    "Tá rialú seachtrach múchta, mar sin coinníonn claude a fhoireann ina fhuinneog féin go dtí go gcuireann tú ar siúl é.",
  "settings.mcpServer.hint":
    "Múchta de réir réamhshocraithe. Ar siúl, is féidir le gníomhaire a ritheann `tervin mcp` a bhfuil rite ar an meaisín seo a léamh, cad a bhí gach Thread gníomhaire a dhéanamh go deireanach, agus a sheiceáil go n-aontaíonn séalaí an ledger fós. Ní dhéanann sé rud ar bith ar do mheaisín, agus níl aon bhealach ó chliant go blaosc. Ní sheolann sé aschur orduithe, ábhar comhad ná timpeallacht, agus taifeadtar gach freagra sa Ledger mar uirlis sheachtrach, ní mar thusa riamh.",
  "settings.knowledge.hint":
    "Múchta de réir réamhshocraithe, agus ní ach fad atá an freastalaí thuas ar siúl. Ar siúl, is féidir le gníomhaire a ritheann `tervin mcp` nóta faoina thionscadal a mholadh agus na nótaí a d'fhaomh tú a léamh. Ní féidir leis ceann a fhaomhadh trí Tervin: déanann tú é sin i nDiagnóisic, agus ní thaispeántar nóta d'aon ghníomhaire sula ndéanann tú é. Ritheann gníomhaire a lainseáiltear i Worktree mar thusa agus d'fhéadfadh sé ceann a mharcáil mar fhaofa i gcomhaid Tervin féin, mar sin seasann an gealltanas sin in aghaidh gníomhairí i gCoimeádán nó gVisor, fad nach sroicheann aon ghléasadh a shábháil tú don tionscadal fillteán sonraí Tervin. Ní sheolann sé ábhar comhad, agus taifeadtar gach freagra sa Ledger mar uirlis sheachtrach, ní mar thusa riamh.",
  "settings.passages.hint":
    "Múchta de réir réamhshocraithe, agus ní ach fad atá an dá lasc thuas ar siúl. Ar siúl, is féidir le gníomhaire a ritheann `tervin mcp` téacs tionscadail ar chuir tú cuardach ar siúl dó i nDiagnóisic a chuardach, agus tugtar dó na línte a aimsíonn sé: suas le 20 sliocht de chomhad gach uair, mar a bhí siad nuair a innéacsaíodh go deireanach iad. Is ábhar comhad é sin, ag dul chuig cibé gníomhaire a ritheann an freastalaí, mar sin is lasc dá cuid féin é. Múchta, freagraíonn an cuardach gan téacs. Taifeadtar gach cuardach sa Ledger mar uirlis sheachtrach, lena fhocail agus cé mhéad sliocht a chuaigh.",
  "settings.completions.key":
    "Fiafraíonn Tervin de bhlaosc cad a chomhlánaíonn an líne nuair a bhrúnn tú ⌘E, agus ní ag am ar bith eile. Is le do bhlaosc gach Tab.",
  "settings.completions.tab":
    "Fanann Tab suas le soicind fad a fhiafraíonn Tervin de bhlaosc a thosaíonn sé san fhillteán seo, gan líonra. Osclaíonn dhá fhreagra nó níos mó an roghchlár; murach sin faigheann do bhlaosc an Tab. Tugann Tab arís sa roghchlár do do bhlaosc é, a bhféadfadh a cumraíocht féin níos mó a bheith ar eolas aici. Ritheann do scripteanna comhlánaithe ag gach Tab den sórt sin, agus uair amháin eile nuair a fhaigheann do bhlaosc é.",
  "settings.completions.typing":
    "Nuair a stopann tú de chlóscríobh laistigh d'fhocal, fiafraíonn Tervin de bhlaosc a thosaíonn sé san fhillteán seo, gan líonra, agus liostaíonn sé na freagraí faoin líne. Ritheann do scripteanna comhlánaithe gan brú eochrach, agus is féidir leo cláir a rith ansin. Téann ↓ isteach sa liosta agus dúnann Escape é; ritheann Return do líne mura marcáil tú ró.",
  "settings.completions.where":
    "Fágtar Tab agus clóscríobh mar atá i gcláir lánscáileáin, ag ceisteanna focal faire, ar mheaisín eile, agus nuair a leanann téacs an cúrsóir nó nuair a tharraing do bhlaosc rud éigin faoin líne.",
  "settings.completion.hint": "Cad nárbh fhéidir le Tervin a iarraidh ar do bhlaosc.",
  "settings.mcpSessions.hint":
    "Freastalaithe a thuairiscigh seisiún fad a bhí sé ag rith, leis an stádas a thuairiscigh sé. Ní léitear ó mcp.json é: ní bhíonn freastalaí atá cumraithe agus nár tosaíodh riamh ar an droichead.",
  "settings.adapters.hint":
    "Ró amháin in aghaidh an runtime, agus an tacaíocht MCP a fhógraíonn a oiriúnaitheoir: maíomh ón oiriúnaitheoir, ní breathnú.",
  "settings.bypass.refused":
    "As láthair d'aon ghnó. Ní féidir bealach aonchliceála chun gach seiceáil a dhíchumasú a thabhairt le chéile le rá leat gur féidir do ghníomhartha a athbhreithniú.",
  "settings.bypass.why":
    "Baineann Tervin é as liosta mód gach gníomhaire, deir sé é sin sa seisiún sin, agus diúltaíonn sé dó faoi gach litriú: bypass-permissions, bypass_all.",
  "settings.discoveredRuntimes.hint":
    "Gach gníomhaire a aithníonn Tervin, cé acu a bhfuil oiriúnaitheoir domhain aige nó nach bhfuil.",
  "settings.breaker.none": "Níl ceann le húsáid",
  "settings.breaker.link":
    "Ní fhiafraíonn Tervin de `cb` ach nuair atá seisiún circuit-breaker oscailte, agus ansin seasann a dhiúltú is cuma cad a cheadaíonn do rialacha. Ní chuireann an breiseán `cb` ar aon PATH: nasc bin/cb circuit-breaker féin isteach i gcomhadlann atá air, nó diúltófar do gach gníomh faoi sheisiún oscailte.",
  "settings.breaker.evals":
    "Scóráil a mheastóireachtaí féin lámh an bhreiseáin níos measa i dtrí chás as cúig agus níos fearr i gceann ar bith (meán-delta -0.147), gan athscóráil ó shin.",
  "settings.foundAgents.hint":
    "Léite ó d'ailiasanna blaoisce agus ó do chomhadlanna cumraíochta, agus ní ghlactar le rud ar bith go huathoibríoch.",
  "settings.agentProfiles.hint":
    "Próifíl amháin in aghaidh na suiteála nó an chuntais, agus cinneann sí go hiomlán cén cuntas a ritheann: níl feidhm ag ailiasanna blaoisce, agus glantar CLAUDE_CONFIG_DIR timpeallachta, ní fhaightear le hoidhreacht riamh é.",
  "settings.acpVersion.hint":
    "Iarrann Tervin ACP 1 ar ghníomhaire mura n-iarrann tú ACP 2 anseo. Deir gach ró an méid a léirigh seisiún anseo, agus ní deir sé rud ar bith sula mbíonn ceann oscailte.",
  "settings.acpVersion.unverified": "Gan fíorú",
  "settings.acpVersion.none": "Iarrann sé ACP {version}. Níor taifeadadh aon seisiún ar an leagan seo.",
  "settings.acpVersion.opened":
    "Iarrann sé ACP {version}. Osclaíodh seisiún den uair dheireanach ar {date}, agus níor freagraíodh rud ar bith a d'fhiafraigh sé.",
  "settings.acpVersion.answered":
    "Iarrann sé ACP {version}. Osclaíodh seisiún den uair dheireanach ar {date}, agus freagraíodh ceist ón ngníomhaire den chéad uair ar {answered}.",
  "settings.acpVersion.request": "Iarr ACP {version}",
  "settings.acpVersion.requestFor": "Iarr ACP {version} do {name}",
  "settings.acpVersion.covers":
    "Ní chlúdaíonn do chuid faomhadh ansin ach an méid a bhfiafraíonn an gníomhaire faoi. Fanann sé le do fhreagra agus cuireann Tervin ar aghaidh é. Ní dheimhníonn rud ar bith gur stop diúltú aon rud.",
  "settings.acpVersion.differs":
    "Faoi ACP 1 is féidir leis an ngníomhaire a chuid orduithe agus athruithe ar chomhaid a thabhairt do Tervin, agus má dhiúltaítear do cheann díobh sin stoptar é. Faoi ACP 2 ritheann an gníomhaire a chuid orduithe féin agus scríobhann sé a chuid comhad féin.",
  "settings.acpVersion.once":
    "Is leatsa gach ceadú agus ní bhaineann sé ach le huair amháin. Ní fhreagraíonn riail a cheadaíonn rud ar do shon; freagraíonn riail a dhiúltaíonn fós.",
  "settings.acpVersion.unasked":
    "Taispeántar an méid a dhéanann an gníomhaire gan fiafraí mar bhreathnaithe, tar éis dó é a thuairisciú.",
  "settings.acpVersion.otherwise":
    "Má fhreagraíonn sé le leagan eile, dúnann Tervin an nasc sula dtosaíonn sé seisiún agus ní bhaineann sé triail eile as.",
  "settings.acpVersion.limits":
    "Níl ACP 2 críochnaitheach, agus ní fhacthas Tervin á úsáid le gníomhaire aon díoltóra. Coinníonn seisiún atá ag rith an leagan atá aige. Ní thosaíonn gnáthaimh an phróifíl seo fad a iarrann sí ACP 2.",
  "settings.acpVersion.program":
    "Baineann sé seo leis an gclár thíos. Má athraítear an clár, a chuid argóintí nó a thimpeallacht i Socruithe, téitear ar ais go ACP 1. Cuardaítear ainm gan chonair gach uair a thosaíonn seisiún.",
  "settings.acpVersion.keep": "Coinnigh ACP 1",
  "settings.keepRunning.hint":
    "Múchta go dtí go gcuireann tú ar siúl é. Ansin leanann Thread nua Codex nó Claude Code a thosaíonn tú i worktree dá chuid féin ar aghaidh tar éis duit Tervin a scor, go dtí go n-osclaíonn tú Tervin arís nó go mbíonn lá caite. Críochnaíonn aon Thread eile le Tervin.",
  "settings.keepRunning.asks":
    "Fad atá Tervin dúnta ní fhreagraíonn sé rud ar bith: fanann a n-iarrann an gníomhaire, agus cuirtear chugat é nuair a osclaíonn tú Tervin. Leanann a ndéanann Codex gan fiafraí ar aghaidh gan aon duine ag faire: orduithe a cheadaíonn a bhosca gainimh, agus uirlisí ó do fhreastalaithe MCP féin, a ritheann lasmuigh den bhosca gainimh sin.",
  "settings.keepRunning.claude":
    "Fanann Claude Code ag a chéad ghlao uirlise eile, fiú ag ceann a cheadaíonn do rialacha, mar gur i Tervin atá do rialacha. Leanann an uirlis atá á rith aige agus an méid atá á scríobh aige ar aghaidh. Más rud é, nuair a scoireann tú, nár fhiafraigh sé de Tervin faoi ghlao uirlise fós, nó nár fhreagair sé rud a sheol Tervin chuige, críochnaíonn sé le Tervin.",
  "settings.keepRunning.risk":
    "An riosca: d'fhéadfadh aon chlár a ritheann mar thusa a bheith in ann an gníomhaire a shroichint fad atá Tervin dúnta, agus a n-iarrann sé a fhaomhadh. Déanann seiceálacha Tervin é sin níos deacra agus ní choisceann siad é.",
  "settings.keepRunning.limits":
    "Chonacthas Tervin á dhéanamh seo le Codex fíor amháin agus le Claude Code fíor amháin, ar feadh nóiméad amháin ar a mhéad an ceann. Ní fhacthas á dhéanamh é ar feadh uaireanta an chloig, ná thar nuashonrú ar aip shuiteáilte. Leanann Tervin níos nuaí a chuirtear san áit a bhfuil an ceann seo ar aghaidh leis an ngníomhaire. Ní féidir le Tervin i bhfillteán eile leanúint ar aghaidh leis ná é a stopadh. Ná hoscail Tervin níos sine fad atá gníomhaire á choinneáil: b'fhéidir nach mbeadh sé in ann ach é a stopadh, nó nach mbeadh a fhios aige go bhfuil sé ann.",
  "settings.keepRunning.switch": "Coinnigh {name} ag rith nuair a dhúnann Tervin",
  "settings.keepRunning.secret":
    "Úsáideann an phróifíl seo rún trí sheoladh logánta, agus dúnann an seoladh sin le Tervin.",
  "settings.keepRunning.none":
    "Ní féidir aon cheann de do phróifílí gníomhaire a choinneáil: ní féidir é sin ach le Codex, trína app-server, agus le Claude Code.",
  "settings.secretAddress.hint":
    "Ligeann sé do ghníomhaire léamh ó shuíomh le rún, gan Tervin an rún a thabhairt dó. Tá gach rún do shuíomh amháin. Múchta go dtí go socraíonn tú ceann anseo.",
  "settings.secretAddress.route":
    "Tugtar ionadaí do {profile} mar {name}, agus seoladh ar an Mac seo mar {address_env}. Téann iarratais chuig an seoladh sin go {host}.",
  "settings.secretAddress.profile": "Próifíl an ghníomhaire",
  "settings.secretAddress.name": "Athróg an rúin",
  "settings.secretAddress.host": "An suíomh a dtéann sé chuige",
  "settings.secretAddress.address": "Athróg don seoladh",
  "settings.secretAddress.value": "An rún féin",
  "settings.secretAddress.valueFor": "An rún féin, do {host}",
  "settings.secretAddress.add": "Cuir rún leis",
  "settings.secretAddress.row": "{host}, do {profile}",
  "settings.secretAddress.last": "Úsáidte go deireanach: {method} ag {time} ag {thread}. {outcome}.",
  "settings.secretAddress.noOutcome": "Gan freagra fós",
  "settings.secretAddress.unused": "Gan úsáid ó osclaíodh Tervin.",
  "settings.secretAddress.allows":
    "Seolfaidh Tervin an rún chuig {host} amháin, thar HTTPS, mar Authorization: Bearer, agus chun léamh amháin (GET agus HEAD). Athraíonn suíomhanna áirithe rudaí ar léamh, agus ní féidir le Tervin é sin a insint.",
  "settings.secretAddress.hold": "Coinnigh é go dtí go ndúnann Tervin",
  "settings.secretAddress.held":
    "Tá an rún á choinneáil sa chuimhne ag Tervin. {n, plural, one {Is féidir le Thread amháin} two {Is féidir le # Thread} few {Is féidir le # Thread} many {Is féidir le # Thread} other {Is féidir le # Thread}} é a úsáid anois.",
  "settings.secretAddress.forget": "Déan dearmad ar an rún",
  "settings.secretAddress.remove": "Bain",
  "settings.secretAddress.partial":
    "Tugann Tervin ionadaí faoi gach ainm. D'fhéadfaí cóip den luach in áit eile a aimsiú fós, agus is féidir le gníomhaire mí-úsáid a bhaint as a gceadaíonn an rún. Ní féidir ach le Thread a thosaíonn tú sa bhosca teachtaireachta nó a leanann tú ar aghaidh leis é a úsáid. Má athraítear an phróifíl déantar dearmad ar a rúin; ní dhéanann cur ceann eile leis é sin.",
  "settings.mcp.hint":
    "Tugann Tervin iad seo do ghníomhairí a labhraíonn ACP de réir mar a thosaíonn seisiún. Léann Claude Code agus Codex a gcumraíocht féin agus déanann siad a síniú isteach féin. Ní fhiafraítear ná ní osclaítear rud ar bith anseo go dtí go mbrúnn tú chuige.",
  "settings.mcp.none": "Níl aon fhreastalaithe i {path}.",
  "settings.mcp.kind": "Cineál",
  "settings.mcp.kind.stdio": "clár",
  "settings.mcp.kind.http": "HTTP",
  "settings.mcp.kind.sse": "SSE, an cineál níos sine",
  "settings.mcp.off": "múchta in mcp.json",
  "settings.mcp.tokenFrom": "Léitear a chomhartha ó {name}.",
  "settings.mcp.check": "Seiceáil",
  "settings.mcp.checkFor": "Seiceáil {name}",
  "settings.mcp.checking": "Ag fiafraí de {name}…",
  "settings.mcp.answers": "Freagraíonn {name}, agus ní iarrann sé síniú isteach.",
  "settings.mcp.answersSignedIn": "Freagraíonn {name} le do shíniú isteach.",
  "settings.mcp.isOlder": "Labhraíonn {name} an cineál SSE níos sine agus deir mcp.json HTTP.",
  "settings.mcp.setOlder": "Scríobh síos é mar SSE",
  "settings.mcp.olderSet": "Tá {name} scríofa síos mar SSE.",
  "settings.mcp.signedInAt": "Sínithe isteach le {issuer}, {time}.",
  "settings.mcp.again": "Diúltaíodh don síniú isteach. Brúigh Seiceáil chun síniú isteach arís.",
  "settings.mcp.unsaved":
    "Níor ghlac do Keychain leis an gcomhartha athnuaite. Oibríonn sé go dtí go ndúnann Tervin, agus ansin síníonn tú isteach arís.",
  "settings.mcp.signOut": "Sínigh amach",
  "settings.mcp.signOutOf": "Sínigh amach as {name}",
  "settings.mcp.signingOut": "Ag síniú amach…",
  "settings.mcp.signedOut.yes": "Scriostar na comharthaí anseo agus cuirtear deireadh leo ag an tseirbhís.",
  "settings.mcp.signedOut.notOffered":
    "Scriostar na comharthaí anseo. Ní thairgeann an tseirbhís bealach ar bith chun deireadh a chur leo, mar sin rithfidh siad amach leo féin.",
  "settings.mcp.signedOut.failed":
    "Scriostar na comharthaí anseo. Níor dheimhnigh an tseirbhís gur chuir sí deireadh leo.",
  "settings.mcp.signedOut.nothing": "Ní raibh comharthaí á gcoinneáil.",
  "settings.mcp.left": "Sínithe isteach, agus níl sé in mcp.json a thuilleadh:",
  "settings.mcp.remove": "Bain",
  "settings.mcp.removeNamed": "Bain {name}",
  "settings.mcp.removing": "Á bhaint {name}…",
  "settings.mcp.removed":
    "Tá {name} as mcp.json. Coinníonn gníomhaire atá ag rith anois é go dtí go gcríochnaíonn sé.",
  "settings.mcp.saving": "Ag scríobh mcp.json…",
  "settings.mcp.waiting": "Ag feitheamh leat sa bhrabhsálaí. Críochnaíonn sé seo tar éis cúig nóiméad.",
  "settings.mcp.cancel": "Cealaigh an síniú isteach",
  "settings.mcp.signedIn": "Sínithe isteach i {name}. Bíonn sé ag gníomhaire óna chéad seisiún eile.",
  "settings.mcp.sheet.title": "Sínigh isteach i {name}",
  "settings.mcp.sheet.server": "Téann an comhartha chuig",
  "settings.mcp.sheet.issuer": "Síníonn isteach trí",
  "settings.mcp.sheet.opens": "Osclaíonn do bhrabhsálaí",
  "settings.mcp.sheet.exchanges": "Malartaithe ag",
  "settings.mcp.sheet.registers": "Cláraíonn Tervin ag",
  "settings.mcp.sheet.scopes": "Iarrann sé",
  "settings.mcp.sheet.noScopes": "gan rud ar bith de réir ainm, mar sin cinneann an tseirbhís",
  "settings.mcp.sheet.kept":
    "Is é an freastalaí a d'ainmnigh na seoltaí seo, agus níor sheiceáil aon duine anseo cé atá taobh thiar díobh. Coinnítear an comhartha i do Keychain. Tugtar do ghníomhaire seoladh ar an Mac seo in ionad an chomhartha, agus is féidir leis a gceadaíonn an síniú isteach a úsáid.",
  "settings.mcp.sheet.needsId":
    "Aitheantas cliaint, a theastaíonn ón tseirbhís seo. Cláraigh http://127.0.0.1/callback ansin, le port ar bith",
  "settings.mcp.sheet.ownId": "Aitheantas cliaint, má tá ceann de do chuid féin agat",
  "settings.mcp.sheet.idFirst": "Tabhair aitheantas cliaint ar dtús.",
  "settings.mcp.sheet.signIn": "Oscail an brabhsálaí agus sínigh isteach",
  "settings.mcp.close": "Dún",
  "settings.mcp.addOne": "Cuir freastalaí leis…",
  "settings.mcp.form": "Cuir freastalaí MCP leis",
  "settings.mcp.add": "Cuir le mcp.json",
  "settings.mcp.added": "Tá {name} in mcp.json. Bíonn sé ag gníomhaire óna chéad seisiún eile.",
  "settings.mcp.name": "Ainm",
  "settings.mcp.command": "Clár",
  "settings.mcp.args": "Argóintí, ceann ar gach líne",
  "settings.mcp.envFrom": "Athróga a thugtar dó, de réir ainm",
  "settings.mcp.url": "Seoladh",
  "settings.mcp.tokenEnv": "Athróg ina bhfuil a chomhartha, má theastaíonn ceann uaidh",
  "settings.mcp.willRun":
    "Tosaíonn gníomhaire a labhraíonn ACP an clár seo le do rochtain, óna chéad seisiún eile.",
  "settings.mcp.willReach":
    "Is féidir le gníomhaire a labhraíonn ACP an freastalaí seo a úsáid óna chéad seisiún eile, má ghlacann sé le freastalaithe thar HTTP. Deirtear le ceann nach féidir leis gur fágadh ar lár é.",
  "settings.mcp.hidden":
    "Tá rud éigin san iontráil sin nach féidir leis na réimsí seo a thaispeáint, amhail carachtar folaithe nó argóint fholamh, mar sin níor líonadh isteach í.",
  "settings.mcp.choose": "Roghnaigh ó liosta…",
  "settings.mcp.unreviewed":
    "Níl aon cheann de na freastalaithe seo athbhreithnithe ag aon duine ag Tervin. Líonann Úsáid an fhoirm, agus ní chuirtear rud ar bith leis go dtí go mbrúnn tú Cuir leis ansin.",
  "settings.mcp.from.app": "Scríofa isteach i Tervin, gach ceann ó leathanach a fhoilsitheora féin:",
  "settings.mcp.from.files":
    "Ainmnithe i gcomhaid d'uirlisí eile. Taispeánann Úsáid an iontráil amháin sin, gan luachanna a hathróg ná a ceanntásc:",
  "settings.mcp.from.noFiles": "Ní ainmníonn comhaid d'uirlisí eile freastalaí ar bith.",
  "settings.mcp.from.registry":
    "Ó chlárlann a gclóscríobhann tú a seoladh. Ní mholann Tervin ceann ar bith. Seolann léamh an t-iarratas agus na focail a chuardaíonn tú, agus ní sheolann sé rud ar bith eile.",
  "settings.mcp.publisher": "Ó {name}:",
  "settings.mcp.use": "Úsáid",
  "settings.mcp.useNamed": "Úsáid {name}",
  "settings.mcp.registry.address": "Seoladh na clárlainne",
  "settings.mcp.registry.words": "Cuardaigh, más mian leat",
  "settings.mcp.registry.read": "Léigh an chlárlann seo",
  "settings.mcp.registry.reading": "Ag léamh na clárlainne…",
  "settings.mcp.registry.head":
    "{n, plural, one {Freastalaí amháin} two {# fhreastalaí} few {# fhreastalaí} many {# bhfreastalaí} other {# freastalaí}}, mar a bhí liostaithe ag",
  "settings.mcp.registry.more": "Tá níos mó sa chlárlann ná an leathanach seo. Cuardaigh chun é a chúngú.",
  "settings.mcp.registry.noWay":
    "Níl rud ar bith anseo ar féidir le Tervin a scríobh síos mar chlár nó mar sheoladh amháin.",
  "settings.routing.rules":
    "{n, plural, one {# riail} two {# riail} few {# riail} many {# riail} other {# riail}}",
  "settings.routing.off": "{n} múchta",
  "settings.routing.default": "réamhshocrú {runtime}",
  "settings.routing.refused":
    "Is é sin atá lódáilte ag Tervin, agus ní a ndeir an comhad anois, nach féidir a úsáid: {problem}",
  "settings.routing.open": "Oscail an comhad",
  "settings.routing.outside": "{reason} Is é {path} é. Brúigh Oscail an comhad arís chun é a oscailt.",
  "settings.projectInstructions.hint":
    "Comhaid treoracha atá sa stór seo cheana, agus an ngéillfidh an runtime a roghnaíonn tú do gach ceann.",
  "settings.terminalProfileForm.hint":
    "Fág an clár folamh chun do bhlaosc logála isteach a úsáid; teastaíonn clár ó argóintí le haghaidh a dtabhairt dó.",
  "settings.terminalProfiles.hint":
    "Próifíl amháin in aghaidh an teirminéil ainmnithe: clár, argóintí, comhadlann, timpeallacht, cuma. Ní dhathaíonn téama a shocraítear anseo ach an pána sin agus fágann sé cróm na fuinneoige mar atá.",
  "settings.helpCompletion.hint":
    "Parsáil --help le haghaidh orduithe nach bhfuil comhlánuithe ag do bhlaosc dóibh. Múchta de réir réamhshocraithe, mar go ritheann sé an clár chun a bhratacha a léamh.",
  "settings.aliases.hint":
    "Léite ó do bhlaosc ionas go leathnaítear ailias sula rangaítear a riosca, agus go bhfeiceann tú cad a rithfidh i ndáiríre.",
  "settings.supervisor.hint":
    "Cén próiseas atá i seilbh bréagtheirminéil do phánaí: próiseas dá chuid féin sa chúlra, ar a dtugtar an deamhan, nó an fhuinneog seo nuair nárbh fhéidir é sin a úsáid. Coinníonn an deamhan pánaí ag rith tar éis d'fhuinneog tuairteáil, deir gach pána ar a fhianaise féin ar tháinig a sheisiún ar ais, agus ní thuairiscítear riamh go bhfuil pána a d'imigh a dheamhan scortha: níor breathnaigh rud ar bith é ag scor.",
  "settings.pauseAgents": "Cuir gníomhairí díomhaoine ar sos",
  "settings.pauseAgents.hint":
    "Do ghníomhaire i bpána a insíonn cathain a chríochnaíonn a bhabhta, mar a dhéanann Claude Code. Ní fad atá sé ag obair ná ag feitheamh leat riamh. Ní dhéanann sé féin ná a fhreastalaithe MCP rud ar bith ansin go dtí go dtéann tú ann nó go gclóscríobhann tú.",
  "settings.pauseAgents.never": "Choíche",
  "settings.pauseAgents.after": "{n} nóim",
  "settings.keepTerminals": "Teirminéil a leanann ag rith",
  "settings.label.keepTerminals": "Coinnigh teirminéil ag rith nuair a scoireann Tervin",
  "settings.keepTerminals.hint":
    "Coinníonn próiseas de chuid Tervin féin iad, mar sin leanann siad ar aghaidh nuair a scoireann, a nuashonraíonn nó a thuairteálann tú. Tosaíonn sé le Tervin agus ní ag logáil isteach riamh. Mura gceanglaíonn rud ar bith leis ar feadh seacht lá, críochnaíonn sé leis na teirminéil atá ann.",
  "settings.keepTerminals.next":
    "Tá feidhm aige ag an gcéad lainseáil eile. Múchta, críochnaíonn teirminéil nua le Tervin, agus fanann na cinn atá coinnithe cheana go dtí go stopann tú iad.",
  "settings.keepTerminals.needsRestore":
    "Tá Athoscail an seisiún deireanach múchta, mar sin ní thiocfadh aon phána ar ais chucu.",
  "settings.keepTerminals.none": "Níl aon teirminéal á choinneáil.",
  "settings.keepTerminals.attach": "Is féidir le haon teirminéal eile iad a thaispeáint: tervin attach.",
  "settings.label.attachPrefix": "Eochair réimír tervin attach",
  "settings.attachPrefix.hint":
    "Amhail ctrl+a. Folamh, is é an ceann i do tmux.conf é, agus Ctrl-b murach sin. Tagann eochair a thugtar le --prefix roimh an dá cheann.",
  "settings.keepTerminals.unnamed": "Teirminéal",
  "settings.keepTerminals.tab": "cluaisín {n}",
  "settings.keepTerminals.notShown": "ní san fhuinneog seo",
  "settings.keepTerminals.otherVersion":
    "Is leagan eile de Tervin a choinníonn an ceann seo, mar sin ní féidir leis an leagan seo é a thaispeáint.",
  "settings.keepTerminals.readAgain": "Léigh arís",
  "settings.keepTerminals.stop": "Stop",
  "settings.keepTerminals.stopOne": "Stop {name}",
  "settings.keepTerminals.stopping": "Á stopadh…",
  "settings.keepTerminals.sure": "Stop é agus a bhfuil ag rith ann",
  "settings.keepTerminals.keep": "Coinnigh é",
  "settings.shellIntegration.hint":
    "Roghnach: leis, déantar Block de gach ordú le téacs beacht, stádas scoir, fad agus comhadlann oibre. Cuireann Tervin líne fhálaithe amháin leis agus déanann sé cúltaca den chomhad ar dtús.",
  "settings.orphanBindings.hint":
    "Gníomhartha nach bhfuil ag an leagan seo de Tervin: ní cheanglaíonn aon cheann acu rud ar bith anois, agus má bhaintear ceann ní athraítear ach a bhfuil stóráilte.",
  "settings.customBindings.hint":
    "Gníomh ar theaglaim nó ar sheicheamh dhá theaglaim; ní thairgtear titim tríd ach do ghníomhartha ar féidir leo a fhreagairt ar tharla rud ar bith.",
  "settings.hotkey.hint":
    "Teaglaim amháin, i seilbh an chórais oibriúcháin, a thugann Tervin chun tosaigh agus a chuireann uaidh arís é.",
  "settings.quickHotkey.hint":
    "Dara teaglaim a osclaíonn blaosc amháin ag imeall an scáileáin, os cionn aon fheidhmchláir, agus a chuireann uaidh arís í. Ní bhaintear le fuinneog an spáis oibre.",
  "settings.renderer.hint":
    "Is é WebGL a choinníonn loga tógála sruthaithe ag ráta frámaí; tá an rindreálaí DOM níos moille agus chomh ceart céanna.",
  "settings.promptEditing.hint":
    "An bosca teachtaireachta amháin; faigheann pána teirminéil gach eochairbhrú gan athrú i gcónaí. Seolann ⌘⏎ i ngach mód, is líne nua é ⏎ lom.",
  "settings.layout.hint": "Cá bhfuil stiall na gcluaisíní agus an taiscéalaí comhad.",
  "settings.screenReader.hint":
    "Déantar scáthán de na línte a tharraingíonn an teirminéal i réigiún beo ar féidir le léitheoir scáileáin é a léamh; ní chlúdaíonn sé ach an ghreille.",
  "settings.accessibility.hint":
    "Iompraíonn cróm an spáis oibre róil agus ainmneacha, agus is réigiún beo é an líon atá ag feitheamh; léitear greille an teirminéil ar bhealach eile, arb í an lasc thíos.",
  "settings.graphemes.hint":
    "Sroicheann sé pánaí a osclaítear tar éis é a athrú. Tomhaiseann zsh agus bash emoji ceangailte carachtar ar charachtar, mar sin agus é seo ar siúl is féidir leis an gcúrsóir a bheith cill nó níos mó amach fad a chuireann tú ordú ina bhfuil ceann in eagar.",
  "settings.ligatures.toggle":
    "Rindreálann sé => agus != mar ghlifeanna aonair, áit a soláthraíonn an cló iad.",
  "settings.ligatures.hint":
    "Téacs aonleithid Tervin féin, agus greille an teirminéil ar a lasc féin. Ceanglaíonn an ghreille liosta seasta seichimh (=> != === -> agus a leithéidí), mar sin ní tharraingítear ligatúr atá ag do chló do rud ar bith eile.",
  "settings.keyHints.hint":
    "Ró os cionn an ráille stádais a ainmníonn na ceangail atá i bhfeidhm, a liostaíonn a dtéann isteach agus a deir cé mhéad a d'fhág sé ar lár.",
  "settings.audibleBell.hint": "Seinneann sé ton gearr ag airde aschuir do chórais.",
  "settings.visualBell.hint":
    "Marcálann sé teorainn an phána ar feadh nóiméid, agus an cluaisín nuair a bhuail sé i bpána nach bhfuil tú ann.",
  "settings.editorVim.hint":
    "Sa phainéal a osclaíonn ón gcrann comhad. Fágann Escape mód, agus sa ghnáthmhód dúnann sé an painéal agus coinníonn sé d'athrú. Is é :w Sábháil.",
  "settings.guessTyping": "Taispeáin a gclóscríobhann tú láithreach ar nasc mall",
  "settings.guessTyping.hint":
    "I bpána a bhfuil a bhlaosc ar mheaisín eile. Cuirtear líne faoi litreacha go dtí go mbíonn siad taispeánta aici. Ní tharraingítear iad ach nuair a chonacthas go dtaispeánann sí a gclóscríobhann tú, mar sin ní ag ceist focail faire, agus ní ar nasc tapa.",
  "settings.commandField": "Cuir orduithe in eagar i réimse téacs",
  "settings.commandField.hint":
    "Do zsh agus bash ar an Mac seo. Ní oibríonn eochracha do bhlaoisce féin, mód vi ná moltaí ann.",
  "commandField.label": "Ordú do",
  "commandField.placeholder": "Scríobh ordú. Ritheann Return é, cuireann Shift-Return líne leis.",
  "commandField.here": "Réimse téacs d'ordú",
  "commandField.gone": "Tá an réimse téacs ar shiúl",
  "commandField.shell": "Cuir in eagar sa bhlaosc",
  "commandField.sending": "Ag feitheamh le do bhlaosc",
  "commandField.history": "Seolta mar a scríobhadh: ní dhéanann {what} athrá ar ordú níos luaithe anseo.",
  "commandField.unknown": "Ní féidir le Tervin a insint ar rith sé seo. Féach thuas sula seolann tú arís é.",
  "commandField.refused.held":
    "Tá carachtar rialaithe sa téacs sin ({held}), a léann blaosc mar eochair. Níor cuireadh rud ar bith isteach.",
  "commandField.refused.control":
    "Tá carachtar rialaithe anseo, a léann blaosc mar eochair. Níor ritheadh rud ar bith.",
  "commandField.refused.lines":
    "Ritheann bash gach líne mar ordú dá cuid féin, mar sin ní sheoltar níos mó ná líne amháin ansin. Níor ritheadh rud ar bith.",
  "commandField.refused.lineBreaks":
    "Ní chuirfeadh an teirminéal seo na bristí líne ar aghaidh mar a scríobh tú iad. Níor ritheadh rud ar bith.",
  "commandField.refused.tooLong":
    "Is féidir le zsh tuairteáil ar ordú chomh fada seo. Giorraigh é nó cuir i script é. Níor ritheadh rud ar bith.",
  "commandField.refused.notNow": "Níl do bhlaosc ag leid fholamh a thuilleadh. Níor ritheadh rud ar bith.",
  "commandField.refused.notEmptied":
    "Níor fhreagair do bhlaosc go bhfuil a líne folamh. D'fhéadfadh cuardach nó mód eile dá líne a bheith oscailte. Níor ritheadh rud ar bith.",
  "commandField.refused.changed":
    "Níor ghlac do bhlaosc leis an líne seo go beacht: d'athraigh rud de do chuid í, nó níor shroich sí ina hiomláine. Féach thuas sula seolann tú arís í.",
  "commandField.refused.shellLines":
    "Glacann líne do bhlaoisce líne amháin gan táib, mar is Return é briseadh líne ansin. Níor bogadh rud ar bith.",
  "commandField.refused.shell":
    "Níl do bhlaosc ag leid ar féidir léi é seo a ghlacadh. Níor bogadh rud ar bith.",
  "commandField.never.tmux":
    "Níl réimse téacs sa phána seo: ní féidir le Tervin a insint cén meaisín ar a bhfuil pána tmux.",
  "commandField.never.elsewhere": "Níl réimse téacs sa phána seo: is do bhlaosc ar an Mac seo é.",
  "commandField.never.otherShell":
    "Níl réimse téacs sa phána seo: teastaíonn zsh nó bash ar an Mac seo uaidh, le comhtháthú blaoisce Tervin.",
  "commandField.never.keyTaken":
    "Níl réimse téacs sa phána seo: tá ceangal eochrach eile in áit an chinn a dtugann Tervin líne anonn leis, nó tá eagarthóireacht líne múchta.",
  "settings.fileAutosave.hint":
    "Sa phainéal comhad, soicind tar éis duit stopadh de chlóscríobh agus ní ach fad atá an comhad ar an scáileán. Ní shábháiltear leis féin riamh comhad a d'athraigh ar an diosca, ná ceann nach féidir a scríobh.",
  "settings.formatOnSave.hint":
    "Sa phainéal comhad, ag an bhfreastalaí teanga a chuir tú ar siúl don tionscadal, roimh gach sábháil. Tá sé shoicind aige. Gan freagra sábháiltear an comhad mar atá, agus deir an painéal é sin.",
  "settings.scrollOnInput.hint":
    "Cuireann eochairbhrú an t-amharc ar ais ag an deireadh beo; ní tharraingíonn aschur an t-amharc leis riamh.",
  "settings.translucency.refused":
    "Diúltaithe, ní ar iarraidh: teastaíonn lasc am tiomsaithe uaidh nach bhfuil sa leagan seo.",
  "settings.translucency.why":
    "Teastaíonn fuinneog thrédhearcach don dá rud, rud atá ar macOS ina API príobháideach a thiomsaíonn Tauri isteach ar fud an leagain taobh thiar de macOSPrivateApi. An t-ionadaí, an teirminéal a chéimniú as laistigh d'fhuinneog teimhneach, thaispeánfadh sé cúlra Tervin, ní an deasc.",
  "settings.terminalFont.hint":
    "Teastaíonn Nerd Font ó ghlifeanna powerlevel10k agus starship; gan ceann, taispeánann leideanna boscaí.",
  "settings.disclosure.hint":
    "Ní bhaineann aon leibhéal deimhniú sábháilteachta ná ní athraíonn sé a bhfuil cead ag gníomhaire a dhéanamh.",
  "settings.chrome.hint":
    "An leagan amach agus an cló céanna ar thacar token eile. Fanann an tobar dorcha faoin dá cheann, mar sin ní bhogann dathanna cláir.",
  "settings.chrome.systemDeciding": "tá an córas ag roghnú",
  "triggers.project.hint":
    "Tiomnaithe sa stór i .tervin/triggers.toml agus léite uaidh. Ní scríobhann Tervin .tervin/, mar sin liostaítear anseo iad agus athraítear ansin iad. Meaitseálann siad aschur an tionscadail seo cheana, mar nach ritheann meaitseáil rud ar bith; is é a fhanann leis an bhfreagra faoin gcomhadlann sin ná an t-ordú a ritheann truicear agus an Thread a thosaíonn sé.",
  "triggers.editing.hint": "Níl rud ar bith anseo i bhfeidhm go dtí go sábháiltear an tacar.",
  "triggers.own.hint":
    "Slonn ionadaíochta thar aschur gach pána oscailte, meaitseáilte líne ar líne. Ní ritheann an mheaitseáil féin rud ar bith agus ní sheolann sí rud ar bith: roghnaítear thíos in aghaidh an truiceir a ndéanann meaitseáil.",
  "connections.layouts.hint":
    "Socruithe pánaí ainmnithe is féidir leat a athoscailt. Tairgtear ordú sábháilte agus is leatsa Return, mura bhfiafraíonn an socrú rud éigin díot: ansin feiceann tú gach ordú, agus ritheann Oscail iad.",
  "connections.wsl.hint": "Dáiltí Windows Subsystem for Linux.",
  "connections.multiplexers.hint":
    "Seisiúin atá ann cheana. Athúsáideann ceangal an seisiún seachas ceann nua a thosú.",
  "connections.shells.hint":
    "Do bhlaoscanna suiteáilte. Ritheann Tervin iad mar bhlaoscanna logála isteach, mar sin ní bhaintear le do leid, d'ailiasanna ná do bhreiseáin.",
  "connections.saved.hint":
    "D'ainmneacha féin do na naisc a úsáideann tú. Is le Tervin an t-ainm: ní athraíonn sé ~/.ssh/config, agus ní stóráiltear rud ar bith rúnda.",
  "palette.text.hint": "A léitear an tobar tríd nuair nach n-ainmníonn clár dath ar bith.",
  "palette.ansi.hint":
    "Roghnaíonn cláir sliotán, ní dath, mar sin cinneann na sé cinn déag seo an chuma atá ar ls, git agus creat leide.",
  "plan.revision": "molta {at}",
  "plan.proposedBy.fallback": "An gníomhaire",
  "plan.save": "Sábháil sa chomhad",
  "plan.save.busy": "Á shábháil…",
  "plan.save.why": "Scríobh é seo ar ais chuig {path}, in áit a scríobh an gníomhaire",
  "plan.save.unchanged": "Níor athraíodh rud ar bith fós",
  "plan.save.done": "Sábháladh an plean chuig {path}.",
  "plan.save.matches": "Meaitseálann an comhad an plean seo.",
  "plan.save.notYet": "Níl an plean seo sa chomhad fós.",
  "plan.rendered": "Léigh é rindreáilte",
  "plan.rendered.why": "Léigh é leagtha amach, in amharc markdown Tervin",
  "plan.pane": "An pána ina ritheann sé",
  "plan.pane.why":
    "Taispeáin an pána ina bhfuil an Thread seo ag obair, agus tairg bealach ar ais anseo. Taifeadann Tervin an pána in aghaidh an Thread agus ní in aghaidh na céime, mar sin is é seo pána an phlean ar fad seachas pána céime amháin.",
  "plan.takeSteps":
    "{n, plural, one {Tóg amach an # chéim atá aige} two {Tóg amach an # chéim atá aige} few {Tóg amach na # chéim atá aige} many {Tóg amach na # gcéim atá aige} other {Tóg amach na # céim atá aige}}",
  "plan.takeSteps.why":
    "{n, plural, one {Déan céim den # mhír uimhrithe} two {Déan céimeanna den # mhír uimhrithe} few {Déan céimeanna de na # mhír uimhrithe} many {Déan céimeanna de na # mír uimhrithe} other {Déan céimeanna de na # mír uimhrithe}} is féidir leat a athordú agus a scipeáil. Déantar do leagan athbhreithnithe díobh, ní plean an ghníomhaire.",
  "plan.backToDocument": "Cuir an doiciméad in eagar",
  "plan.backToDocument.why": "Téigh ar ais chuig an bplean mar dhoiciméad, le gach athordú ann cheana",
  "plan.onDisk": "Ar an diosca ag",
  "plan.document.note":
    "Doiciméad seachas liosta céimeanna: níl rud ar bith anseo le hathordú ná le scipeáil, agus tá an markdown thíos mar a scríobh an gníomhaire é.",
  "plan.document.asWritten": "Mar a scríobh an gníomhaire é",
  "plan.document.asStands": "An plean mar atá sé",
  "plan.steps.label": "Céimeanna",
  "plan.state.observedSuffix": " · breathnaithe",
  "plan.step.skipped": "scipeáilte",
  "plan.step.included": "san áireamh",
  "plan.step.skip": "Scipeáil",
  "plan.step.include": "Cuir san áireamh",
  "plan.dragHint": "Tarraing céim chun athordú.",
  "plan.refused.staysOnRecord": "agus fanann sé ar an taifead",
  "plan.guidance.ended":
    "Tá deireadh leis an Thread seo, mar sin ní féidir rud ar bith a sheoladh ar ais chuige. Is féidir an plean a rith fós: cuir in eagar anseo é agus tosaigh Thread nua.",
  "plan.guidance.waiting.document":
    "Tá an gníomhaire ag feitheamh. Faomh é, nó cuir an plean thuas in eagar agus seol an leagan athbhreithnithe ar ais.",
  "plan.guidance.waiting.steps":
    "Tá an gníomhaire ag feitheamh. Faomh, athbhreithnigh na céimeanna, nó aistrigh ó cheanntásc an Thread.",
  "plan.guidance.working":
    "Tá an gníomhaire bogtha ar aghaidh ón bplean seo agus tá sé ag obair. Níl rud ar bith le faomhadh.",
  "plan.guidance.idle.document":
    "Tá an gníomhaire stoptha agus níl geata ar rud ar bith anseo. Cuir an plean thuas in eagar agus seol an leagan athbhreithnithe ar ais mar leid.",
  "plan.guidance.idle.steps":
    "Tá an gníomhaire stoptha agus níl geata ar rud ar bith anseo. Má athbhreithníonn tú na céimeanna seoltar ar ais mar leid iad.",
  "plan.sending": "Á sheoladh…",
  "plan.approve": "Faomh agus lean ar aghaidh",
  "plan.approve.why": "Abair leis an ngníomhaire dul ar aghaidh leis an bplean seo",
  "plan.approve.notWaiting": "Níl an gníomhaire ag feitheamh ar chinneadh faoi láthair",
  "plan.sendRevision": "Seol an plean athbhreithnithe",
  "plan.sendRevision.why": "Seol an plean athordaithe ar ais chuig an ngníomhaire",
  "plan.sendRevision.nothingEdited": "Athordaigh, cuir in eagar nó scipeáil céim ar dtús",
  "plan.newThread": "Rith i Thread nua é",
  "plan.newThread.why":
    "Cuir an plean seo sa bhosca teachtaireachta mar leid Thread nua. Ní sheoltar rud ar bith go dtí go mbrúnn tú Seol.",
  "plan.newThread.done":
    "Tá an plean sa bhosca teachtaireachta, a thosaíonn Thread nua anois. Níor seoladh rud ar bith fós.",
  "tasks.title": "Tiomnaithe sa stór seo",
  "tasks.couldNotRead": "Níorbh fhéidir a léamh",
  "tasks.sequences.dir": ".tervin/workflows/",
  "tasks.sequences.reading": "Ag léamh .tervin/…",
  "tasks.notice.noPane": "Níl pána le seicheamh a rith ann.",
  "tasks.state.runsNothing": "liostaithe, ní ritheann rud ar bith",
  "tasks.state.consented": "toilithe",
  "tasks.state.stale": "as dáta, athraíodh na bearta",
  "tasks.state.notEnabled": "liostaithe, gan chumasú",
  "tasks.notEnabled.stale":
    "D'athraigh .tervin/ an tionscadail seo ó cumasaíodh é, mar sin ní féidir rud ar bith ann a thosú go dtí go léitear arís é.",
  "tasks.notEnabled.unasked":
    "Níl .tervin/ an tionscadail seo cumasaithe, mar sin ní féidir rud ar bith ann a thosú go dtí go léitear na línte orduithe.",
  "tasks.openDirectory": "Oscail Comhadlann an tionscadail",
  "tasks.openInWorkflows": "Oscail i Sreafaí oibre é",
  "tasks.fillInWorkflows": "Líon i Sreafaí oibre iad",
  "tasks.run": "Rith",
  "tasks.cancel": "Cealaigh",
  "tasks.unused.keys":
    "{keys} {n, plural, one {is eochair é nach ngníomhaíonn an leagan seo air} two {is eochracha iad nach ngníomhaíonn an leagan seo orthu} few {is eochracha iad nach ngníomhaíonn an leagan seo orthu} many {is eochracha iad nach ngníomhaíonn an leagan seo orthu} other {is eochracha iad nach ngníomhaíonn an leagan seo orthu}}",
  "tasks.unused.arguments":
    "{names} {n, plural, one {fógraithe} two {fógraithe} few {fógraithe} many {fógraithe} other {fógraithe}} agus gan úsáid ag aon ordú",
  "tasks.unused.adoptedByNothing": ". Léite agus liostaithe, agus níor ghlac rud ar bith leis.",
  "tasks.detail.reading": "Ag léamh na n-orduithe a chuirfeadh an seicheamh seo isteach…",
  "tasks.detail.unfilled":
    "{names}: {n, plural, one {níl luach ná réamhshocrú fógraithe aige} two {níl luach ná réamhshocrú fógraithe acu} few {níl luach ná réamhshocrú fógraithe acu} many {níl luach ná réamhshocrú fógraithe acu} other {níl luach ná réamhshocrú fógraithe acu}}, mar sin ní féidir an seicheamh seo a thosú ón áit seo.",
  "tasks.step.notClassified": "gan rangú",
  "tasks.run.inFlight": "Níor chríochnaigh “{name}”.",
  "tasks.run.unfilled": "Tá luachanna gan réamhshocrú sa seicheamh seo.",
  "tasks.run.unread": "Níor léadh na horduithe a chuirfeadh an seicheamh seo isteach.",
  "tasks.run.unobserved": "Ní féidir leis an bpána seo a thuairisciú cad a rinne céim.",
  "tasks.consent.noCommandLine":
    "Níl líne ordaithe sa chomhad seo: níl rud ar bith le rith, ná le toiliú leis.",
  "tasks.consent.stale":
    "D'athraigh .tervin/ an tionscadail seo tar éis duit toiliú. Léigh na línte nua agus toiligh arís: Oscail Comhadlann an tionscadail, thuas.",
  "tasks.consent.unasked":
    "Níor cumasaíodh .tervin/ an tionscadail seo, mar sin ní féidir rud ar bith anseo a thosú. Oscail Comhadlann an tionscadail, thuas.",
  "tasks.consent.notRead":
    "Is línte an chomhaid féin iad na línte thuas. Níor léadh a gcuirfeadh an seicheamh seo isteach, mar sin ní thairgtear Rith.",
  "tasks.consent.inFlight": "Ní chuirfear rud ar bith isteach fad atá “{name}” fós ar siúl.",
  "tasks.consent.hole":
    "Fágtar luach gan réamhshocrú san ordú mar pholl, mar sin ní féidir an seicheamh seo a thosú ón áit seo.",
  "tasks.consent.unreadable":
    "Níorbh fhéidir na línte a chuirfeadh an seicheamh seo isteach a léamh, mar sin ní féidir rud ar bith a thosú uaidh. Is línte an chomhaid féin iad na línte thuas.",
  "tasks.consent.reading":
    "Tá na horduithe á léamh. Ní féidir rud ar bith a thosú sula mbíonn siad ar an scáileán.",
  "tasks.consent.unobserved":
    "Stopann seicheamh ag an gcéad chéim nach n-éiríonn léi, agus ní féidir leis an bpána faoi fhócas a thuairisciú cad a rinne céim, mar sin ní chuirtear rud ar bith isteach ann.",
  "tasks.consent.ready":
    "Is iad seo línte an chomhaid féin, poill san áireamh. Cuirtear gach ceann faoi bhráid Tervin Rules, clóscríobhtar ag leid an phána faoi fhócas é agus seoltar é, agus stopann an rith ag an gcéad chéim nach n-éiríonn léi.",
  "tasks.triggers.reading": "Ag léamh do thruicear…",
  "tasks.triggers.inForce": "{n} i bhfeidhm",
  "tasks.trigger.fromProject": "ó .tervin/",
  "tasks.trigger.fromProject.why":
    "Tiomnaithe i .tervin/triggers.toml an tionscadail seo. Léann Tervin an chomhadlann sin agus ní scríobhann sé riamh í, mar sin ní féidir an ceann seo a chur in eagar anseo ná i Socruithe.",
  "tasks.trigger.neverMatched": "Níor mheaitseáil sé ó osclaíodh an fhuinneog seo",
  "tasks.trigger.lastMatched": "Meaitseáilte go deireanach {at}",
  "tasks.background.count": "{n} an seisiún seo",
  "tasks.background.running": "{n} ag rith",
  "tasks.reindex.why": "Cuireann sé in áit an innéacs a léann comhlánú @path agus cuardach comhad.",
  "tasks.reindex.failed": "Níorbh fhéidir innéacs na gcomhad a atógáil: {error}",
  "impact.dependents":
    "{n, plural, one {Tá # áit ag brath} two {Tá # áit ag brath} few {Tá # áit ag brath} many {Tá # n-áit ag brath} other {Tá # áit ag brath}} ar {what}, laistigh de thrí chéim.",
  "impact.dependents.atLeast":
    "Ar a laghad, {n, plural, one {tá # áit ag brath} two {tá # áit ag brath} few {tá # áit ag brath} many {tá # n-áit ag brath} other {tá # áit ag brath}} ar {what}.",
  "impact.dependents.inferred":
    "{n, plural, one {D'fhéadfadh # áit} two {D'fhéadfadh # áit} few {D'fhéadfadh # áit} many {D'fhéadfadh # n-áit} other {D'fhéadfadh # áit}} a bheith ag brath ar {what}, cuid acu aimsithe de réir meaitseáil ainm.",
  "impact.dependents.none": "Ní bhfuair sé rud ar bith atá ag brath ar {what}.",
  "impact.tests":
    "{n, plural, one {Ritheann # tástáil} two {Ritheann # thástáil} few {Ritheann # thástáil} many {Ritheann # dtástáil} other {Ritheann # tástáil}} é.",
  "impact.tests.atLeast":
    "Ar a laghad, {n, plural, one {ritheann # tástáil} two {ritheann # thástáil} few {ritheann # thástáil} many {ritheann # dtástáil} other {ritheann # tástáil}} é.",
  "impact.tests.inferred":
    "{n, plural, one {D'fhéadfadh # tástáil} two {D'fhéadfadh # thástáil} few {D'fhéadfadh # thástáil} many {D'fhéadfadh # dtástáil} other {D'fhéadfadh # tástáil}} é a rith, cuid acu aimsithe de réir meaitseáil ainm.",
  "impact.tests.none": "Ní bhfuair sé tástáil ar bith a ritheann é.",
  "impact.what.file": "an comhad seo",
  "impact.what.one": "{name}",
  "impact.what.more": "{name} agus {n} eile",
  "impact.read.none_seen": "Proofmesh, ag léamh tiomantas {commit}:",
  "impact.read.other_file":
    "Léigh Proofmesh, ag léamh tiomantas {commit}, leagan eile den chomhad seo seachas an ceann atá á chur in eagar:",
  "impact.read.not_compared":
    "Proofmesh, ag léamh tiomantas {commit}; níorbh fhéidir le Tervin a insint ar léigh sé an comhad seo mar atá sé á chur in eagar:",
  "impact.list.dependents": "Ag brath air",
  "thread.event.claim": "seiceáil Proofmesh an ghníomhaire: {verdict}",
  "recipe.read": "Léigh an t-oideas",
  "recipe.reading": "Ag léamh an oidis ó do Proofmesh…",
  "recipe.lead":
    "D'ullmhaigh an gníomhaire é seo do Proofmesh le rith uair amháin, i gcóip de chomhaid snapshot. Ceanglaíonn faomhadh é ar fad:",
  "recipe.expires": "Coinníonn Proofmesh é go dtí {at}.",
  "recipe.state": "Deir Proofmesh go bhfuil an t-oideas seo {state}, mar sin ní féidir é a fhaomhadh anseo.",
  "recipe.run": "Faomh agus rith",
  "recipe.running": "Á fhaomhadh agus á rith…",
  "recipe.asYou":
    "Is leatsa an dá ordú: fiafraítear de Tervin Rules faoi gach ceann, agus is ró de do chuid sa Ledger gach ceann.",
  "recipe.unsandboxed":
    "Ritheann Tervin é gan coimeádán: ní chuireann Proofmesh teorainn ansin ach lena am agus lena aschur. Ritheann an t-ordú mar ghnáthphróiseas ar an Mac seo, le do chomhaid agus do líonra, is cuma cad a deir an ceangal.",
  "review.deletion.used":
    "Proofmesh, ag léamh tiomantas {commit}: {n, plural, one {úsáideann # áit} two {úsáideann # áit} few {úsáideann # áit} many {úsáideann # n-áit} other {úsáideann # áit}} {name}, a scriosann sé seo:",
  "review.deletion.used_unnamed":
    "Proofmesh, ag léamh tiomantas {commit}: úsáideann rud éigin {name}, a scriosann sé seo, cé nach n-ainmníonn sé áit ar bith: {why}",
  "review.deletion.unused":
    "Proofmesh, ag léamh tiomantas {commit}: ní úsáideann rud ar bith a fheiceann sé {name}, a scriosann sé seo.",
  "review.deletion.unknown":
    "Proofmesh, ag léamh tiomantas {commit}, níorbh fhéidir a insint an úsáideann rud ar bith {name}, a scriosann sé seo.",
  "impact.list.tests": "Tástálacha a ritheann é",
  "impact.list.more": "agus {n} eile",
  "impact.list.inferred": "(de réir meaitseáil ainm)",
  "impact.list.limits": "A ndeir sé nach féidir leis a fheiceáil",
  "impact.mainCheckout":
    "Léann Proofmesh príomhchóip oibre an tionscadail, ní worktree gníomhaire riamh, agus d'fhéadfadh sé athruithe nár thiomnaigh aon duine a bheith léite aige; níor cuireadh i gcomparáid ach an comhad seo. Ní athraíonn sé rud ar bith a chinneann Tervin Rules.",
  "unknot.map": "de réir unknot {version} ag {commit}",
  "unknot.noCommit": "tiomantas anaithnid",
  "unknot.stale": "as dáta: léarscáil ag {mapped}, HEAD ag {head}; athnuann `unknot map` í",
  "unknot.reaches": "Sroicheann, de réir léarscáil Unknot",
  "unknot.reading": "ag léamh léarscáil Unknot",
  "unknot.outside": "Níl nód ag léarscáil Unknot ag an gconair seo.",
  "unknot.importer": "iompórtáilte ag {id}",
  "unknot.importers": "iompórtáilte ag {n} modúl",
  "unknot.hub": "rang mol {rank} as an {listed} is airde de réir fan-in {edge_type}",
  "unknot.cut": "{n} taispeánta, gearrtha ag uasteorainn Unknot",
  "unknot.confidence": "muinín {value}",
  "unknot.mcp":
    "laistigh de run Unknot, diúltaíonn crúcaí Unknot d'fhreastalaithe MCP lasmuigh de mcp.allowed_servers Unknot",
  "unknot.verdict":
    "Is faomhadh ar leith é faomhadh athraithe Unknot: `unknot approve {slice} --role <role> --as <you>` i bpána a gclóscríobhann tú ann; tá an slice seo {state} de réir unknot",
  "unknot.override": "Faomh in ainneoin Unknot",
  "unknot.bundle.ledger": "Taifeadann an chéad léamh tuairisc Unknot sa ledger.",
  "unknot.bundle.read": "Léigh beart cruthúnais Unknot",
  "unknot.bundle.title": "Beart cruthúnais Unknot",
  "unknot.bundle.broker": "fíoraithe ag bróicéir Unknot",
  "unknot.bundle.human": "duine",
  "unknot.bundle.diff": "diff.patch",
  "unknot.bundle.uncertainties": "uncertainties.md",
  "unknot.bundle.recovery": "recovery.md",
  "unknot.architecture": "Ailtireacht, de réir Unknot",
  "unknot.hubs": "Moil de réir fan-in {type}",
  "unknot.cycleLink": " → ",
  "unknot.cycles": "Timthriallta",
  "unknot.cycleCut": "Ghiorraigh Unknot an liosta timthriallta seo.",
  "unknot.none": "Níor tuairiscíodh ceann ar bith",
  "unknot.diagnose": "Rith unknot diagnose (taifeadann sé run i .unknot/)",
  "unknot.ran": "Diagnóis dheireanach ag {time}",
  "unknot.finding": "{id} · {kind} · {risk} · tosaíocht {priority}, {source}",
  "unknot.unknown": "anaithnid",
  "unknot.explain": "Mínigh",
  "unknot.noAnswer": "ní féidir freagairt",
  "unknot.alternatives": "Roghanna eile",
  "unknot.accept": "unknot accept {id} --rationale \"\"",
  "unknot.fill": "Líon pána le {command}",
  "unknot.slice": "{state} de réir unknot",
  "unknot.campaign": "Plean ó fheachtas Unknot",
  "unknot.campaigns": "Feachtais",
  "unknot.write": "Scríobh an comhad Spec",
  "unknot.file":
    "Cláraigh {n, plural, one {an # Task molta} two {an # Task molta} few {na # Task molta} many {na # Task molta} other {na # Task molta}}",
  "unknot.filed": "Plean cláraithe",
  "unknot.replayed": "Cláraíodh an plean seo cheana. Tá a chuid Task ar an Board.",
  "unknot.created":
    "{n, plural, one {Cláraíodh # Task} two {Cláraíodh # Task} few {Cláraíodh # Task} many {Cláraíodh # Task} other {Cláraíodh # Task}} ar an Board.",
  "unknot.diagnosing": "Ag rith unknot diagnose agus ag taifeadadh run i .unknot/…",
  "unknot.bundle.reading": "Ag léamh beart cruthúnais Unknot…",
  "unknot.specs.loading": "Ag léamh comhaid Spec an tionscadail…",
  "unknot.specs.busy": "Ag feitheamh go gcríochnóidh an oibríocht Spec reatha.",
  "approvalCard.heading": "Tá an gníomhaire ag feitheamh le faomhadh",
  "approvalCard.headingObserved": "Gníomh gníomhaire breathnaithe",
  "approvalCard.stages": "Conas a scoilt {agent} an t-ordú",
  "approvalCard.stage.incomplete": "(ní hé an t-iomlán é)",
  "approvalCard.stage.resolution": "Marcálann {agent} é:",
  "approvalCard.stage.prefix": "Molann {agent} ceadú i gcónaí:",
  "approvalCard.stage.noRule": ". Ní scríobhann Tervin riail ar bith den sórt.",
  "approvalCard.waited": "{agent} · ag feitheamh {age}",
  "approvalCard.age.now": "faoi 1 nóim",
  "approvalCard.age.minutes": "{n} nóim",
  "approvalCard.age.hours": "{n} u",
  "approvalCard.command": "Ordú atá {agent} ag iarraidh a rith",
  "approvalCard.commandObserved": "Ordú a rith {agent}",
  "approvalCard.why": "Cén fáth ar cuireadh bratach air seo",
  "approvalCard.rule": "Meaitseálann sé do riail {rule}.",
  "approvalCard.where": "Cá háit",
  "approvalCard.host": "Ar {host}",
  "approvalCard.more": "Tuilleadh freagraí",
  "approvalCard.position": "Iarratas {n} as {total} sa phána seo",
  "approvalCard.recorded": "Taifeadtar do fhreagra i Stair.",
  "approvalCard.paused": "Tá {agent} ar sos go dtí go bhfreagraíonn tú.",
  "tokenLimit.title": "Teorainn token",
  "tokenLimit.field": "Token",
  "tokenLimit.hint":
    "Ag an líon token seo cuireann gníomhaire an Task sos air féin agus fiafraíonn sé díot. Comhairtear gach token a thuairiscíonn a runtime, na cinn sa taisce san áireamh, agus ní stoptar riamh gníomhaire nach dtuairiscíonn ceann ar bith. Fág folamh é chun gan teorainn a bheith ann.",
  "tokenLimit.notANumber": "Slánuimhir os cionn náid, amhail 50,000.",
  "tokenLimit.save": "Sábháil",
  "tokenLimit.raise": "Ardaigh an teorainn",
  "tokenLimit.raise.above": "Socraigh os cionn na {used} atá úsáidte cheana.",
  "tokenLimit.stop": "Stop an gníomhaire",
  "tokenLimit.stop.reason": "Stoptha ag teorainn token a Task.",
  "tokenLimit.card": "{used} as {limit} token úsáidte",
  "tokenLimit.card.none": "Teorainn {limit} token, níor tuairiscíodh ceann",
  "approvalCard.keysHeld": "Coinnítear clóscríobh sa phána seo go dtí go bhfreagraíonn tú.",
  "paneHead.split": "Scoilt an pána",
  "paneHead.close": "Dún an pána",
  "paneHead.broadcast": "Craol",
  "paneHead.broadcast.why":
    "Téann eochairbhrúnna a chlóscríobhtar i bpána ball chuig gach ball. Ní ball é pána a fágadh ar lár nuair a cuireadh ar siúl é, ná ceann a osclaíodh ó shin, ná pána i gcluaisín eile mura gcuir tú leis é.",
  "paneHead.keyPrefix": "{chord} ar feitheamh",
  "paneHead.keyPrefix.why":
    "Tosaíonn {chord} seicheamh eochracha. Cealaíonn Escape é. Téann eochair nach cuid de cheann í chuig an bpána, i ndiaidh na n-eochracha a coinníodh anseo.",
  "paneHead.focused": "faoi fhócas",
  "paneHead.zoomed": "Súmáilte · {n} i bhfolach",
  "paneHead.zoomed.waiting": "{n} ag feitheamh",
  "paneHead.zoomed.why":
    "Líonann an pána seo a chluaisín. {n, plural, one {Tá an pána eile i bhfolach agus ag rith fós} two {Tá na # phána eile i bhfolach agus ag rith fós} few {Tá na # phána eile i bhfolach agus ag rith fós} many {Tá na # bpána eile i bhfolach agus ag rith fós} other {Tá na # pána eile i bhfolach agus ag rith fós}}; taispeánann Súmáil an pána arís iad.",
  "paneHead.rename": "Déchliceáil chun an pána seo a athainmniú.",
  "paneHead.runsIn.python": "py {name}",
  "paneHead.runsIn.python.why":
    "An timpeallacht Python a thuairiscigh blaosc an phána seo ag a leid dheireanach.",
  "paneHead.runsIn.node": "node {name}",
  "paneHead.runsIn.node.why":
    "An leagan i bhfillteán an node a thosódh blaosc an phána seo. Níor rith Tervin é.",
  "paneHead.runsIn.kube": "k8s {name}",
  "paneHead.runsIn.kube.why":
    "An comhthéacs reatha sa chomhad a thugann blaosc an phána seo do kubectl, léite ag an leid dheireanach in aon phána. Feictear athrú a rinneadh lasmuigh de Tervin ag an gcéad cheann eile, agus sáraíonn --context ar ordú é.",
  "paneHead.runsIn.none":
    "Níor thuairiscigh blaosc an phána faoi fhócas timpeallacht Python, leagan Node is féidir le Tervin a léamh ná comhthéacs Kubernetes ar bith.",
  "paneHead.branchOutside":
    "Ní tharraingítear brainse: tá an chomhadlann seo lasmuigh den tionscadal oscailte, agus ní léann Tervin git ach laistigh de.",
  "glyph.running": "Ag rith",
  "glyph.waitingApproval": "Ag feitheamh le faomhadh",
  "glyph.waitingAnswer": "Ag feitheamh le freagra",
  "glyph.observed": "Breathnaithe",
  "glyph.queued": "Sa scuaine",
  "glyph.merging": "Á chumasc",
  "glyph.finished": "Críochnaithe",
  "glyph.failed": "Theip air",
  "glyph.stopped": "Stoptha",
  "glyph.exit": "scoir {code}",
  "glyph.done": "Déanta",
  "glyph.cancelled": "Cealaithe",
  "glyph.notReviewed": "Gan athbhreithniú",
  "glyph.accepted": "Glactha",
  "glyph.found": "Aimsithe",
  "glyph.notFound": "Gan aimsiú",
  "glyph.couldNotCheck": "Níorbh fhéidir a sheiceáil",
  "card.feed": "Orduithe críochnaithe",
  "card.copy": "Cóipeáil an t-aschur",
  "card.checkpoint.title":
    "Seicphointe {sha}, tógtha díreach tar éis don ordú seo críochnú: an chóip seo den stór mar a bhí sí ansin. Osclaíonn sé i Review é, áit ar féidir é a aischur.",
  "card.copied": "Cóipeáladh aschur {command}",
  "card.copiedCommands":
    "{n, plural, one {Cóipeáladh # ordú} two {Cóipeáladh # ordú} few {Cóipeáladh # ordú} many {Cóipeáladh # n-ordú} other {Cóipeáladh # ordú}}",
  "card.copiedOutputs": "Cóipeáladh aschur {n} ordú",
  "card.copiedBoth":
    "{n, plural, one {Cóipeáladh # ordú agus a aschur} two {Cóipeáladh # ordú agus a n-aschur} few {Cóipeáladh # ordú agus a n-aschur} many {Cóipeáladh # n-ordú agus a n-aschur} other {Cóipeáladh # ordú agus a n-aschur}}",
  "card.copyEmpty": "Níl aschur le cóipeáil, mar sin níor cóipeáladh rud ar bith.",
  "card.copyRefused": "Dhiúltaigh an ghearrthaisce don téacs, mar sin níor cóipeáladh rud ar bith.",
  "card.menu": "Gníomhartha do {command}",
  "card.menu.footer":
    "Clóscríobhann Cuir ar ais an t-ordú ag leid an phána seo. Ní sheoltar aon Return leis; tá feidhm ag ceangail eochracha do bhlaoisce.",
  "card.menu.copyCommand": "Cóipeáil an t-ordú",
  "card.menu.copyBoth": "Cóipeáil an t-ordú agus an t-aschur",
  "card.menu.bookmark": "Cuir leabharmharc leis",
  "card.menu.unbookmark": "Bain an leabharmharc",
  "card.menu.put": "Cuir ar ais ag an leid",
  "card.menu.putSudo": "Cuir ar ais le sudo",
  "card.menu.find": "Aimsigh san aschur seo",
  "card.menu.filter": "Taispeáin línte meaitseála amháin",
  "card.filter.name": "Cuardaigh aschur {command}",
  "card.filter.query": "Téacs le haimsiú",
  "card.filter.regex": "Slonn ionadaíochta",
  "card.filter.case": "Meaitseáil cás",
  "card.filter.invert": "Inbhéartaigh",
  "card.filter.invert.name": "Línte nach meaitseálann",
  "card.filter.only": "Meaitseálacha amháin",
  "card.filter.context": "Línte timpeall",
  "card.filter.prev": "An líne mheaitseála roimhe",
  "card.filter.next": "An chéad líne mheaitseála eile",
  "card.filter.clear": "Glan",
  "card.filter.reading": "Ag léamh an aschuir stóráilte",
  "card.filter.searching": "Ag cuardach",
  "card.filter.invalid": "Ní slonn ionadaíochta iomlán é fós",
  "card.filter.aside": "Taispeántar gach líne fad atá aimsiú an phána féin ar an ordú seo.",
  "card.filter.stopped": "Rith an patrún seo ar feadh 2 shoicind agus stopadh é. Taispeántar gach líne.",
  "card.filter.failed": "Níorbh fhéidir an t-aschur a chuardach: {detail}",
  "card.filter.count":
    "{n, plural, one {meaitseálann # líne} two {meaitseálann # líne} few {meaitseálann # líne} many {meaitseálann # líne} other {meaitseálann # líne}} as {total}, {hidden} i bhfolach",
  "card.filter.at": "Meaitseáil {at}:",
  "card.filter.unread":
    "{n, plural, one {Níor léadh an chéad líne} two {Níor léadh an chéad # líne} few {Níor léadh na chéad # líne} many {Níor léadh na chéad # líne} other {Níor léadh na chéad # líne}}, mar sin níor comhaireadh.",
  "card.filter.more":
    "{n, plural, one {Taispeáin # líne mheaitseála eile} two {Taispeáin # líne mheaitseála eile} few {Taispeáin # líne mheaitseála eile} many {Taispeáin # líne meaitseála eile} other {Taispeáin # líne meaitseála eile}}",
  "card.filter.window":
    "Tarraingítear línte {from} go {to} as {total}. Céimnigh chuig meaitseáil chun na cinn eile a fheiceáil.",
  "card.menu.save": "Sábháil i gcomhad…",
  "card.menu.agent": "Ceangail le leid gníomhaire",
  "card.menu.select": "Roghnaigh",
  "card.menu.deselect": "Bain den roghnúchán",
  "card.bookmarked": "Leabharmharcáilte",
  "card.selected": "Roghnaithe",
  "card.selection":
    "{n, plural, one {# ordú roghnaithe} two {# ordú roghnaithe} few {# ordú roghnaithe} many {# n-ordú roghnaithe} other {# ordú roghnaithe}}",
  "card.selection.commands": "Cóipeáil na horduithe",
  "card.selection.outputs": "Cóipeáil na haschuir",
  "card.selection.both": "Cóipeáil an dá rud",
  "card.selection.clear": "Glan an roghnúchán",
  "card.put.running":
    "Tá ordú ag rith sa phána seo, mar sin níl aon leid ann ar féidir é a chur aici. Níor clóscríobhadh rud ar bith.",
  "card.put.noShell":
    "Níl blaosc sa phána seo ar féidir leis an bhfuinneog seo a shroichint, mar sin níor clóscríobhadh rud ar bith.",
  "card.saved": "Scríobhadh {bytes} beart chuig {path}.",
  "app.notice.noEarlierBookmark":
    "Níl aon ordú leabharmharcáilte níos luaithe sa phána seo. Liostaíonn Stair gach leabharmharc.",
  "app.notice.noLaterBookmark": "Níl aon ordú leabharmharcáilte níos déanaí sa phána seo.",
  "card.copyFailed":
    "Níorbh fhéidir aschur stóráilte {command} a léamh, mar sin níor cóipeáladh rud ar bith: {detail}",
  "card.fold.more":
    "{n, plural, one {Taispeáin # líne eile} two {Taispeáin # líne eile} few {Taispeáin # líne eile} many {Taispeáin # líne eile} other {Taispeáin # líne eile}}",
  "card.fold.full": "Taispeáin an t-aschur iomlán ({size})",
  "card.fold.fewer": "Taispeáin níos lú línte",
  "card.fold.showing": "Ag taispeáint na {shown} líne dheireanacha as {total}",
  "card.fold.showingLast": "Ag taispeáint na {shown} líne dheireanacha",
  "card.earlier":
    "{n, plural, one {Taispeáin # líne níos luaithe} two {Taispeáin línte níos luaithe, # thuas} few {Taispeáin línte níos luaithe, # thuas} many {Taispeáin línte níos luaithe, # thuas} other {Taispeáin línte níos luaithe, # thuas}}",
  "card.stored.failed":
    "Níorbh fhéidir an t-aschur stóráilte a léamh, mar sin is é seo a bhí ar an scáileán: {detail}",
  "card.stored.aboveFailed":
    "{n, plural, one {Níorbh fhéidir # líne} two {Níorbh fhéidir # líne} few {Níorbh fhéidir # líne} many {Níorbh fhéidir # líne} other {Níorbh fhéidir # líne}} thuas a léamh ón aschur stóráilte: {detail}",
  "card.ended": "Críochnaithe, níor tuairiscíodh stádas fós",
  "card.stillRunning": "Ag rith fós",
  "card.interrupted": "Idirbhriste",
  "card.unknown": "Níor tuairiscíodh stádas scoir",
  "card.unrecorded": "Níor shroich aon taifead den ordú seo an fhuinneog. Tarraingthe ón scáileán.",
  "card.trimmed":
    "Bhí a chéad línte imithe as an scrollback sula ndearnadh an cárta seo. Tá an t-aschur stóráilte i Stair.",
  "card.source.replay": "Aschur a d'athsheinn maoirseoir na bpánaí",
  "card.source.restore": "Aischurtha ón seisiún deireanach",
  "card.source.before": "Clóbhuailte roimh an gcéad leid",
  "card.source.unpaired": "Aschur nach le haon ordú a ghabh Tervin",
  "card.agent.ran": "Rith {agent} é seo",
  "card.agent.someone": "An gníomhaire",
  "card.agent.excerpt": "Mar a thuairiscigh an gníomhaire é. D'fhéadfadh sé a bheith neamhiomlán.",
  "card.group": "Orduithe a rith {agent} sa phána seo, lasmuigh d'ordú a ghabh Tervin",
  "typedCompletions.name": "Comhlánuithe don fhocal atá á chlóscríobh",
  "typedCompletions.keys": "↓ chun roghnú, esc chun dúnadh",
  "typedCompletions.keysMarked": "clóscríobhann ↵ é gan Return, esc chun dúnadh",
  "typedCompletions.count": "{count} ar fad",
  "typedCompletions.quoting": "teastaíonn comharthaí athfhriotail ó {count} eile",
  "describe.noPrompt":
    "Ní fheiceann Tervin leid sa phána faoi fhócas: d'fhéadfadh clár a bheith ag léamh ansin, nó ní deir a bhlaosc cá bhfuil a leid. Ní chlóscríobhann Tervin an líne ansin. Cóipeáil í ina ionad.",
  "describe.fullScreen":
    "Tá clár lánscáileáin ag úsáid an phána faoi fhócas agus léifeadh sé an líne mar a eochracha féin, mar sin ní chlóscríobhann Tervin ansin í. Cóipeáil í ina ionad.",
  "describe.password":
    "Tá an pána faoi fhócas ag léamh ionchur nach macallaíonn sé, amhail focal faire, mar sin ní chlóscríobhann Tervin ansin. Cóipeáil an líne ina ionad.",
  "describe.taken": "Níl an pána faoi fhócas ag leid a thuilleadh, mar sin níor clóscríobhadh rud ar bith.",
  "describe.copy": "Cóipeáil",
  "describe.copied": "Cóipeáladh an líne.",
  "describe.notCopied": "Níorbh fhéidir an líne a chóipeáil.",
  "aliasOffer.row": "is ailias é do {expansion}",
  "aliasOffer.sentence": "Is ailias é {name} do",
  "aliasOffer.type": "Cuir sa líne é",
  "aliasOffer.gone":
    "Níl an líne ná an t-ailias mar a taispeánadh a thuilleadh, mar sin níor athraíodh rud ar bith.",
  "optionHelp.name": "Roghanna ar an líne seo",
  "optionHelp.source": "I bhfocail {program} --help",
  "optionHelp.unsaid":
    "Ní insíonn blaosc an phána seo a feidhmeanna agus a hailiasanna, mar sin ní fheictear ceann a dhéantar anseo faoin ainm sin.",
  "optionHelp.none": "ní bhfuarthas cabhair",
  "optionHelp.noneFor": "Ní bhfuarthas cabhair do {options}.",
  "optionHelp.off":
    "Ní léann Tervin cabhair chláir féin ach agus an lasc --help ar siúl i Socruithe, Comhtháthú blaoisce.",
  "optionHelp.notRun":
    "Níor ritheadh aon chlár: ní ritheann Tervin --help ach d'ainm ar do PATH nach gcomhlánaíonn do bhlaosc a roghanna.",
  "optionHelp.rest": "Ní léitear a bhfuil tar éis comhartha athfhriotail nó oibreora.",
  "completionMenu.filter": "Scag comhlánuithe",
  "completionMenu.noMatch":
    "Ní mheaitseálann aon cheann de na {count} comhlánú an méid a chlóscríobh tú anseo.",
  "completionMenu.tab": "Fágann Tab arís faoi do bhlaosc é.",
  "card.correction": "An é seo a bhí i gceist agat",
  "card.correction.title":
    "Clóscríobhann sé seo ag an leid. Ní sheoltar aon Return leis; tá feidhm ag ceangail eochracha do bhlaoisce.",
  "card.correction.busy":
    "Tá téacs ag an leid seo cheana, nó tá ordú ag rith, mar sin níor clóscríobhadh rud ar bith. Glan an líne agus brúigh arís é.",
  "card.evicted":
    "{n, plural, one {Tá # ordú níos sine} two {Tá # ordú níos sine} few {Tá # ordú níos sine} many {Tá # n-ordú níos sine} other {Tá # ordú níos sine}} i Stair",
  "paneHead.agentCommands":
    "{n, plural, one {# ordú ag rith} two {# ordú ag rith} few {# ordú ag rith} many {# n-ordú ag rith} other {# ordú ag rith}}",
  "decisions.gate.enforced_allow": "Ceadaithe",
  "decisions.gate.enforced_deny": "Diúltaithe",
  "decisions.gate.enforced_unanswered": "Gan freagra",
  "decisions.gate.observed": "Breathnaithe",
  "decisions.gate.ungated": "Níor fiafraíodh",
  "decisions.gate.unreadable": "Doléite",
  "glyph.connected": "Ceangailte",
  "glyph.ownedHere": "I seilbh na fuinneoige seo",
  "glyph.lost": "Caillte",
  "glyph.unreachable": "Dosroichte",
  "launchpad.title": "Launchpad",
  "launchpad.where":
    "Liostaíonn Launchpad ceisteanna (issues) agus pull request oscailte an stóir seo, agus déanann sé Task de cheist. Oscail ón bpailéad nó ó thacar athruithe é.",
  "launchpad.reading": "Ag léamh na gceisteanna agus na bpull request oscailte trí gh.",
  "launchpad.sentence":
    "Oscailte ar github.com/{repo}, mar a léigh gh é. Léann Déan Task an cheist sin trí gh agus cláraíonn sé ar an Board í. Ní athraíonn sé rud ar bith ar GitHub agus ní thosaíonn sé gníomhaire.",
  "launchpad.more": "D'fhéadfadh níos mó a bheith ag GitHub ná na {n} de gach ceann a léitear.",
  "launchpad.issues": "Ceisteanna (issues)",
  "launchpad.pulls": "Pull requests",
  "launchpad.none": "Níl aon cheann oscailte.",
  "launchpad.take": "Déan Task",
  "launchpad.takeOne": "Déan Task de #{n}",
  "launchpad.held": "Ar {key}",
  "launchpad.voice": "Fiafraigh de Review Voice cad a dteastaíonn d'athbhreithniú uaidh",
  "launchpad.voice.sentence":
    "Ritheann sé review-voice leis an síniú isteach atá ag do gh. Cuardaíonn sé do chuntas GitHub ar fad le haghaidh pull request a iarrann ort, atá sannta duit nó a d'athbhreithnigh tú, agus liostaíonn sé na cinn sna stórtha a ainmníonn .review-voice/config.yaml an tionscadail seo. Is féidir leis an gcomhad sin iarraidh air freisin d'fhoirne, CODEOWNERS agus pull request nár fhiafraigh aon duine díot fúthu a léamh. Ní thosaíonn sé athbhreithniú.",
  "launchpad.voice.title": "Teastaíonn d'athbhreithniú, de réir review-voice",
  "launchpad.voice.none": "Ní liostaíonn sé ceann ar bith.",
  "launchpad.voice.more":
    "{reached} gan sroichint sa turas seo, {outside} toradh cuardaigh lasmuigh de na stórtha a liostaíonn sé.",
  "launchpad.voice.cut": "Deir sé go bhféadfadh a chuardach a bheith neamhiomlán.",
  "launchpad.voice.asking": "Ag fiafraí de review-voice",
  "launchpad.took": "Is é {key} #{n} ar an Board.",
  "mergeQueue.title": "Scuaine chumaisc",
  "mergeQueue.reading": "Ag léamh na scuaine cumaisc.",
  "mergeQueue.unread": "Níorbh fhéidir an scuaine chumaisc a léamh: {why}",
  "mergeQueue.empty":
    "Níl rud ar bith sa scuaine. Cumascann Faomh agus cumaisc Task láithreach nuair nach bhfuil rud ar bith roimhe, nuair nach bhfuil sé i dtacar ar bith agus nuair atá tiomantas is nuaí na sprice ar a bhrainse. Fanann aon cheann eile anseo.",
  "mergeQueue.how":
    "Cumaisctear brainsí ceann ar cheann, agus tacar in aon bhogadh amháin. Lasmuigh de thacar, athbhunaítear (rebase) gach ceann ar an gceann roimhe, déantar tiomantas amháin de agus {checks}, ansin cumaisctear an tiomantas sin. Tógann Seol ar ais nó Diúltaigh Task amach.",
  "mergeQueue.checks.none": "ní sheiceáiltear é, mar nach bhfuil seiceálacha ag an tionscadal seo",
  "mergeQueue.checks.one": "ritear 1 seiceáil an tionscadail air",
  "mergeQueue.checks.many": "ritear {n} seiceáil an tionscadail air",
  "mergeQueue.next": "Cumaisc an chéad cheann eile",
  "mergeQueue.first": "An chéad cheann eile le cumasc isteach i {target}.",
  "mergeQueue.now": "Á chumasc isteach i {target} anois.",
  "mergeQueue.behind": "Sa scuaine taobh thiar de {key}.",
  "mergeQueue.behind.paths": "Sa scuaine taobh thiar de {key}. Baineann an dá cheann le {path}.",
  "mergeQueue.behind.more": "Sa scuaine taobh thiar de {key}. Baineann an dá cheann le {path} agus {n} eile.",
  "mergeQueue.stopped.override":
    "Baineann Cumaisc an chéad cheann eile triail eile as. Cumascann Faomh agus cumaisc sa bhreithiúnas mar atá é, gan na seiceálacha seo, nuair atá tiomantas is nuaí na sprice ar a bhrainse.",
  "mergeQueue.stopped.candidate":
    "Baineann Cumaisc an chéad cheann eile triail eile as. Tosaíonn Faomh agus cumaisc sa bhreithiúnas arís ó iarrthóir Orbit, agus ritear na seiceálacha seo arís.",
  "mergeQueue.breaker": "circuit-breaker, fiafraíodh de roimh an gcumasc: {words}.",
  "mergeQueue.voice": "review-voice: {words}.",
  "mergeQueue.lane": "Lána Arena {lane}, roghnaithe agatsa. {then}",
  "mergeQueue.check": "{name}: {said}, mar a bhreathnaigh Tervin air.",
  "mergeQueue.warden": "warden: {said}",
  "mergeQueue.warden.ran": "{ran}. Ní ritheann an scuaine na céimeanna e2e, agent ná snapshot.",
  "mergeQueue.warden.not": "Ní ritheann an scuaine na céimeanna e2e, agent ná snapshot.",
  "mergeQueue.with": "Cumaisctear in éineacht le {key}: iad ar fad, nó ní chumaisctear ceann ar bith díobh.",
  "mergeQueue.waits": "Faofa. Ag feitheamh le {keys} dá thacar.",
  "mergeQueue.stopped.set":
    "Baineann Cumaisc an chéad cheann eile triail eile as an tacar ar fad. Tóg an tacar as a chéile chun gach ceann a chumasc leis féin.",
  "mergeSet.title": "Cumaisc le chéile",
  "mergeSet.how":
    "Roghnaigh Task i Review le go gcumascfaidh an scuaine iad ar fad le chéile, nó nach gcumascfaidh sí ceann ar bith díobh. Níl a fhios ag Tervin an bhfuil Task neamhspleách. Taispeánann Féach a bhfeiceann sé díobh.",
  "mergeSet.look": "Féach",
  "mergeSet.looking": "Ag féachaint",
  "mergeSet.dependency": "Taifeadann an Board go bhfuil {key} ag feitheamh ar {on}.",
  "mergeSet.dependency.none":
    "Ní thaifeadann an Board spleáchas díreach eatarthu. Ní féidir ach le Task a iompórtáladh ó aon tasks.md amháin ceann a bheith acu.",
  "mergeSet.shared": "D'athraigh gach ceann de {keys} {path}.",
  "mergeSet.shared.none": "Ní fhacthas forluí: níl comhad ar bith athraithe ag níos mó ná ceann amháin acu.",
  "mergeSet.trial":
    "Triaileadh ar {target} ag {at}, a gcuid tiomantas cumaiscthe ceann i ndiaidh a chéile gan choinbhleacht. Níor bogadh rud ar bith.",
  "mergeSet.trial.conflict":
    "Triaileadh ag {at}, níor chumaisc {key} tar éis {after}: coinbhleacht i {files}.",
  "mergeSet.uncommitted": "Níl sa triail sin: athruithe nach gcoinníonn aon tiomantas, ar {keys}.",
  "mergeSet.then":
    "Fanann tacar go bhfaomhtar gach Task. Ritear seiceálacha an tionscadail uair amháin ansin, orthu ar fad le chéile i gcóip oibre úr, agus cumaisctear iad ar fad, nó ní chumaisctear ceann ar bith díobh.",
  "mergeSet.make": "Déan tacar",
  "mergeSet.break": "Tóg as a chéile",
  "mergeSet.approved": "{key}: faofa",
  "mergeSet.unapproved": "{key}: gan faomhadh fós",
  "mergeSet.left": "{key}: níl sé i Review a thuilleadh",
  "mergeSet.deleted": "{key}: scriosta ón Board",
  "mergeQueue.approved":
    "Faofa, agus sa scuaine chumaisc. Níl rud ar bith cumaiscthe fós. Tosaíonn an chéad cheann sa scuaine anois; tosaíonn Cumaisc an chéad cheann eile gach ceann ina dhiaidh. Fanann Task i dtacar leis an gcuid eile dá thacar.",
  "mergeQueue.approve.waits": "Faofa cheana: tá sé sa scuaine chumaisc thíos",
  "verdict.approve.reading": "Ag léamh athrú an Task seo",
  "verdict.approve.unread":
    "Níorbh fhéidir athrú an Task seo a léamh anseo, mar sin níl rud ar bith le faomhadh fós. {why}",
  "verdict.approve.elsewhere":
    "D'athraigh cóip oibre an Task seo fad a bhí Review á léamh. Athnuaigh Review.",
  "verdict.change.title": "Tiomnaithe ar bhrainse an Task seo",
  "verdict.change.below":
    "Thíos, ar dtús a bhfuil tiomnaithe ag brainse an Task ó d'fhág sé an sprioc chumaisc, agus is é sin a fhaomhann Faomh, ansin na hathruithe gan tiomnú ina chóip oibre, nach nglacann aon chumasc.",
  "verdict.change.none":
    "Níl cóip oibre ag an Task seo, mar sin níl athrú dá chuid féin le taispeáint. Is de thacar athruithe eile aon diff thíos.",
  "verdict.on_host":
    "Tá an obair ar {host} fós. Brúigh Faigh brainse ar chárta an Task, léigh anseo í, ansin faomh.",
  "verdict.gate.observed":
    "Breathnaíodh an geata, níor faomhadh. Chonaic Tervin rud éigin a rinne gníomhaire an Task seo agus níorbh fhéidir leis é a stopadh.",
  "diagnostics.daemon": "Deamhan",
  "diagnostics.daemon.connected":
    "Coinníonn an deamhan ag {socket} pánaí na fuinneoige seo, mar sin maireann siad níos faide ná atosú na fuinneoige.",
  "diagnostics.daemon.window": "Coinníonn an fhuinneog seo a pánaí féin: {reason}",
  "diagnostics.daemon.lost":
    "Ní féidir leis an bhfuinneog seo an deamhan a shroichint: {reason}. Níl a fhios aici an bhfuil na próisis sna pánaí sin ag rith fós.",
  "diagnostics.daemon.asking": "Ag iarraidh a phánaí ar an deamhan ag {socket}.",
  "diagnostics.daemon.unreachable": "Níor fhreagair an deamhan ag {socket} an fhuinneog seo: {reason}",
  "diagnostics.daemon.notAttached":
    "{n, plural, one {Tá # phána beo sa deamhan agus níl an fhuinneog seo ceangailte leis.} two {Tá # phána beo sa deamhan agus níl an fhuinneog seo ceangailte leo.} few {Tá # phána beo sa deamhan agus níl an fhuinneog seo ceangailte leo.} many {Tá # bpána beo sa deamhan agus níl an fhuinneog seo ceangailte leo.} other {Tá # pána beo sa deamhan agus níl an fhuinneog seo ceangailte leo.}}",
  "diagnostics.renderer": "Rindreálaí",
  "diagnostics.renderer.none": "Níl aon phána ag tarraingt fós.",
  "diagnostics.renderer.fellBack": "Athraíodh go {to} tar éis do rith stopadh de bheith ag freagairt.",
  "diagnostics.renderer.idle": "Díomhaoin, níl rud ar bith le tomhas.",
  "diagnostics.renderer.frames":
    "{n, plural, one {# fhráma} two {# fhráma} few {# fhráma} many {# bhfráma} other {# fráma}} sa soicind deireanach, {late} mall.",
  "diagnostics.renderer.panes":
    "{n, plural, one {# phána} two {# phána} few {# phána} many {# bpána} other {# pána}} san fhuinneog seo.",
  "diagnostics.daemon.pending":
    "Níor fhreagair an timpeallacht fós, mar sin ní deirtear rud ar bith faoi cé a choinníonn na pánaí.",
  "diagnostics.index": "Innéacs na gcomhad",
  "diagnostics.index.held":
    "{files, plural, one {# chomhad} two {# chomhad} few {# chomhad} many {# gcomhad} other {# comhad}} agus {directories, plural, one {# chomhadlann} two {# chomhadlann} few {# chomhadlann} many {# gcomhadlann} other {# comhadlann}} faoi {root}, siúlta i {ms} ms.",
  "diagnostics.index.truncated": "Stop an siúl ag a theorainn, mar sin níl comhaid thairis san innéacs.",
  "diagnostics.index.reading": "Ag léamh innéacs na gcomhad…",
  "diagnostics.index.unread": "Níorbh fhéidir innéacs na gcomhad a léamh: {detail}",
  "diagnostics.index.rebuild": "Atóg an t-innéacs",
  "diagnostics.index.rebuilding": "Ag siúl an tionscadail arís…",
  "diagnostics.tools": "Leaganacha uirlisí",
  "diagnostics.tools.reading": "Ag fiafraí den bhlaosc logála isteach…",
  "diagnostics.tools.unread": "Níorbh fhéidir na leaganacha a léamh: {detail}",
  "diagnostics.tasks": "Obair chúlra",
  "diagnostics.tasks.running": "{n} ag rith",
  "diagnostics.tasks.none": "Níor rith rud ar bith sa chúlra an seisiún seo.",
  "diagnostics.search": "Cuardach tionscadail",
  "diagnostics.search.line":
    "Cuardaigh na focail i gcomhaid an tionscadail seo. Curtha ar siúl, léann Tervin comhaid téacs an tionscadail isteach in innéacs ar an meaisín seo; múchta, ní léann sé aon cheann agus déanann sé dearmad ar a léigh sé. Ní fhágann a théacs an meaisín seo ach chuig leabaitheoir a roghnaíonn tú don tionscadal seo thíos, agus chuig ceann lasmuigh den mheaisín seo ní ach tar éis duit na fillteáin a sheolfaí chuige a fheiceáil.",
  "diagnostics.search.switch": "Cuardaigh {project}",
  "diagnostics.search.on": "Ar siúl",
  "diagnostics.search.off": "Múchta",
  "diagnostics.search.reading": "Ag léamh an bhfuil cuardach ar siúl…",
  "diagnostics.search.unread": "Níorbh fhéidir an t-innéacs cuardaigh a léamh: {detail}",
  "diagnostics.search.never": "Gan innéacsú fós.",
  "diagnostics.search.indexed":
    "{files, plural, one {# chomhad} two {# chomhad} few {# chomhad} many {# gcomhad} other {# comhad}}, {chunks, plural, one {# sliocht} two {# shliocht} few {# shliocht} many {# sliocht} other {# sliocht}}, {skipped} scipeáilte mar chomhaid dhénártha nó rómhóra. Léite {when}.",
  "diagnostics.search.truncated":
    "Stop an siúl ag a theorainn mhéide nó doimhneachta, mar sin níl cuid den tionscadal san innéacs.",
  "diagnostics.search.running": "Ag léamh chomhaid an tionscadail…",
  "diagnostics.search.reindex": "Athinnéacsaigh",
  "diagnostics.search.query": "Focail le haimsiú sa tionscadal seo",
  "diagnostics.search.find": "Cuardaigh",
  "diagnostics.search.none": "Ní mheaitseálann rud ar bith san innéacs.",
  "diagnostics.search.lines": "{path}:{start}–{end}",
  "diagnostics.search.transcripts": "Léigh Thread gníomhaire {project} isteach sa chuardach seo",
  "diagnostics.search.transcripts.hint":
    "Leideanna, freagraí agus na horduithe a rith siad, san fhuinneog seo amháin: ní fhreastalaíonn tervin mcp trascríbhinn riamh, agus ní sheoltar ceann ar bith chuig leabaitheoir.",
  "diagnostics.search.embedder.answered": "{model} ag {host}, d'fhreagair {when}",
  "diagnostics.search.embedder.chosen": "{model} ag {host}",
  "diagnostics.search.embedder.local": "Ar an meaisín seo: fanann téacs an tionscadail ar an meaisín seo.",
  "diagnostics.search.embedder.remote": "Cian: seoladh téacs {folders} chuige, a ndúirt tú tá leo.",
  "diagnostics.search.embedder.address": "Seoladh an leabaitheora",
  "diagnostics.search.embedder.model": "Samhail leabaithe",
  "diagnostics.search.embedder.key": "Athróg eochrach (roghnach)",
  "diagnostics.search.embedder.useLocal": "Úsáid ar an meaisín seo",
  "diagnostics.search.embedder.useRemote": "Úsáid mar leabaitheoir cian…",
  "diagnostics.search.embedder.stop": "Stop á úsáid",
  "diagnostics.search.consent.title": "Seol téacs an tionscadail seo chuig {host}?",
  "diagnostics.search.consent.body":
    "Seolfaidh Tervin chuig {host} téacs gach comhaid atá innéacsaithe sa tionscadal seo, sna fillteáin thíos, agus focail gach cuardaigh. Ní sheoltar fillteán a chuirtear leis níos déanaí go dtí go ndeir tú tá leis anseo.",
  "diagnostics.search.consent.root": "Comhaid ag fréamh an tionscadail",
  "diagnostics.search.consent.none":
    "Níl rud ar bith innéacsaithe fós, mar sin níl fillteáin le liostú. Athinnéacsaigh ar dtús.",
  "diagnostics.search.consent.cancel": "Cealaigh",
  "diagnostics.search.consent.send": "Seol na fillteáin seo",
  "diagnostics.search.mode.fused": "De réir focal agus brí, comhcheangailte.",
  "diagnostics.search.mode.fts": "De réir focal.",
  "diagnostics.search.mode.ftsWhy": "De réir focal: {reason}",
  "diagnostics.requests": "Iarratais",
  "diagnostics.requests.line":
    "A sheol Tervin féin ón Mac seo ó osclaíodh é. Coinnithe sa chuimhne amháin, agus imithe nuair a scoireann Tervin. Is méideanna an choirp amháin iad, ní na ceanntásca ná an criptiú, agus comhairtear a seoladh a luaithe a thosaíonn freagra. Is ró amháin é iarratas a atreoraíonn freastalaí ar an óstach céanna.",
  "diagnostics.requests.unseen":
    "Níl ar an liosta seo: a sheolann gníomhairí, blaoscanna agus na cláir a bhfiafraíonn Tervin díobh leo féin, cuardach ainmneacha, naisc a osclaíonn tú i do bhrabhsálaí, ná ordú tervin a chlóscríobhtar i dteirminéal. Fágtar ar lár a fhanann ar an Mac seo.",
  "diagnostics.requests.filter": "Taispeáin iarratais do",
  "diagnostics.requests.all": "Gach rud",
  "diagnostics.requests.refresh": "Athnuaigh",
  "diagnostics.requests.copy": "Cóipeáil",
  "diagnostics.requests.copied":
    "{n, plural, one {Cóipeáladh # iarratas.} two {Cóipeáladh # iarratas.} few {Cóipeáladh # iarratas.} many {Cóipeáladh # n-iarratas.} other {Cóipeáladh # iarratas.}}",
  "diagnostics.requests.reading": "Ag léamh na n-iarratas…",
  "diagnostics.requests.unread": "Níorbh fhéidir na hiarratais a léamh: {detail}",
  "diagnostics.requests.none": "Níor sheol Tervin rud ar bith ón Mac seo ó osclaíodh é.",
  "diagnostics.requests.table": "Iarratais, na cinn is nuaí ar dtús",
  "diagnostics.requests.when": "Cathain",
  "diagnostics.requests.what": "Cén fáth",
  "diagnostics.requests.where": "Cá háit",
  "diagnostics.requests.ended": "Conas a chríochnaigh sé",
  "diagnostics.requests.sent": "Bearta a seoladh",
  "diagnostics.requests.received": "Bearta a léadh",
  "diagnostics.requests.asked": "iarradh ar {name} {to} a shroichint",
  "diagnostics.requests.askedUnknown":
    "iarradh ar {name}; níl a fhios ag Tervin cén t-óstach a shroich sé, má shroich sé ceann",
  "diagnostics.requests.page": "{to}, don leathanach",
  "diagnostics.requests.proxied": "{to}, nó an seachfhreastalaí atá socraithe i dtimpeallacht Tervin",
  "diagnostics.requests.unread.address": "seoladh nárbh fhéidir le Tervin a léamh",
  "diagnostics.requests.notCounted": "gan chomhaireamh",
  "diagnostics.requests.ended.open": "ag feitheamh le freagra",
  "diagnostics.requests.ended.answered": "freagraíodh",
  "diagnostics.requests.ended.noConnection": "gan nasc",
  "diagnostics.requests.ended.notStarted": "níor thosaigh",
  "diagnostics.requests.ended.timedOut": "gan freagra in am",
  "diagnostics.requests.ended.failed": "chríochnaigh gan freagra",
  "diagnostics.requests.ended.cutOff": "stop an freagra leath bealaigh",
  "diagnostics.requests.ended.stopped": "stoptha",
  "diagnostics.requests.ended.asked": "ní fhaca Tervin",
  "diagnostics.requests.more":
    "Na {shown} is nuaí as {n}. Roghnaigh cineál amháin chun a iarratais ar fad a fheiceáil.",
  "diagnostics.requests.gone":
    "{label}: {n, plural, one {níl # iarratas níos sine} two {níl # iarratas níos sine} few {níl # iarratas níos sine} many {níl # n-iarratas níos sine} other {níl # iarratas níos sine}} liostaithe a thuilleadh. Coinníonn Tervin na {kept} is nuaí de gach cineál.",
  "diagnostics.knowledge": "Nótaí tionscadail",
  "diagnostics.knowledge.line":
    "Cad ba cheart do ghníomhairí a fhios a bheith acu faoin tionscadal seo. Scríobhtar nótaí faofa chuig {path}, agus tosaíonn Task a lainseálann tú leis an gcomhad sin. Ní thaispeántar d'aon ghníomhaire nóta nár fhaomh tú, mura bhfaomhann gníomhaire ar féidir leis comhaid Tervin féin a scríobh ansin é: ceann ag rith mar thusa lasmuigh de choimeádán, nó i gceann ar thug tú gléasadh d'fhillteán sonraí Tervin dó.",
  "diagnostics.knowledge.reading": "Ag léamh na nótaí faoin tionscadal seo…",
  "diagnostics.knowledge.unread": "Níorbh fhéidir na nótaí a léamh: {detail}",
  "diagnostics.knowledge.written": "Scríobhadh {path}.",
  "diagnostics.knowledge.proposed": "Molta",
  "diagnostics.knowledge.approved": "Faofa",
  "diagnostics.knowledge.refused":
    "{n, plural, one {# diúltaithe} two {# diúltaithe} few {# diúltaithe} many {# diúltaithe} other {# diúltaithe}}",
  "diagnostics.knowledge.reason": "Diúltaithe: {reason}",
  "diagnostics.knowledge.byYou": "Scríofa agatsa",
  "diagnostics.knowledge.byProgram":
    "Molta ag clár a thugann {name} air féin, ainm nach féidir le Tervin a sheiceáil",
  "diagnostics.knowledge.approve": "Faomh",
  "diagnostics.knowledge.refuse": "Diúltaigh",
  "diagnostics.knowledge.takeBack": "Tóg ar ais",
  "diagnostics.knowledge.why": "Cén fáth",
  "diagnostics.knowledge.keep": "Cealaigh",
  "diagnostics.knowledge.draft": "Nóta do na gníomhairí ar an tionscadal seo",
  "diagnostics.knowledge.add": "Cuir nóta leis",
  "diagnostics.knowledge.promote": "Ardaigh go scil",
  "diagnostics.knowledge.skillName": "Ainm fhillteán na scile, a-z, 0-9 agus fleiscíní",
  "graph.preview.open": "Oscail an graf",
  "graph.views.label": "A thaispeánann an Graph",
  "graph.views.agents": "Gníomhairí",
  "graph.views.code": "Cód",
  "graph.code.sources": "Cá has ar féidir léarscáil a léamh",
  "graph.code.cargo.read": "Léigh spás oibre Cargo",
  "graph.code.cargo.show": "Taispeáin spás oibre Cargo",
  "graph.code.cargo.name": "Spás oibre Cargo",
  "graph.code.cargo.does":
    "Ritheann sé cargo metadata --no-deps --offline leis an cargo a roghnaíonn do thimpeallacht, ó do chomhadlann baile. Ní roghnaíonn rud ar bith sa stór seo an clár.",
  "graph.code.node.read": "Léigh spás oibre package.json",
  "graph.code.node.show": "Taispeáin spás oibre package.json",
  "graph.code.node.name": "Spás oibre package.json",
  "graph.code.node.does":
    "Léann sé package.json, pnpm-workspace.yaml agus tsconfig.json mar shonraí. Ní ritheann sé rud ar bith.",
  "graph.code.graph_file.read": "Léigh graphify-out/graph.json",
  "graph.code.graph_file.show": "Taispeáin graphify-out/graph.json",
  "graph.code.graph_file.name": "graphify-out/graph.json",
  "graph.code.graph_file.does": "Léann sé graf a scríobh graphify, mar shonraí. Ní ritear graphify.",
  "graph.code.proofmesh.read": "Léigh snapshot Proofmesh",
  "graph.code.proofmesh.show": "Taispeáin snapshot Proofmesh",
  "graph.code.proofmesh.name": "Snapshot Proofmesh",
  "graph.code.proofmesh.does":
    "Ritheann sé proofmesh export leis an proofmesh ar an Mac seo isteach i gcomhadlann shealadach, léann sé na hiompórtálacha a réitigh sé idir comhaid, agus baineann sé an chomhadlann. Teastaíonn an tionscadal a bheith innéacsaithe le proofmesh index.",
  "graph.code.reading": "Ag léamh. Ní tharraingítear rud ar bith go dtí go bhfreagraíonn sé.",
  "graph.code.drawn": "Tarraingthe thíos.",
  "graph.code.listing": "Ag féachaint ar fhréamh an tionscadail seo.",
  "graph.code.unlisted": "Níorbh fhéidir fréamh an tionscadail seo a liostú: {detail}",
  "graph.code.readBy": "{name}, léite {time} ag {program}",
  "graph.code.readFrom": "{name}, léite {time} ó {file}",
  "graph.code.notDrawn": "{n} {what}, gan tarraingt",
  "graph.code.outside": "Ainmnithe lasmuigh den tionscadal seo agus gan oscailt: {paths}",
  "graph.code.external":
    "{n, plural, one {# spleáchas} two {# spleáchas} few {# spleáchas} many {# spleáchas} other {# spleáchas}} gan tarraingt",
  "graph.code.trail": "Cá bhfuil tú sa léarscáil",
  "graph.code.up": "Suas go {name}",
  "graph.code.ignored": "déanann git neamhaird de",
  "graph.code.listingLevel": "Ag liostú {name}.",
  "graph.code.unlistedLevel": "Níorbh fhéidir {name} a liostú: {detail}",
  "graph.code.emptyLevel": "Níl rud ar bith sa chomhadlann seo.",
  "graph.code.imports":
    "{n, plural, one {# nasc iompórtála} two {# nasc iompórtála} few {# nasc iompórtála} many {# nasc iompórtála} other {# nasc iompórtála}}",
  "graph.code.others": "Eatarthu seo, gan tarraingt: {list}.",
  "graph.code.graphify": "graphify {version}",
  "graph.code.graphifyUnversioned": "graphify, leagan gan taifeadadh",
  "graph.code.builtAt": "tógtha ag {commit}",
  "graph.code.builtAtHead": "tógtha ag HEAD",
  "graph.code.builtUnrecorded": "tógtha ag tiomantas nár thaifead sé",
  "graph.code.written": "scríofa {when}",
  "graph.code.head": "Is é {sha} HEAD",
  "graph.code.headUnobserved": "Níor breathnaíodh HEAD san fhuinneog seo",
  "graph.code.noModuleEdges":
    "Níl a fhios ag Cargo ná ag package.json cén modúl a úsáideann cé acu. Is ó chomhad graif a scríobh uirlis eile a thagann ciumhaiseanna modúl.",
  "graph.code.overlay.label": "Thread ar an léarscáil seo",
  "graph.code.overlay.node":
    "{name}, {n, plural, one {# Thread} two {# Thread} few {# Thread} many {# Thread} other {# Thread}}. Cuirtear gach comhad de réir na conaire a d'úsáid an gníomhaire.",
  "graph.code.overlay.thread": "{title} ({runtime}): {did}",
  "graph.code.overlay.count":
    "{verb}: {n, plural, one {# chomhad} two {# chomhad} few {# chomhad} many {# gcomhad} other {# comhad}}",
  "graph.code.overlay.file": "{verb} {path} ag {time}",
  "graph.code.verb.read": "léigh",
  "graph.code.verb.asked": "d'iarr léamh ar",
  "graph.code.verb.proposed": "mhol athrú ar",
  "graph.code.verb.changed": "d'athraigh",
  "graph.code.overlay.outside":
    "{n, plural, one {# chomhad} two {# chomhad} few {# chomhad} many {# gcomhad} other {# comhad}} lasmuigh den léarscáil seo, curtha de réir na conaire a d'úsáid an gníomhaire.",
  "graph.code.overlay.offLevel":
    "{n, plural, one {# chomhad} two {# chomhad} few {# chomhad} many {# gcomhad} other {# comhad}} sa tionscadal seo gan nód ag an leibhéal seo.",
  "graph.code.overlay.unplaced":
    "Níl aon áit taifeadta do {title}, mar sin ní chuirtear comhad i gcóip oibre dá chuid féin ar an léarscáil seo.",
  "graph.code.overlay.notIncluded": "Níl {title} san áireamh: níl a imeachtaí ag an bhfuinneog seo.",
  "graph.code.overlay.cut":
    "{title}: níor lódáladh ach a léamha is nuaí, mar sin níl na cinn is luaithe a léigh sé ar an léarscáil seo.",
  "graph.view.label": "Amharc an Graph",
  "graph.view.trace": "Rian",
  "graph.view.trace.tip": "Colún amháin in aghaidh an Thread, san ord inar tharla rudaí ann",
  "graph.view.threads": "Thread",
  "graph.view.threads.tip":
    "Ciorcal amháin in aghaidh an Thread, i mbosca de réir an Task ar lainseáladh uaidh é",
  "graph.view.roles": "Roles",
  "graph.view.roles.tip":
    "Ciorcal amháin in aghaidh an róil stóráilte, ina bhfuil na Thread a lainseáladh mar é",
  "graph.reset": "Athshocraigh an t-amharc",
  "graph.reset.from": "Athshocraigh an t-amharc, ó {zoom}%",
  "graph.inspector.label": "Iniúchóir",
  "graph.inspector.close": "Dún an t-iniúchóir",
  "graph.inspector.open": "Oscail",
  "graph.inspector.terminal": "Oscail i dTeirminéal",
  "graph.inspector.trail": "Rian iomlán",
  "graph.follow": "Ag leanúint {name} thar gach pána",
  "graph.follow.back": "Graph",
  "graph.replay.toast":
    "Á athsheinm ón rian taifeadta. Ní ghlaoitear aon samhail agus ní scríobhtar comhad ar bith.",
  "graph.inspector.runtime": "Runtime",
  "graph.inspector.state": "Staid",
  "graph.inspector.role": "Role",
  "graph.inspector.role.none": "Níor taifeadadh ról",
  "graph.inspector.task": "Task",
  "graph.inspector.task.none": "Ní ainmníonn aon Run séalaithe Task",
  "graph.inspector.unreported": "níor thuairiscigh an runtime seo é",
  "graph.inspector.finish": "Cúis chríochnaithe",
  "graph.inspector.finish.running": "ag rith fós",
  "graph.inspector.ledger": "Ledger",
  "graph.inspector.ledger.pending": "ar feitheamh",
  "graph.inspector.command": "Ordú",
  "graph.inspector.command.asked":
    "{command} (mar a d'iarr an gníomhaire é; deir an Thread cad a rinne crúca eile leis)",
  "graph.inspector.result": "Toradh",
  "graph.inspector.exit": "Cód scoir",
  "graph.inspector.subagent": "Fo-ghníomhaire",
  "graph.inspector.tokens": "Token",
  "graph.inspector.tokens.in": "{n} isteach",
  "graph.inspector.tokens.out": "{n} amach",
  "graph.inspector.tokens.totals": "{totals}, an babhta deireanach {ago} ó shin",
  "graph.inspector.elapsed": "Am caite",
  "graph.inspector.cost": "Costas",
  "graph.inspector.cost.usd": "${usd}",
  "graph.caption.progress": "ar siúl",
  "graph.track.cut":
    "{title}: níor lódáladh ach a ghlaonna uirlise is nuaí; níl na cinn is sine ar an ngraf seo",
  "graph.meter": "{tokens} tok an babhta deireanach, {ago} ó shin",
  "graph.meter.undated": "{tokens} tok an babhta deireanach",
  "graph.meter.none": "níor tuairiscíodh token",
  "graph.inspector.handoffs": "Aistrithe",
  "graph.inspector.handoffs.none": "níor taifeadadh ceann ar bith",
  "graph.inspector.handoffs.packet": "thosaigh ó phaicéad a thóg Tervin",
  "graph.gate.refused": "diúltaithe",
  "graph.gate.allowed": "ceadaithe",
  "graph.gate.observed": "breathnaithe",
  "graph.gate.open": "cinneadh oscailte",
  "graph.gate.unanswered": "níor taifeadadh breithiúnas",
  "graph.tool.held": "ag feitheamh leat",
  "graph.inspector.action": "Gníomh",
  "graph.inspector.verdict": "Breithiúnas",
  "graph.inspector.authority": "Socraithe ag",
  "graph.inspector.answered": "Freagraíodh in",
  "graph.inspector.deadline": "Spriocam",
  "graph.inspector.flag": "Bratach",
  "graph.inspector.agents": "Gníomhairí",
  "graph.inspector.mode": "Mód réamhshocraithe",
  "graph.inspector.filter": "Scag Gníomhairí de réir róil",
  "graph.flag.stalled": "Níor tháinig aschur ar bith ó {name} le {for}. Níor theip ar rud ar bith.",
  "graph.flag.stalled.tool":
    "Níor tháinig aschur ar bith ó {name} le {for}. Níor theip ar rud ar bith; tá sé ag feitheamh le huirlis atá ag feitheamh le neamhní.",
  "graph.flag.bottleneck": "Tá {tag} oscailte le {for}, {n} oiread an ghlao is faide a chríochnaigh.",
  "graph.flag.bottleneck.only":
    "Tá {tag} oscailte le {for}, agus níor chríochnaigh glao ar bith ar an Thread seo lena gcuirfí i gcomparáid é.",
  "graph.flag.waiting":
    "Tá cinneadh oscailte ag {role}. Ní bhogann obair taobh thiar den ról seo go bhfreagraíonn tú.",
  "graph.role.agents":
    "{n, plural, one {# ghníomhaire} two {# ghníomhaire} few {# ghníomhaire} many {# ngníomhaire} other {# gníomhaire}}",
  "graph.role.waiting": "{n} ag feitheamh",
  "graph.role.handoffs":
    "{n, plural, one {# aistriú} two {# aistriú} few {# aistriú} many {# n-aistriú} other {# aistriú}}",
  "graph.meter.roles": "{tokens} tok an babhta deireanach, {k} as {m} ag tuairisciú",
  "graph.alerts.label": "Bratacha",
  "graph.alerts.trace":
    "{n, plural, one {Teastaíonn súil ar # nód} two {Teastaíonn súil ar # nód} few {Teastaíonn súil ar # nód} many {Teastaíonn súil ar # nód} other {Teastaíonn súil ar # nód}}",
  "graph.alerts.threads":
    "{n, plural, one {Teastaíonn súil ar # Thread} two {Teastaíonn súil ar # Thread} few {Teastaíonn súil ar # Thread} many {Teastaíonn súil ar # Thread} other {Teastaíonn súil ar # Thread}}",
  "graph.alerts.roles":
    "{n, plural, one {Teastaíonn súil ar # ról} two {Teastaíonn súil ar # ról} few {Teastaíonn súil ar # ról} many {Teastaíonn súil ar # ról} other {Teastaíonn súil ar # ról}}",
  "graph.filter.trace": "Bratach amháin",
  "graph.filter.trace.on": "Ag taispeáint {n} faoi bhratach",
  "graph.filter.trace.tip": "Maolaigh gach nód nár chuir Tervin bratach air",
  "graph.filter.waiting": "Feitheamh amháin",
  "graph.filter.waiting.on": "Ag taispeáint na gcinn ag feitheamh",
  "graph.filter.threads.tip": "Maolaigh gach Thread nach bhfuil ag feitheamh leat",
  "graph.filter.roles.tip": "Maolaigh gach ról nach bhfuil rud ar bith ag feitheamh leat ann",
  "graph.legend.label": "Roles",
  "graph.note.trace": "Colún in aghaidh an Thread, san ord inar tharla rudaí ann.",
  "graph.note.threads": "Is Spec é bosca, agus is aistriú é líne a thaifead Tervin.",
  "graph.note.roles": "Comhaireann líne na haistrithe a taifeadadh idir Thread dhá ról.",
  "graph.inspector.request": "Iarratas, {verdict}",
  "graph.readout.live": "beo, {span} go dtí seo",
  "graph.readout.at": "{at} as {span}",
  "graph.track.gap": "Taifeadta ó {time}; níor choinnigh an fhuinneog seo imeachtaí níos luaithe",
  "agents.role.on": "Ag taispeáint na Thread a lainseáladh mar {name}",
  "agents.role.clear": "Taispeáin gach Thread",
  "usage.note":
    "Úsáideann meastacháin rátaí an chomhthéacs ghairid. D'fhéadfadh iarratais níos faide costas níos mó a bheith orthu.",
  "usage.agents": "Gníomhairí san fhuinneog seo",
  "usage.agents.about":
    "Taispeánann gach Thread na figiúirí token agus costais is déanaí atá aige, le ham gach tuairisce. Is féidir suim reatha iomlán do shamhail liostaithe amháin a mheas nuair nach dtuairiscíonn an runtime airgead ar bith. Comhairtear Thread ó lainseáil níos luaithe a luaithe a osclaítear a amlíne.",
  "usage.column.agent": "Gníomhaire",
  "usage.column.reports": "Tuairiscí",
  "usage.column.tokens": "Token",
  "usage.column.cost": "Costas",
  "usage.cell.noTokens": "níor tuairiscíodh token",
  "usage.cell.noCost": "níor tuairiscíodh costas",
  "usage.cell.estimated": "{usd} measta ar phraghsanna mar a bhí ar {date}",
  "usage.reports":
    "{n, plural, one {# tuairisc} two {# thuairisc} few {# thuairisc} many {# dtuairisc} other {# tuairisc}}",
  "usage.reports.newest": "an ceann is nuaí {at}",
  "usage.at": "ag {time}",
  "usage.at.untimed": "ag am nár parsáladh",
  "usage.cost.none": "Níor thuairiscigh aon ghníomhaire san fhuinneog seo costas.",
  "usage.cost.some":
    "{usd} tuairiscithe ag {priced} as {agents, plural, one {# ghníomhaire} two {# ghníomhaire} few {# ghníomhaire} many {# ngníomhaire} other {# gníomhaire}} san fhuinneog seo.",
  "usage.cost.all":
    "{usd} tuairiscithe ag {agents, plural, one {an t-aon ghníomhaire} two {an dá ghníomhaire} few {na # ghníomhaire ar fad} many {na # ngníomhaire ar fad} other {na # gníomhaire ar fad}} san fhuinneog seo.",
  "usage.work": "De réir Task, brainse agus pull request",
  "usage.work.about":
    "Ar thuairiscigh gníomhairí sa tionscadal seo, ó stair na ngníomhairí a choinnítear ar an Mac seo. Comhairtear comhrá uair amháin is cuma cé chomh minic a atosaíodh é: iomlán reatha de réir a thuairisce is mó, agus ní shuimítear ach tuairiscí babhta aonair. Is é pull request an ceann is déanaí a thuairiscigh GitHub do bhrainse Task, agus fágtar ar lár é nuair a rith an Task ar níos mó ná ceann amháin.",
  "usage.work.reading": "Ag léamh ar thuairiscigh gníomhairí…",
  "usage.work.unread": "Níorbh fhéidir ar thuairiscigh gníomhairí a léamh: {problem}",
  "usage.work.none":
    "Níorbh fhéidir aon chomhrá sa stair a choinnítear ar an Mac seo a chomhaireamh don tionscadal seo.",
  "usage.work.tasks": "Task",
  "usage.work.branches": "Brainse",
  "usage.work.pullRequests": "Pull request",
  "usage.work.conversations": "Comhráite",
  "usage.work.notLinked": "Gan nasc",
  "usage.work.more": "{titles} agus {n} eile",
  "usage.work.all":
    "tuairiscithe ag {n, plural, one {an gníomhaire} two {gach ceann den # chomhrá} few {gach ceann de na # chomhrá} many {gach ceann de na # gcomhrá} other {gach ceann de na # comhrá}}",
  "usage.work.some": "neamhiomlán: thuairiscigh {reported} as {n} comhrá",
  "usage.work.partial":
    "neamhiomlán: d'fhéadfadh {partial, plural, one {# chomhrá} two {# chomhrá} few {# chomhrá} many {# gcomhrá} other {# comhrá}} níos mó a úsáid ná mar a tuairiscíodh",
  "usage.work.somePartial":
    "neamhiomlán: thuairiscigh {reported} as {n} comhrá, agus d'fhéadfadh {partial} díobh sin níos mó a úsáid",
  "usage.work.unplaced":
    "{n, plural, one {# Thread} two {# Thread} few {# Thread} many {# Thread} other {# Thread}} nach gcomhairtear anseo, mar nár taifeadadh {n, plural, one {a thionscadal} two {a dtionscadal} few {a dtionscadal} many {a dtionscadal} other {a dtionscadal}}.",
  "usage.work.shared":
    "{n, plural, one {Rith # chomhrá} two {Rith # chomhrá} few {Rith # chomhrá} many {Rith # gcomhrá} other {Rith # comhrá}} lasmuigh den tionscadal seo freisin, nó san áit nár taifeadadh an tionscadal, agus ní chomhairtear anseo {n, plural, one {é} two {iad} few {iad} many {iad} other {iad}}: ní féidir a roinnt cad a tuairiscíodh.",
  "usage.work.forked":
    "{n, plural, one {Maidir le # chomhrá} two {Maidir le # chomhrá} few {Maidir le # chomhrá} many {Maidir le # gcomhrá} other {Maidir le # comhrá}} a chomhairtear anseo, {n, plural, one {rinneadh é a fhorcáil, a bhogadh go seisiún nua, nó lean sé ó Thread nach bhfuil sa stair a thuilleadh} two {rinneadh iad a fhorcáil, a bhogadh go seisiún nua, nó lean siad ó Thread nach bhfuil sa stair a thuilleadh} few {rinneadh iad a fhorcáil, a bhogadh go seisiún nua, nó lean siad ó Thread nach bhfuil sa stair a thuilleadh} many {rinneadh iad a fhorcáil, a bhogadh go seisiún nua, nó lean siad ó Thread nach bhfuil sa stair a thuilleadh} other {rinneadh iad a fhorcáil, a bhogadh go seisiún nua, nó lean siad ó Thread nach bhfuil sa stair a thuilleadh}}. Ní fios an bhfuil an t-iomlán reatha is luaithe san áireamh sa cheann is déanaí, mar sin ní shuimítear an dá cheann: ní chomhairtear ach an ceann is mó, agus marcáiltear an figiúr mar fhigiúr neamhiomlán.",
  "usage.work.unreadable":
    "{n, plural, one {Níorbh fhéidir # Thread stóráilte a léamh.} two {Níorbh fhéidir # Thread stóráilte a léamh.} few {Níorbh fhéidir # Thread stóráilte a léamh.} many {Níorbh fhéidir # Thread stóráilte a léamh.} other {Níorbh fhéidir # Thread stóráilte a léamh.}}",
  "usage.work.unreadableLinks":
    "{n, plural, one {Níorbh fhéidir # taifead Task nó pull request} two {Níorbh fhéidir # thaifead Task nó pull request} few {Níorbh fhéidir # thaifead Task nó pull request} many {Níorbh fhéidir # dtaifead Task nó pull request} other {Níorbh fhéidir # taifead Task nó pull request}} a léamh, mar sin níl rud ar bith nasctha {n, plural, one {leis} two {leo} few {leo} many {leo} other {leo}} anseo.",
  "usage.gates": "Torthaí na ngeataí",
  "usage.gates.all":
    "{n, plural, one {An t-aon rith} two {An dá rith} few {Na # rith ar fad} many {Na # rith ar fad} other {Na # rith ar fad}} i ledger an mheaisín seo, de réir a raibh idir gach ceann agus é a rith.",
  "usage.gates.newest":
    "Na {n} rith is nuaí i ledger an mheaisín seo, de réir a raibh idir gach ceann agus é a rith. Tá aon rith níos sine i Stair.",
  "usage.gates.count": "{count} as {n}",
  "usage.gates.unknown":
    "Comhairtear focal geata nach eol don tógáil seo mar fhocal doléite, agus ní mar cheann de na geataí thuas riamh.",
  "usage.gates.reading": "Ag léamh an ledger…",
  "usage.board": "Ar Board an tionscadail seo",
  "usage.board.about":
    "Na 30 lá áitiúla deireanacha, an lá inniu san áireamh go dtí seo. Comhairtear ar leith ró nach dtaifeadann tionscadal, is cuma cathain a scríobhadh é, mar nach féidir é a chur i gceann.",
  "usage.board.reading": "Ag léamh an Board…",
  "usage.board.unread": "Níorbh fhéidir an Board a léamh: {problem}",
  "usage.verdicts": "Torthaí na mbreithiúnas",
  "usage.verdicts.total":
    "{n, plural, one {# bhreithiúnas} two {# bhreithiúnas} few {# bhreithiúnas} many {# mbreithiúnas} other {# breithiúnas}} taifeadta san fhuinneog ama. Is cinntí iad seo atá stóráilte fós: is ceann de gach ceann é Task a seoladh ar ais agus a faomhadh ansin, agus imíonn breithiúnais Task scriosta leis.",
  "usage.verdicts.none": "Níor taifeadadh breithiúnas san fhuinneog ama.",
  "usage.verdicts.approve": "Faomh",
  "usage.verdicts.sendBack": "Seol ar ais",
  "usage.verdicts.reject": "Diúltaigh",
  "usage.verdicts.unreadable":
    "{n, plural, one {Níorbh fhéidir # bhreithiúnas ar an Board seo a léamh agus níl sé} two {Níorbh fhéidir # bhreithiúnas ar an Board seo a léamh agus níl siad} few {Níorbh fhéidir # bhreithiúnas ar an Board seo a léamh agus níl siad} many {Níorbh fhéidir # mbreithiúnas ar an Board seo a léamh agus níl siad} other {Níorbh fhéidir # breithiúnas ar an Board seo a léamh agus níl siad}} in aon toradh.",
  "usage.verdicts.unscoped":
    "{n, plural, one {Ní chomhairtear # bhreithiúnas ar Task nach dtaifeadann tionscadal, is cuma cathain a tugadh é: ní féidir é} two {Ní chomhairtear # bhreithiúnas ar Task nach dtaifeadann tionscadal, is cuma cathain a tugadh iad: ní féidir iad} few {Ní chomhairtear # bhreithiúnas ar Task nach dtaifeadann tionscadal, is cuma cathain a tugadh iad: ní féidir iad} many {Ní chomhairtear # mbreithiúnas ar Task nach dtaifeadann tionscadal, is cuma cathain a tugadh iad: ní féidir iad} other {Ní chomhairtear # breithiúnas ar Task nach dtaifeadann tionscadal, is cuma cathain a tugadh iad: ní féidir iad}} a chur i dtionscadal.",
  "usage.waits": "Cá fhad a d'fhan geataí",
  "usage.waits.about":
    "Geataí athbhreithnithe an Board, gach ceann san fhuinneog ama de réir an ama a iarradh é. Ní ceann díobh iarratas cead ó ghníomhaire.",
  "usage.waits.median":
    "Feitheamh airmheánach {wait}, thar {answered} freagartha as {requests, plural, one {# iarratas geata} two {# iarratas geata} few {# iarratas geata} many {# n-iarratas geata} other {# iarratas geata}} a rinneadh san fhuinneog ama.",
  "usage.waits.noMedian":
    "{requests, plural, one {# iarratas geata} two {# iarratas geata} few {# iarratas geata} many {# n-iarratas geata} other {# iarratas geata}} a rinneadh san fhuinneog ama, gan feitheamh freagartha ag aon cheann, mar sin níl airmheán ann.",
  "usage.waits.none": "Níor iarradh geata san fhuinneog ama.",
  "usage.waits.open":
    "{n, plural, one {Tá # oscailte} two {Tá # oscailte} few {Tá # oscailte} many {Tá # oscailte} other {Tá # oscailte}} fós.",
  "usage.waits.negative":
    "{n, plural, one {Freagraíodh # sular iarradh é agus níl sé} two {Freagraíodh # sular iarradh iad agus níl siad} few {Freagraíodh # sular iarradh iad agus níl siad} many {Freagraíodh # sular iarradh iad agus níl siad} other {Freagraíodh # sular iarradh iad agus níl siad}} in aon airmheán.",
  "usage.waits.unreadable":
    "{n, plural, one {Níorbh fhéidir # gheata ar an Board seo a léamh.} two {Níorbh fhéidir # gheata ar an Board seo a léamh.} few {Níorbh fhéidir # gheata ar an Board seo a léamh.} many {Níorbh fhéidir # ngeata ar an Board seo a léamh.} other {Níorbh fhéidir # geata ar an Board seo a léamh.}}",
  "usage.waits.unscoped":
    "{n, plural, one {Ní thaifeadann # gheata tionscadal agus ní chomhairtear é, is cuma cathain a iarradh é: ní féidir é} two {Ní thaifeadann # gheata tionscadal agus ní chomhairtear iad, is cuma cathain a iarradh iad: ní féidir iad} few {Ní thaifeadann # gheata tionscadal agus ní chomhairtear iad, is cuma cathain a iarradh iad: ní féidir iad} many {Ní thaifeadann # ngeata tionscadal agus ní chomhairtear iad, is cuma cathain a iarradh iad: ní féidir iad} other {Ní thaifeadann # geata tionscadal agus ní chomhairtear iad, is cuma cathain a iarradh iad: ní féidir iad}} a chur i dtionscadal.",
  "verdicts.title": "Breithiúnais",
  "verdicts.reading": "Ag léamh bhreithiúnais an Board…",
  "verdicts.none":
    "Níl breithiúnas stóráilte do Board an tionscadail seo. Tugtar breithiúnas i Review, ar Task atá ag feitheamh ann.",
  "verdicts.noneListed": "Níorbh fhéidir aon bhreithiúnas ar Board an tionscadail seo a liostú.",
  "verdicts.total":
    "{n, plural, one {# bhreithiúnas} two {# bhreithiúnas} few {# bhreithiúnas} many {# mbreithiúnas} other {# breithiúnas}} ar Board an tionscadail seo, na cinn is nuaí ar dtús.",
  "verdicts.capped": "Na {shown} is nuaí as {n} breithiúnas ar Board an tionscadail seo.",
  "verdicts.unreadable":
    "{n, plural, one {Níorbh fhéidir # bhreithiúnas a léamh agus níl sé liostaithe.} two {Níorbh fhéidir # bhreithiúnas a léamh agus níl siad liostaithe.} few {Níorbh fhéidir # bhreithiúnas a léamh agus níl siad liostaithe.} many {Níorbh fhéidir # mbreithiúnas a léamh agus níl siad liostaithe.} other {Níorbh fhéidir # breithiúnas a léamh agus níl siad liostaithe.}}",
  "verdicts.unscoped":
    "{n, plural, one {Tá # bhreithiúnas ar Task nach dtaifeadann tionscadal agus níl sé liostaithe.} two {Tá # bhreithiúnas ar Task nach dtaifeadann tionscadal agus níl siad liostaithe.} few {Tá # bhreithiúnas ar Task nach dtaifeadann tionscadal agus níl siad liostaithe.} many {Tá # mbreithiúnas ar Task nach dtaifeadann tionscadal agus níl siad liostaithe.} other {Tá # breithiúnas ar Task nach dtaifeadann tionscadal agus níl siad liostaithe.}}",
  "verdicts.search": "Cuardaigh breithiúnais",
  "verdicts.search.placeholder": "Cuardaigh de réir Task, toraidh, nóta nó cé a rinne",
  "verdicts.matching": "meaitseálann {k} as {n}",
  "verdicts.noMatch": "Ní mheaitseálann aon bhreithiúnas an cuardach seo.",
  "verdicts.noMatch.capped": "Ní mheaitseálann aon cheann de na {shown} breithiúnas is nuaí an cuardach seo.",
  "verdicts.outcome.approve": "Faofa",
  "verdicts.outcome.sendBack": "Seolta ar ais",
  "verdicts.outcome.reject": "Diúltaithe",
  "verdicts.who.person": "Tusa",
  "verdicts.note.none": "gan nóta",
  "verdicts.column.task": "Task",
  "verdicts.column.outcome": "Breithiúnas",
  "verdicts.column.note": "Nóta",
  "verdicts.column.who": "Ag",
  "verdicts.column.when": "Cathain",
  "usage.cycles": "Cá fhad a thóg Task",
  "usage.cycles.about":
    "Gach Task óna chéad aistriú go In progress go dtína chéad aistriú go Done, san fhuinneog ama de réir na huaire a bhí sé déanta den chéad uair.",
  "usage.cycles.median":
    "Airmheán {time} ón gcéad tosú go dtí an chéad chríochnú, thar {n, plural, one {# Task} two {# Task} few {# Task} many {# Task} other {# Task}} a rinneadh den chéad uair san fhuinneog ama. Ní atosaíonn Seol ar ais an clog.",
  "usage.cycles.none": "Ní dhearnadh aon Task den chéad uair san fhuinneog ama.",
  "usage.cycles.noMedian":
    "{n, plural, one {Rinneadh # Task} two {Rinneadh # Task} few {Rinneadh # Task} many {Rinneadh # Task} other {Rinneadh # Task}} den chéad uair san fhuinneog ama, gan aon cheann acu tar éis a thosaithe, mar sin níl airmheán ann.",
  "usage.cycles.unstarted":
    "{n, plural, one {Rinneadh # gan é a thosú ar dtús agus níl am ar bith aige.} two {Rinneadh # gan iad a thosú ar dtús agus níl am ar bith acu.} few {Rinneadh # gan iad a thosú ar dtús agus níl am ar bith acu.} many {Rinneadh # gan iad a thosú ar dtús agus níl am ar bith acu.} other {Rinneadh # gan iad a thosú ar dtús agus níl am ar bith acu.}}",
  "usage.cycles.unreadable":
    "{n, plural, one {Tá aistriú nárbh fhéidir a léamh ag # Task ar an Board seo.} two {Tá aistriú nárbh fhéidir a léamh ag # Task ar an Board seo.} few {Tá aistriú nárbh fhéidir a léamh ag # Task ar an Board seo.} many {Tá aistriú nárbh fhéidir a léamh ag # Task ar an Board seo.} other {Tá aistriú nárbh fhéidir a léamh ag # Task ar an Board seo.}}",
  "usage.cycles.unscoped":
    "{n, plural, one {Ní thaifeadann # Task tionscadal agus ní chomhairtear é: ní féidir é} two {Ní thaifeadann # Task tionscadal agus ní chomhairtear iad: ní féidir iad} few {Ní thaifeadann # Task tionscadal agus ní chomhairtear iad: ní féidir iad} many {Ní thaifeadann # Task tionscadal agus ní chomhairtear iad: ní féidir iad} other {Ní thaifeadann # Task tionscadal agus ní chomhairtear iad: ní féidir iad}} a chur i dtionscadal.",
  "usage.routines": "Cad a rinne gnáthaimh",
  "usage.routines.about":
    "De réir an dáta a lasc nó a chaill gnáthamh é. Maidir leis an méid a lainseáil sé, léitear anois cé mhéad atá á gcoinneáil duit nó ar theip orthu, agus ní choinnítear iarratas thar atosú.",
  "usage.routines.none": "Níor lasc aon ghnáthamh san fhuinneog ama seo.",
  "usage.routines.some":
    "{n, plural, one {Lasc nó chaill # ghnáthamh} two {Lasc nó chaill # ghnáthamh} few {Lasc nó chaill # ghnáthamh} many {Lasc nó chaill # ngnáthamh} other {Lasc nó chaill # gnáthamh}} dáta san fhuinneog ama seo.",
  "usage.routines.count":
    "{fired} lasctha, {missed} caillte; {launched} lainseáilte, díobh sin {held} á gcoinneáil duit agus {failed} ar theip orthu; {refused} diúltaithe, {notStarted} nach bhféadfaí a thosú",
  "usage.routines.unfinished":
    "{n, plural, one {Níl deireadh taifeadta ag # lascadh agus ní chomhairtear é} two {Níl deireadh taifeadta ag # lascadh agus ní chomhairtear iad} few {Níl deireadh taifeadta ag # lascadh agus ní chomhairtear iad} many {Níl deireadh taifeadta ag # lascadh agus ní chomhairtear iad} other {Níl deireadh taifeadta ag # lascadh agus ní chomhairtear iad}} mar lasctha.",
  "usage.routines.unread":
    "{n, plural, one {Níorbh fhéidir # Thread lainseáilte a léamh, mar sin ní fios an bhfuil sé á choinneáil nó ar theip air.} two {Níorbh fhéidir # Thread lainseáilte a léamh, mar sin ní fios an bhfuil siad á gcoinneáil nó ar theip orthu.} few {Níorbh fhéidir # Thread lainseáilte a léamh, mar sin ní fios an bhfuil siad á gcoinneáil nó ar theip orthu.} many {Níorbh fhéidir # Thread lainseáilte a léamh, mar sin ní fios an bhfuil siad á gcoinneáil nó ar theip orthu.} other {Níorbh fhéidir # Thread lainseáilte a léamh, mar sin ní fios an bhfuil siad á gcoinneáil nó ar theip orthu.}}",
  "warden.ask": "Fiafraigh de Warden",
  "warden.asking": "Ag fiafraí de Warden…",
  "warden.asks": "Ritheann sé {cli} ar {store}.",
  "warden.asked": "Mar a d'fhreagair {cli} ó {store}.",
  "warden.noStore": "Níl aon stór Warden ag {store}. Tógann `node scripts/warden.mjs` ceann.",
  "warden.openRun": "Oscail a Run",
  "warden.coverage": "Clúdach de réir riachtanais, ó Warden",
  "warden.coverage.none": "Níl aon riachtanas sa stór.",
  "warden.unlinked": "Níl {keys} in aon rith sa stór",
  "warden.latest": "freagartha go deireanach ag {execution}",
  "warden.flaky": "Tástálacha guagacha, ó Warden",
  "warden.flaky.none": "Ní thugann Warden guagach ar aon tástáil sa stór.",
  "warden.flaky.flaky": "Guagach",
  "warden.flaky.quarantined": "Ar coraintín",
  "warden.flaky.events":
    "{n, plural, one {# imeacht coraintín} two {# imeacht coraintín} few {# imeacht coraintín} many {# n-imeacht coraintín} other {# imeacht coraintín}}",
  "usage.notDrawn": "Gan tarraingt fós",
  "usage.notDrawn.days": "Costas agus token in aghaidh an lae",
  "usage.notDrawn.days.why":
    "Ní deir gach tuairisc úsáide stóráilte an iomlán reatha nó babhta amháin atá ina comhaireamh, agus ní deir iomlán reatha cá raibh sé nuair a thosaigh lá, mar sin ní féidir na tuairiscí seo a shuimiú go hiontaofa de réir lae.",
  "usage.notDrawn.waits": "Cá fhad a d'fhan iarratais cead ó ghníomhairí",
  "usage.notDrawn.waits.why":
    "Ní thaifeadtar feitheamh ar fhaomhadh: níl freagra ar bith ceangailte leis an nóiméad a cuireadh a iarratas.",
  "usage.notDrawn.where":
    "Tá an fáth nach ríomhtar gach ceann, agus cad a d'athródh é sin, i specs/011-overview-insights/review-gate.md.",
  "app.terminal": "Teirminéal",
  "app.board": "Board",
  "app.agents": "Gníomhairí",
  "app.review": "Review",
  "app.history": "Stair",
  "app.graph": "Graph",
  "app.usage": "Úsáid",
  "app.diagnostics": "Diagnóisic",
  "app.settings": "Socruithe",
  "app.shellsEnd":
    "{n, plural, one {Cuirtear deireadh leis an mblaosc seo:} two {Cuirtear deireadh leis na blaoscanna seo:} few {Cuirtear deireadh leis na blaoscanna seo:} many {Cuirtear deireadh leis na blaoscanna seo:} other {Cuirtear deireadh leis na blaoscanna seo:}} {shells}.",
  "app.sentenceThen": "{first}. {second}",
  "app.cancel": "Cealaigh",
  "app.closePane": "Dún an pána",
  "app.replaceTab": "Cuir cluaisín ina ionad",
  "app.repository": "Stór",
  "app.connections": "Naisc",
  "app.close": "Dún",
  "app.finishedInAPaneYou": "Chríochnaigh {command} ({status}) i bpána nach bhfuil tú ag féachaint air",
  "app.andMore": ", agus {others} eile",
  "app.changeSetsToReview":
    "{n, plural, one {# thacar athruithe} two {# thacar athruithe} few {# thacar athruithe} many {# dtacar athruithe} other {# tacar athruithe}} le hathbhreithniú",
  "app.commandsStillRunningOldest": "{n} ordú fós ag rith, an ceann is sine: {masked}",
  "app.stillRunning": "Fós ag rith: {masked}",
  "app.aPaneInThisTab": "Tá deireadh le pána sa chluaisín seo",
  "app.expandGroup": "Leathnaigh an grúpa",
  "app.collapseGroup": "Laghdaigh an grúpa",
  "app.tabs": "· {members} cluaisín",
  "app.groupName": "Ainm an ghrúpa",
  "app.tabName": "Ainm an chluaisín",
  "app.colour": "Dath: {colour}",
  "app.renamed": "{shown} · athainmnithe",
  "app.named": "ainmnithe",
  "app.close2": "Dún {shown}",
  "app.closeTab": "Dún an cluaisín",
  "app.ownsTheGridNotRecording": "tá an ghreille aige: gan taifeadadh",
  "app.notFormingRuns": "gan ritheanna á ndéanamh",
  "app.recordingRunsNotDrawingThem": "ritheanna á dtaifeadadh, gan iad á dtarraingt",
  "app.recordingEveryLine": "gach líne á taifeadadh",
  "app.moreForAllOfThem": "{dropped} eile · {referenceChord} dóibh ar fad",
  "app.moreInSettingsUnderKeyboard": "{dropped} eile i Socruithe, faoi Méarchlár",
  "app.hide": "Folaigh",
  "app.cacheRead": "léamh taisce",
  "app.cacheWrite": "scríobh taisce",
  "app.theProgramNamedSelectionNot":
    "D'ainmnigh an clár an roghnúchán “{selection}”, ní an ghearrthaisce; níl ach gearrthaisce amháin ag macOS, mar sin scríobhtar ann ina ionad má cheadaíonn tú é.",
  "app.aProgramOnAskedTo": "D'iarr clár ar {where} {bytes} beart a scríobh chuig an ngearrthaisce.",
  "app.alwaysAllowFrom": "Ceadaigh i gcónaí ó {where}",
  "app.deny": "Diúltaigh",
  "app.allow": "Ceadaigh",
  "app.aShell": "blaosc",
  "app.thisPane": "an pána seo",
  "app.newTab": "Cluaisín nua",
  "app.newPane": "Pána nua",
  "app.newWindow": "Fuinneog nua",
  "app.noTabToGoTo": "Níl cluaisín {arg} le dul chuige; tá {n} sa stiall.",
  "app.theTurnWasNotInterrupted": "Níor idirbhriseadh an babhta, mar sin tá sé fós ag rith: {reason}",
  "app.openAProject": "Oscail tionscadal",
  "app.noProject": "gan tionscadal",
  "approvalSheet.thisLineHoldsCharactersThat":
    "Tá carachtair sa líne seo nach dtarraingíonn rud ar bith, mar sin ní hí go beacht an rud a bhfuil cuma uirthi: {unseenIn}.",
  "approvalSheet.whoAsked": "Cé a d'iarr",
  "approvalSheet.itReaches": "Sroicheann sé",
  "approvalSheet.stoppable": "Inchosctha",
  "approvalSheet.stoppable.yes": "is féidir",
  "approvalSheet.stoppable.no": "ní féidir",
  "approvalSheet.afterwards": "Ina dhiaidh sin",
  "approvalSheet.tervinCannotUndoItYour":
    "Ní féidir le Tervin é a chealú. Téann do fhreagra chuig an loga iniúchta, i Socruithe faoi Rules.",
  "approvalSheet.workingDirectory": "Comhadlann oibre",
  "approvalSheet.host": "Óstach",
  "approvalSheet.yourDecisionIsLogged":
    "Cibé rud a roghnaíonn tú, téann sé chuig an loga iniúchta mar do chinneadh, agus liostaíonn Socruithe aon cheann nárbh fhéidir leis a scríobh. Má cheadaíonn tú é seo, ceadaíonn tú an gníomh beacht seo agus gan aon cheann eile: ní hionann tá a rá le {asked} agus tá a rá le {other}.",
  "approvalSheet.tervinDidNotWorkThis":
    "Níor oibrigh Tervin é seo amach: ní líne ordaithe é an t-iarratas seo.",
  "approvalSheet.tervinCouldNotTellThe":
    "Níorbh fhéidir le Tervin a rá. Is ionadaíochtaí atá sa líne, mar sin cinntear cá ndíríonn sí nuair a ritear í.",
  "approvalSheet.nothingThisBuildCouldName": "Níl rud ar bith sa líne a d'fhéadfadh an tógáil seo a ainmniú.",
  "approvalSheet.pathsOutsideTheCopyOf": "Conairí lasmuigh den chóip den stór a tugadh don Thread seo.",
  "approvalSheet.pathsInsideTheCopyOf": "Conairí laistigh den chóip den stór a tugadh don Thread seo.",
  "blocksPanel.running": "Ag rith",
  "blocksPanel.noBlocksMatchThisFilter":
    "Ní mheaitseálann aon Block an scagaire seo. Glan an bosca cuardaigh thuas, nó múch na sliseanna taobh leis; d'fhéadfadh ceann ar bith díobh a bheith ag coinneáil an liosta seo folamh.",
  "blocksPanel.noBlocksYet": "Níl Block ar bith ann fós.",
  "blocksPanel.newTabInTheCommand": "Cluaisín nua i bpailéad na n-orduithe",
  "blocksPanel.opensAShellAndEach":
    "osclaíonn sé blaosc, agus is Block é gach ordú a ritheann tú inti. Teastaíonn comhtháthú blaoisce chuige sin: taispeánann Socruithe → Comhtháthú blaoisce an líne amháin a chuireann sé leis.",
  "blocksPanel.failing": "{failed} ag teip",
  "blocksPanel.passed": "d'éirigh le {passed}",
  "blocksPanel.runByAnAgentNot": "Rite ag gníomhaire, gan a bheith clóscríofa i bpána",
  "blocksPanel.agent": "gníomhaire",
  "blocksPanel.portsMentionedInOutput": "Poirt a luaitear san aschur",
  "blocksPanel.exit": "scoir {exitCode}",
  "blocksPanel.removeBookmark": "Bain an leabharmharc",
  "blocksPanel.bookmark": "Leabharmharc",
  "blocksPanel.bookmarked": "Leabharmharcáilte",
  "blocksPanel.copyCommand": "Cóipeáil an t-ordú",
  "blocksPanel.copyOutput": "Cóipeáil an t-aschur",
  "blocksPanel.typeThisCommandAtThe": "Clóscríobh an t-ordú seo ag leid an phána faoi fhócas, gan Return",
  "blocksPanel.noPaneIsFocusedSo":
    "Níl aon phána faoi fhócas, mar sin níl áit ar bith ann leis an ordú a chur.",
  "blocksPanel.theFocusedPaneHasNo":
    "Níl blaosc sa phána faoi fhócas ar féidir leis an bhfuinneog seo a shroichint, mar sin níor clóscríobhadh rud ar bith.",
  "blocksPanel.reRun": "Rith arís",
  "blocksPanel.note": "Nóta",
  "blocksPanel.addANoteSearchableIn": "Cuir nóta leis. Is féidir é a chuardach i Stair.",
  "blocksPanel.line": "líne {first}",
  "blocksPanel.linesTo": "línte {first} go {last}",
  "blocksPanel.line2": "Líne {n}",
  "blocksPanel.clickALineNumberTo":
    "Cliceáil uimhir líne chun nótáil a dhéanamh uirthi. Shift-cliceáil ar an dara ceann chun raon a chlúdach.",
  "blocksPanel.annotate": "Déan nótáil ar {describeRange}",
  "blocksPanel.annotation": "Nótáil",
  "blocksPanel.whatThisShows": "Cad a thaispeánann sé seo",
  "blocksPanel.save": "Sábháil",
  "blocksPanel.cancel": "Cealaigh",
  "blocksPanel.keptAgainstTheseLinesOf":
    "Coinnithe in aghaidh na línte seo d'aschur stóráilte an Block seo, mar sin tá sé anseo fós tar éis athlainseála, agus is féidir é a chuardach ó Stair de réir a ndeir sé.",
  "blocksPanel.theFullOutputCouldNot":
    "Níorbh fhéidir an t-aschur iomlán a léamh: {unreadable}. Is air a chomhairtear uimhreacha na línte, mar sin is é an réamhamharc stóráilte atá thuas agus níl rud ar bith anseo le nótáil.",
  "blocksPanel.thisOutputIsLinesThe":
    "Tá an t-aschur seo {n} líne. Tarraingítear gáitéar na línte suas le {aNNOTATABLELINES}, mar sin ní thairgtear nótáil a dhéanamh ar réigiún de anseo.",
  "blocksPanel.annotationsPointingPastTheEnd": "Nótálacha a dhíríonn thar dheireadh an aschuir seo",
  "blocksPanel.annotationsOnThisBlock": "Nótálacha ar an Block seo",
  "blocksPanel.trigger": "Truicear",
  "blocksPanel.removeTheAnnotationOn": "Bain an nótáil ar {where}",
  "blocksPanel.remove": "Bain",
  "blocksPanel.theProgramReportsDoneBy":
    "Tuairiscíonn an clár go bhfuil {percent}% déanta, de réir a chomhairimh féin",
  "blocksPanel.theProgramReportsItsOperation": "Tuairiscíonn an clár gur theip ar a oibríocht",
  "blocksPanel.theProgramReportsItsOperation2": "Tuairiscíonn an clár gur theip ar a oibríocht ag {percent}%",
  "blocksPanel.theProgramReportsItIs": "Tuairiscíonn an clár go bhfuil sé ar sos",
  "blocksPanel.theProgramReportsItIs2": "Tuairiscíonn an clár go bhfuil sé ar sos ag {percent}%",
  "blocksPanel.theProgramReportsActivityAnd":
    "Tuairiscíonn an clár gníomhaíocht agus níor luaigh sé méid, mar sin ní féidir céatadán a thaispeáint",
  "codeBlock.thisFenceIsNotClosed":
    "Níl an fál seo dúnta sa chomhad, mar sin taispeántar gach rud ina dhiaidh mar chód.",
  "commandHistory.moreLines":
    "… {n, plural, one {# líne eile} two {# líne eile} few {# líne eile} many {# líne eile} other {# líne eile}}",
  "commandHistory.thereIsNoPaneTo": "Níl aon phána ann le hordú a sheoladh chuige.",
  "commandHistory.theFocusedPaneHasNo":
    "Níl blaosc sa phána faoi fhócas ar féidir leis an bhfuinneog seo a shroichint, mar sin níor clóscríobhadh rud ar bith.",
  "commandHistory.commandHistory": "Stair orduithe",
  "commandHistory.searchEveryCommandYouHave": "Cuardaigh gach ordú a rith tú",
  "commandHistory.searchCommandHistory": "Cuardaigh stair orduithe",
  "commandHistory.noCommandYouRanIn":
    "Níl aon ordú a rith tú i {project} a mheaitseálann “{query}”. Múch “{project2} amháin” thíos chun gach tionscadal a chuardach.",
  "commandHistory.noCommandYouHaveRun": "Níl aon ordú a rith tú a mheaitseálann “{query}”.",
  "commandHistory.commandsAppearHereAsYou":
    "Feictear orduithe anseo de réir mar a ritheann tú iad, thar gach pána agus tionscadal.",
  "commandHistory.closeBelow": "Dún thíos",
  "commandHistory.returnsToThePane": "filleann sé ar an bpána.",
  "commandHistory.commandHistoryResults": "Torthaí stair orduithe",
  "commandHistory.thisFailedTheLastTime": "Theip air seo an uair dheireanach a rith tú é",
  "commandHistory.failedLastTime": "theip an uair dheireanach",
  "commandHistory.runs": "{uses} rith",
  "commandHistory.enterFillsThePromptWith":
    "Líonann Enter an leid leis an ordú mar théacs clóscríofa. Ní sheoltar aon Return leis; tá feidhm ag ceangail eochracha do bhlaoisce.",
  "commandHistory.onlyCommandsRunIn": "Orduithe a ritheadh i {project} amháin",
  "commandHistory.only": "{project} amháin",
  "commandHistory.close": "Dún",
  "commandPalette.waitingOnYou": "Ag feitheamh leat",
  "commandPalette.goTo": "Téigh go",
  "commandPalette.terminal": "Teirminéal",
  "commandPalette.show": "Taispeáin",
  "commandPalette.approve": "faomh {needs}",
  "commandPalette.answer": "Freagair: {needs}",
  "commandPalette.answer2": "Freagair {agent}: {needs}",
  "commandPalette.sleepyMode": "Sleepy Mode",
  "commandPalette.couldNotStartSleepyMode": "Níorbh fhéidir Sleepy Mode a thosú.",
  "commandPalette.openPreview": "Oscail réamhamharc",
  "commandPalette.enterAPortAHost":
    "Cuir isteach port, óstach agus port, nó seoladh localhost iomlán. Osclaíonn Return an leathanach ar an meaisín seo ina fhuinneog féin, nach gcoinníonn rud ar bith nuair a dhúnann sí.",
  "commandPalette.openInternetPage": "Oscail leathanach idirlín",
  "commandPalette.enterASitesHttpsAddress":
    "Cuir isteach seoladh https suímh. Osclaíonn Return é i bhfuinneog de do chuid féin: ní ligeann Tervin d'aon ghníomhaire é a oscailt, a léamh ná a thiomáint. Ní choinníonn sí rud ar bith nuair a dhúnann sí.",
  "commandPalette.openPreviewInASplit": "Oscail réamhamharc i scoilt",
  "commandPalette.enterAPortAHost2":
    "Cuir isteach port, óstach agus port, nó seoladh localhost iomlán. Osclaíonn Return an leathanach ar an meaisín seo i bpána taobh leis an gceann faoi fhócas. Ní choinníonn sé fianáin.",
  "commandPalette.openInternetPageInA": "Oscail leathanach idirlín i scoilt",
  "commandPalette.enterASitesHttpsAddress2":
    "Cuir isteach seoladh https suímh. Osclaíonn Return é i bpána taobh leis an gceann faoi fhócas: ní ligeann Tervin d'aon ghníomhaire é a oscailt, a léamh ná a thiomáint. Ní choinnítear fianáin ná an seoladh.",
  "commandPalette.tokenUseForThisPane": "Úsáid token don phána seo",
  "commandPalette.hasReportedTokens": "Thuairiscigh {title} {tokens} token.",
  "commandPalette.noAgentInTheFocused": "Níor thuairiscigh aon ghníomhaire sa phána faoi fhócas úsáid token.",
  "commandPalette.costReportedInThisWindow": "Costas tuairiscithe san fhuinneog seo",
  "commandPalette.noAgentInThisWindow":
    "Níor thuairiscigh aon ghníomhaire san fhuinneog seo costas. Tuairiscíonn an chuid is mó de na runtime token agus gan praghas.",
  "commandPalette.reportedByAgentsInThis":
    "{cost} tuairiscithe ag {n, plural, one {# ghníomhaire} two {# ghníomhaire} few {# ghníomhaire} many {# ngníomhaire} other {# gníomhaire}} san fhuinneog seo.",
  "commandPalette.machineLoad": "Ualach an mheaisín",
  "commandPalette.memory": "Cuimhne",
  "commandPalette.tervinCouldNotAskThis":
    "Níorbh fhéidir le Tervin an t-ualach a fhiafraí den mheaisín seo: {reason}",
  "commandPalette.toolVersions": "Leaganacha uirlisí",
  "commandPalette.tervinCouldNotAskThis2":
    "Níorbh fhéidir le Tervin a fhiafraí den mheaisín seo cé na leaganacha atá suiteáilte: {reason}",
  "commandPalette.whatThisPaneRunsIn": "Cad ina ritheann an pána seo",
  "commandPalette.tervinCouldNotAskWhat":
    "Níorbh fhéidir le Tervin a fhiafraí cad ina ritheann an pána seo: {reason}",
  "commandPalette.newTab": "Cluaisín nua",
  "commandPalette.newPane": "Pána nua",
  "commandPalette.newThread": "Thread nua",
  "commandPalette.openThread": "Oscail Thread, {title}",
  "commandPalette.newPane2": "Pána nua · {name}",
  "commandPalette.defaultForNewPanes": "réamhshocrú do phánaí nua",
  "commandPalette.commandHistory": "Stair orduithe",
  "commandPalette.savedCommands": "Orduithe sábháilte",
  "commandPalette.projectDirectoryTervin": "Comhadlann tionscadail: .tervin/",
  "commandPalette.thisProjectHasNone": "níl ceann ag an tionscadal seo",
  "commandPalette.enabled": "cumasaithe",
  "commandPalette.foundNotEnabled": "aimsithe · gan chumasú",
  "commandPalette.inTervin": "{workspaceDir} i .tervin/",
  "commandPalette.notEnabled": "· gan chumasú",
  "commandPalette.readingOnly": "· á léamh amháin",
  "commandPalette.jumpToADirectory": "Léim go comhadlann",
  "commandPalette.openADifferentProject": "Oscail tionscadal eile",
  "commandPalette.untilTheFocusedPaneMoves": "go mbogfaidh an pána faoi fhócas é",
  "commandPalette.findInTerminal": "Aimsigh sa teirminéal",
  "commandPalette.splitRight": "Scoilt ar dheis",
  "commandPalette.splitDown": "Scoilt síos",
  "commandPalette.undoLayoutChange": "Cealaigh athrú leagain amach",
  "commandPalette.redoLayoutChange": "Athdhéan athrú leagain amach",
  "commandPalette.zoomPane": "Zúmáil an pána",
  "commandPalette.hideTheContextInspector": "Folaigh an t-iniúchóir comhthéacs",
  "commandPalette.showTheContextInspector": "Taispeáin an t-iniúchóir comhthéacs",
  "commandPalette.arrangePanes": "Socraigh pánaí: {label}",
  "commandPalette.movePaneToTab": "Bog an pána go cluaisín: {tabDisplayTitle}",
  "commandPalette.swapPaneWithNext": "Babhtáil an pána leis an gcéad cheann eile",
  "commandPalette.detachPaneToNewTab": "Scar an pána go cluaisín nua",
  "commandPalette.goTo2": "Téigh go {label}",
  "commandPalette.historyCommandsRunsAndDecisions": "Stair: orduithe, ritheanna agus cinntí",
  "commandPalette.requestsTervinMade": "Iarratais a rinne Tervin",
  "commandPalette.inDiagnostics": "i nDiagnóisic",
  "commandPalette.specs": "Specs",
  "commandPalette.onTheBoard": "ar an Board",
  "commandPalette.runs": "Ritheanna",
  "commandPalette.inHistory": "i Stair",
  "commandPalette.commitGraph": "Graf na dtiomantas",
  "commandPalette.inReview": "i Review",
  "commandPalette.commitAndPush": "Tiomnaigh agus déan push",
  "commandPalette.compareWithABranchOr": "Cuir i gcomparáid le brainse nó tiomantas",
  "commandPalette.openAPullRequestFrom": "Oscail pull request ó bhrainse",
  "commandPalette.blameAFile": "Blame ar chomhad",
  "commandPalette.stashes": "Stashes",
  "commandPalette.rebaseABranch": "Déan rebase ar bhrainse",
  "commandPalette.checkpoints": "Seicphointí",
  "commandPalette.launchpad": "Launchpad",
  "commandPalette.decisionsTheLedger": "Cinntí, an Ledger",
  "commandPalette.promptHistory": "Stair leideanna",
  "commandPalette.checkTheLedgersSeal": "Seiceáil séala an Ledger",
  "commandPalette.inHistoryDecisions": "i Stair, Cinntí",
  "commandPalette.hideTheThreadsColumn": "Folaigh colún na Thread",
  "commandPalette.showTheThreadsColumn": "Taispeáin colún na Thread",
  "commandPalette.hideThePinnedAgentsPanel": "Folaigh painéal greamaithe na nGníomhairí",
  "commandPalette.showThePinnedAgentsPanel": "Taispeáin painéal greamaithe na nGníomhairí",
  "commandPalette.hideTheRepositoryBesideReview": "Folaigh an stór taobh le Review",
  "commandPalette.showTheRepositoryBesideReview": "Taispeáin an stór taobh le Review",
  "commandPalette.branchUpstreamAndAnyRebase": "brainse, upstream agus aon rebase nó cumasc",
  "commandPalette.hideTheAgentGraphDock": "Folaigh duga ghraf na ngníomhairí",
  "commandPalette.showTheAgentGraphDock": "Taispeáin duga ghraf na ngníomhairí",
  "commandPalette.showTheCodeMap": "Taispeáin léarscáil an chóid",
  "commandPalette.theGraphSurfacesCodeView": "radharc Cód dhromchla an Graph",
  "commandPalette.collapseTheSidebarToIcons": "Laghdaigh an barra taoibh go deilbhíní",
  "commandPalette.expandTheSidebar": "Leathnaigh an barra taoibh",
  "commandPalette.inAWindow1000pxOr": "i bhfuinneog 1000px nó níos leithne",
  "commandPalette.hideTheKeyboardHints": "Folaigh na leideanna méarchláir",
  "commandPalette.showTheKeyboardHints": "Taispeáin na leideanna méarchláir",
  "commandPalette.quickTerminalItsChordIn": "Teirminéal tapa: a theaglaim, i Socruithe",
  "commandPalette.triggersInSettings": "Truicir, i Socruithe",
  "commandPalette.terminalPalettesAndTheirEditor": "Pailéid an teirminéil agus a n-eagarthóir, i Socruithe",
  "commandPalette.renameTab": "Athainmnigh an cluaisín",
  "commandPalette.thisTabTakesTheName":
    "Glacann an cluaisín seo leis an ainm agus coinníonn sé é, is cuma cad a thugann an clár atá ann air féin. Athainmníonn Return é; dúnann Escape gan athainmniú. Chun an t-ainm a thabhairt ar ais don phána, athainmnigh an cluaisín sa stiall agus fág an réimse folamh.",
  "commandPalette.newNameForThisTab": "Ainm nua don chluaisín seo",
  "commandPalette.renamePane": "Athainmnigh an pána",
  "commandPalette.inTheWellsHeader": "i gceanntásc an tobair",
  "commandPalette.replaceThisTabWith": "Cuir {name} in ionad an chluaisín seo",
  "commandPalette.saveThisTabAsA": "Sábháil an cluaisín seo mar leagan amach",
  "commandPalette.theTabsAndPanesOf":
    "Cluaisíní agus pánaí an chluaisín seo, sábháilte faoi ainm. Sábhálann Return; dúnann Escape gan sábháil.",
  "commandPalette.nameForThisLayout": "Ainm don leagan amach seo",
  "commandPalette.keyboardReference": "Tagairt mhéarchláir",
  "commandPalette.welcomeToTervin": "Fáilte chuig Tervin",
  "commandPalette.openSettings": "Oscail na socruithe",
  "commandPalette.rebuildTheFileIndex": "Atóg innéacs na gcomhad",
  "commandPalette.agent": "Gníomhaire: {name}",
  "commandPalette.noRunnableCells": "gan chealla inrite",
  "commandPalette.actsOnTheFocusedPane":
    "Gníomhaíonn “{label}” ar an bpána faoi fhócas, agus níl ceann ar bith ann.",
  "commandPalette.nothingInThisWindowAnswers": "Ní fhreagraíonn rud ar bith san fhuinneog seo do “{label}”.",
  "commandPalette.commandOrSearch": "Ordú nó cuardach",
  "commandPalette.nothingIsSentWhileThe": "Ní sheoltar rud ar bith fad atá an bosca folamh.",
  "commandPalette.nothingMatchesAndThereIs":
    "Ní mheaitseálann rud ar bith “{query}”, agus níl pána faoi fhócas ann lena chur ann.",
  "commandPalette.nothingMatchesReturnTypesIt":
    "Ní mheaitseálann rud ar bith “{query}”. Clóscríobhann Return é ag leid an phána faoi fhócas. Ní sheoltar aon Return leis; tá feidhm ag ceangail eochracha do bhlaoisce.",
  "commandPalette.thePaletteCoversWhatIs":
    "Clúdaíonn an pailéad a bhfuil ag feitheamh leat, gníomhartha agus na teaglamaí atá ceangailte leo, dromchlaí, leagain amach, socruithe pánaí, cluaisíní, tascanna cúlra, próifílí gníomhairí, sreafaí oibre agus leabhair nótaí an tionscadail seo agus gach comhad, stair orduithe, ailiasanna, brainsí, na {rECENTCOMMITS} tiomantas is déanaí, óstaigh SSH agus naisc shábháilte. Níl ailt chabhrach ann: is í an tagairt mhéarchláir an t-aon doiciméad a sheolann Tervin.",
  "commandPalette.namesTervinInItsMessage": "{shortSha} · ainmníonn sé Tervin ina theachtaireacht",
  "completionMenu.shellCompletions": "Comhlánuithe blaoisce",
  "completionMenu.askingYourShell": "Ag fiafraí de do bhlaosc…",
  "completionMenu.of": "{n} as {n2}",
  "completionMenu.noCompletionsCameFromYour": "Níor tháinig aon chomhlánú ó do bhlaosc, mar sin rith Tervin",
  "completionMenu.andReadItsFlagsYou":
    "agus léigh sé a bhratacha. Chuir tusa é sin ar siúl i Socruithe. Níor sheol an fiafraí rud ar bith chuig an leid.",
  "completionMenu.yourOwnShellsCompletionAnswered":
    "D'fhreagair comhlánú do bhlaoisce féin, i gcomhadlann an phána seo; níor sheol an fiafraí rud ar bith chuig an leid. Ní sheolann Tervin sonraíochtaí comhlánaithe ar bith.",
  "completionMenu.toMoveToInsertAccepting":
    "↑↓ chun bogadh, ↵ chun ionsá. Má ghlacann tú le ceann, clóscríobhtar na carachtair atá ar iarraidh ag an leid. Ní sheoltar aon Return leo; tá feidhm ag ceangail eochracha do bhlaoisce.",
  "completionMenu.close": "Dún",
  "completionMenu.tervinRules": "Tervin Rules",
  "completionMenu.wholeLine": "an líne iomlán",
  "completionMenu.tervinRulesCouldNotRead": "Níorbh fhéidir le Tervin Rules an líne seo a léamh: {failed}",
  "completionMenu.aliasExpanded": "Ailias leathnaithe",
  "completionMenu.tervinRulesFoundNoCommand": "Ní bhfuair Tervin Rules ordú ar bith le haicmiú sa líne seo.",
  "completionMenu.tervinRulesGatesWhatAn":
    "Cuireann Tervin Rules geata ar a n-iarrann gníomhaire a rith. Ní chuireann sé geata air seo: má bhrúnn tú Return, seoltar an líne chuig do bhlaosc. Is iad na leibhéil seo a léann an t-aicmitheoir, ní cinneadh a rinne aon duine faoi.",
  "completionMenu.aLowGitCommandKeeps":
    "Coinníonn ordú git íseal an stair chianda, d'athruithe ar chomhaid rianaithe agus na tiomantais is féidir lena reflog a aisghabháil, faoi do chumraíocht git. Is féidir leis comhaid neamhairdithe nó neamhrianaithe a fhorscríobh fós, leagan atá ar an stáitse amháin a chur in áit, iontráil stash a chuir sé i bhfeidhm a bhaint, agus tiomantais nach gcoinníonn ach oibríocht atá ar siúl a chaitheamh amach.",
  "completionMenu.tervinDoesNotCompleteIn":
    "Ní dhéanann Tervin comhlánú i bpána a ritheann tmux. Déanann Tab a bhlaoisce féin é.",
  "completionMenu.tervinCannotReadThisPanes":
    "Ní féidir le Tervin líne ordaithe an phána seo a léamh, mar sin níl rud ar bith le comhlánú. Níl comhtháthú blaoisce luchtaithe ann, rud is gnách i bpána a osclaíodh ar",
  "completionMenu.orOnAShellTervin":
    "nó ar bhlaosc ar dúradh le Tervin gan instealladh a dhéanamh inti. Léitear ordú atá thar níos mó ná ró amháin ar an gcaoi chéanna.",
  "completionMenu.nothingIsTypedAtThe":
    "Níl rud ar bith clóscríofa ag an leid. Clóscríobh cuid d'ordú, ansin brúigh arís é.",
  "completionMenu.tervinCouldNotCompleteThis": "Níorbh fhéidir le Tervin an líne seo a chomhlánú: {reason}",
  "completionMenu.yourShellWasAskedAnd":
    "Fiafraíodh de do bhlaosc agus níor thairg sí rud ar bith don líne seo.",
  "connectionsPanel.here": "Anseo",
  "connectionsPanel.addAConnectionRenameIt":
    "Cuir nasc leis, athainmnigh é, déan dearmad air. Is é seo an t-eagarthóir.",
  "connectionsPanel.whileWorking": "Agus tú ag obair",
  "connectionsPanel.opensTheSameListsTo":
    "osclaíonn sé na liostaí céanna le roghnú astu. Níl ach ceann amháin de gach liosta ann, mar sin bíonn aon athrú a dhéantar anseo ann gan atosú.",
  "connectionsPanel.lookingForShellsHostsSessions": "Ag lorg blaoscanna, óstach, seisiún agus gléasanna…",
  "connectionsPanel.rename": "Athainmnigh",
  "connectionsPanel.forget": "Déan dearmad",
  "connectionsPanel.noneYet": "Gan cheann ar bith fós.",
  "connectionsPanel.name": "ainm",
  "connectionsPanel.onAnyConnectionBelowSaves":
    "ar aon nasc thíos, sábhálann sé anseo é faoi ainm de do chuid féin.",
  "connectionsPanel.noShellWasFoundOn": "Ní bhfuarthas blaosc ar bith ar an meaisín seo.",
  "connectionsPanel.rescan": "Scan arís",
  "connectionsPanel.belowLooksAgainIfIt":
    "thíos, féachann sé arís; mura bhfaigheann sé ceann fós, níl rud ar bith ag Tervin le pána a oscailt leis.",
  "connectionsPanel.readFromSshConfigTervin":
    "Léite ó ~/.ssh/config. Lainseálann Tervin do ssh féin, mar sin oibríonn óstaigh léime agus seoladh ar aghaidh an ghníomhaire mar atá siad cumraithe.{sftp}",
  "connectionsPanel.jumpsVia": "Léimeann trí {proxyJump}",
  "connectionsPanel.via": "trí {proxyJump}",
  "connectionsPanel.uses": "Úsáideann {identityFile}",
  "connectionsPanel.key": "eochair",
  "connectionsPanel.commandsRecordedOnInHistory": "Orduithe a taifeadadh ar {recordedName}, i Stair",
  "connectionsPanel.history": "stair",
  "connectionsPanel.runsMosh": "Ritheann: mosh {alias}",
  "connectionsPanel.noHostsInSshConfig": "Níl óstach ar bith i ~/.ssh/config. Feictear",
  "connectionsPanel.stanzaWithA": "alt le",
  "connectionsPanel.underItAppearsHereTervin":
    "faoi anseo; léann Tervin an comhad sin agus ní scríobhann sé riamh ann, mar sin cuir ceann ann agus",
  "connectionsPanel.below": "thíos.",
  "connectionsPanel.attached": "ceangailte",
  "connectionsPanel.attachAsTabs": "Ceangail mar chluaisíní",
  "connectionsPanel.detach": "Dícheangail",
  "connectionsPanel.defaultDistribution": "dáileadh réamhshocraithe",
  "connectionsPanel.secretsAreNeverShownTervin":
    "Ní thaispeántar rúin riamh. Taifeadann Tervin an comhad céannachta a ainmníonn óstach, agus ní thaifeadann sé a ábhar riamh.",
  "connectionsPanel.noneYetAnArrangementIs":
    "Gan cheann ar bith fós. Is éard is socrú ann na cluaisíní agus na pánaí ina bhfuil tú, sábháilte faoi ainm, agus ní féidir rud ar bith atá oscailte anseo a athoscailt.",
  "connectionsPanel.saveThisArrangement": "Sábháil an socrú seo",
  "connectionsPanel.belowRecordsTheTabsAnd":
    "thíos, taifeadann sé na cluaisíní agus na pánaí ina bhfuil tú, agus osclaíonn sé ar an gcaoi chéanna an chéad uair eile.",
  "connectionsPanel.nothingOpenHereCanBe":
    "Ní féidir rud ar bith atá oscailte anseo a athoscailt, mar sin níl rud ar bith le sábháil. Ní féidir pána ina bhfuil gníomhaire ag rith a atosú; tá a Thread i Stair.",
  "connectionsPanel.launch": "Lainseáil",
  "connectionsPanel.save": "Sábháil",
  "connectionsPanel.cancel": "Cealaigh",
  "connectionsPanel.commandFor": "Ordú do {title}",
  "connectionsPanel.aCommandSavedHereIs":
    "Clóscríobhtar ordú a shábháiltear anseo ar leid an phána sin nuair a osclaítear an socrú, agus an cúrsóir ina dhiaidh. Ní sheolann Tervin é.",
  "connectionsPanel.runsCommands": "ritheann sé {commands}",
  "connectionsPanel.typesCommands": "clóscríobhann sé {commands}",
  "connectionsPanel.panesInTabs":
    "{panes, plural, one {# phána} two {# phána} few {# phána} many {# bpána} other {# pána}} i {tabs, plural, one {# chluaisín} two {# chluaisín} few {# chluaisín} many {# gcluaisín} other {# cluaisín}}",
  "connectionsPanel.arrangementCanBeSaved":
    "Is féidir {panes, plural, one {# phána} two {# phána} few {# phána} many {# bpána} other {# pána}} i {tabs, plural, one {# chluaisín} two {# chluaisín} few {# chluaisín} many {# gcluaisín} other {# cluaisín}} a shábháil.",
  "connectionsPanel.runs": "Ritheann: {preview}",
  "connectionsPanel.startsIn": "Tosaíonn in",
  "connectionsPanel.thisSessionStartsWhereverThe":
    "Tosaíonn an seisiún seo cibé áit a chuireann an ceann eile thú, mar sin ní shocraíonn Tervin comhadlann dó.",
  "connectionsPanel.sshIsRunningPidStop":
    "Tá ssh ag rith (pid {pid}). Maraíonn Stop an próiseas sin; imíonn na seoltaí ar aghaidh leis.",
  "connectionsPanel.stopsTheSshProcessCarrying":
    "Stopann sé an próiseas ssh a iompraíonn seoltaí ar aghaidh {alias}",
  "connectionsPanel.stop": "Stop",
  "connectionsPanel.runsSshNOExitonforwardfailure": "Ritheann: ssh -N -o ExitOnForwardFailure=yes {alias}",
  "connectionsPanel.startForwards": "Tosaigh na seoltaí ar aghaidh",
  "connectionsPanel.aMultiplexedConnectionToIs": "Tá nasc ilphléacsaithe le {alias} oscailte cheana",
  "connectionsPanel.connected": "ceangailte",
  "connectionsPanel.msToConnect": "{connectMs} ms le ceangal",
  "connectionsPanel.refused": "diúltaithe",
  "connectionsPanel.noAnswer": "gan freagra",
  "connectionsPanel.unknownName": "ainm anaithnid",
  "connectionsPanel.notCheckable": "ní féidir a sheiceáil",
  "connectionsPanel.someBlocks": "roinnt Block",
  "connectionsPanel.blocksUnverified": "Blocks gan fíorú",
  "connectionsPanel.noBlocks": "gan Block",
  "connectionsPanel.isNotInTheAgent":
    "Níl {path} sa ghníomhaire eochracha, mar sin iarrfaidh an ceangal a phasfhrása. Cuir leis é le: ssh-add --apple-use-keychain {path2}",
  "connectionsPanel.keyNotLoaded": "eochair gan luchtú",
  "connectionsPanel.keyNotCheckable": "ní féidir an eochair a sheiceáil",
  "contextInspector.exit": "scoir {exitCode}",
  "contextInspector.failing": "{failed} ag teip",
  "contextInspector.passed": "d'éirigh le {passed}",
  "contextInspector.theInspectorFollowsTheThread":
    "Leanann an t-iniúchóir an Thread faoi fhócas. Tosaigh ceann ar dhromchla na nGníomhairí, nó roghnaigh ceann ansin, agus feicfear anseo é.",
  "contextInspector.nothingHasHappenedOnThis":
    "Níor tharla rud ar bith ar an Thread seo fós. Tarraingítear anseo, de réir mar a tharlaíonn siad, gach comhad a léann sé, gach ordú a ritheann sé agus gach cead a iarrann sé.",
  "contextInspector.noThreadInFocusSo": "Níl Thread faoi fhócas, mar sin níl gníomhaíocht le taispeáint.",
  "contextInspector.theSurfaceSwitcherAbove": "Athraitheoir na ndromchlaí thuas",
  "contextInspector.opensAgentsWhereAThread": "osclaíonn sé Gníomhairí, áit a dtosaíonn Thread.",
  "describeCommand.thereIsNoPaneTo": "Níl aon phána ann le hordú a sheoladh chuige.",
  "describeCommand.theFocusedPaneHasNo":
    "Níl blaosc sa phána faoi fhócas ar féidir leis an bhfuinneog seo a shroichint, mar sin níor clóscríobhadh rud ar bith.",
  "describeCommand.describeACommand": "Déan cur síos ar ordú",
  "describeCommand.describeWhatTheCommandShould": "Déan cur síos ar a mba cheart don ordú a dhéanamh",
  "describeCommand.lookingForModelEndpoints": "Ag lorg críochphointí samhla.",
  "describeCommand.tervinCouldNotFindOut":
    "Níorbh fhéidir le Tervin a fháil amach cé na críochphointí atá ag rith, mar sin ní féidir rud ar bith a fhiafraí fós.",
  "describeCommand.lookAgain": "Féach arís",
  "describeCommand.noEndpointOpenSettings":
    "Níl aon chríochphointe samhla ag freagairt, mar sin níl rud ar bith le fiafraí agus ní sheoltar rud ar bith. Tosaigh freastalaí áitiúil amhail LM Studio nó Ollama, nó cuir críochphointe leis i Socruithe, Gníomhairí: {control}.",
  "describeCommand.settingsInTheCommandPalette": "Socruithe i bpailéad na n-orduithe",
  "describeCommand.answeredBy": "Freagartha ag",
  "describeCommand.sendsOnlyWhatYouTyped":
    "Ní sheolann sé ach a chlóscríobh tú thuas, le treoir ag iarraidh líne amháin, chuig {displayName}, ag úsáid an chéad samhail a liostaíonn sé. Ní thairgtear anseo gníomhairí ar féidir leo gníomhú. Léadh an liosta nuair a osclaíodh an bosca seo.",
  "describeCommand.asking": "Ag fiafraí de {displayName}.",
  "describeCommand.didNotGiveALine": "Níor thug {displayName} líne: {reason}",
  "describeCommand.enterAsksEnterFillsThe":
    "Fiafraíonn Enter; líonann ⌘Enter an leid leis an líne mar théacs clóscríofa. Ní sheoltar aon Return leis; tá feidhm ag ceangail eochracha do bhlaoisce.",
  "describeCommand.noModelEndpointAnsweredSo":
    "Níor fhreagair aon chríochphointe samhla, mar sin níl aon duine le fiafraí de.",
  "describeCommand.typeWhatTheCommandShould": "Clóscríobh ar dtús cad ba cheart don ordú a dhéanamh.",
  "describeCommand.alreadyAsking": "Táthar ag fiafraí de {displayName} cheana.",
  "describeCommand.ask": "Fiafraigh",
  "describeCommand.thereIsNoLineTo": "Níl líne le líonadh fós: fiafraigh ar dtús.",
  "describeCommand.fillThePrompt": "Líon an leid",
  "describeCommand.close": "Dún",
  "directoryJump.thereIsNoPaneTo": "Níl pána ar bith ann a bhféadfaí a chomhadlann a athrú.",
  "directoryJump.jumpToADirectory": "Léim go comhadlann",
  "directoryJump.everyDirectoryAPaneHas": "Gach comhadlann a raibh pána inti",
  "directoryJump.directoryQuery": "Iarratas comhadlainne",
  "directoryJump.noDirectoryYouHaveVisited":
    "Níl aon chomhadlann ar thug tú cuairt uirthi a mheaitseálann “{query}”.",
  "directoryJump.directoriesAppearHereAsYou":
    "Feictear comhadlanna anseo de réir mar a théann tú iontu le cd.",
  "directoryJump.closeBelow": "Dún thíos",
  "directoryJump.returnsToThePane": "filleann sé ar an bpána.",
  "directoryJump.directories": "Comhadlanna",
  "directoryJump.thisDirectoryNoLongerExists": "Níl an chomhadlann seo ann a thuilleadh",
  "directoryJump.goneClickToForget": "imithe: cliceáil chun dearmad a dhéanamh",
  "directoryJump.visits":
    "{n, plural, one {# chuairt} two {# chuairt} few {# chuairt} many {# gcuairt} other {# cuairt}}",
  "directoryJump.rankedByHowOftenYou":
    "Rangaithe de réir cé chomh minic a théann tú ann agus cé chomh déanaí, ansin de réir a chlóscríobh tú. Líontar isteach",
  "directoryJump.andLeavesTheReturnTo":
    "agus fágtar an Return fút. Ní sheoltar aon Return leis; tá feidhm ag ceangail eochracha do bhlaoisce.",
  "directoryJump.close": "Dún",
  "fileExplorer.nothingHere": "Níl rud ar bith anseo.",
  "fileExplorer.dotfilesAreHidden": "Tá comhaid phoncacha i bhfolach.",
  "fileExplorer.dotfiles": "Comhaid phoncacha",
  "fileExplorer.aboveListsThem": "thuas, liostaíonn sé iad.",
  "fileExplorer.ignoredEntriesMayBeWithheld": "D'fhéadfaí iontrálacha neamhairdithe a choinneáil siar.",
  "fileExplorer.ignored": "Neamhairdithe",
  "fileExplorer.newTabInTheCommand": "Cluaisín nua i bpailéad na n-orduithe",
  "fileExplorer.opensAShellHere": "osclaíonn sé blaosc anseo.",
  "gitPanel.thisProjectIsNotA": "Ní stór git é an tionscadal seo.",
  "gitPanel.stageAll": "Cuir gach rud ar an stáitse",
  "gitPanel.unstageAll": "Bain gach rud den stáitse",
  "gitPanel.tervinNeverCommitsOnYour":
    "Ní thiomnaíonn Tervin riamh thar do cheann. Taispeánann Review go beacht cad a athraíodh, agus tiomnaíonn agus seolann sé é nuair a bhrúnn tú.",
  "gitPanel.conflicted": "I gcoinbhleacht",
  "gitPanel.staged": "Ar an stáitse",
  "gitPanel.unstaged": "Gan cur ar an stáitse",
  "gitPanel.untracked": "Neamhrianaithe",
  "gitPanel.detachedHead": "HEAD scoite",
  "gitPanel.noBranch": "gan bhrainse",
  "gitPanel.committingNowMeansSomethingDifferent":
    "{operationInProgress}. Ciallaíonn tiomnú anois rud éigin difriúil ó ghnáth-thiomantas.",
  "hostCopy.cancel": "Cealaigh",
  "keptShells.cancel": "Cealaigh",
  "keyReference.noActionAndNoChord":
    "Ní mheaitseálann gníomh ná teaglaim “{query}”. Liostaíonn sé seo ceangail Tervin féin; ní ceann díobh eochair a fhreagraíonn an bhlaosc.",
  "launchModal.agentProfile": "Próifíl gníomhaire",
  "launchModal.agentProfile2": "Próifíl gníomhaire{lane}",
  "launchModal.selectAnAgentProfile": "Roghnaigh próifíl gníomhaire",
  "launchModal.profiles": "Próifílí",
  "launchModal.model": "Samhail",
  "launchModal.thisRuntimePublishesNoModel":
    "Ní fhoilsíonn an runtime seo liosta samhlacha. Úsáideann an lainseáil samhail na próifíle féin, nó réamhshocrú an runtime.",
  "launchModal.model2": "Samhail{lane}",
  "launchModal.selectAModel": "Roghnaigh samhail",
  "launchModal.models": "Samhlacha",
  "launchModal.effort": "Dua{lane}",
  "launchModal.selectAnEffort": "Roghnaigh leibhéal dua",
  "launchModal.efforts": "Leibhéil dua",
  "launchModal.conversationalThisRuntimeWritesNo":
    "Comhrá amháin: ní scríobhann an runtime seo comhaid ar bith.",
  "launchModal.permissionMode": "· mód ceada {permissionMode}",
  "launchModal.everyCheckHeld": "d'éirigh le gach seiceáil",
  "launchModal.observedAtThrough": "{level}, breathnaithe ag {evidence} trí {destination}",
  "launchModal.configuredNotYetObserved": "cumraithe, gan bhreathnú fós: {note}",
  "launchModal.configuredNotYetObserved2": "cumraithe, gan bhreathnú fós",
  "launchModal.image": "Íomhá",
  "launchModal.docker": "Docker",
  "launchModal.network": "Líonra",
  "launchModal.agentInTheImage": "Gníomhaire san íomhá",
  "launchModal.whichPrinted": ", a chlóbhuail: {agentInImage}",
  "launchModal.git": "Git",
  "launchModal.gate": "Geata",
  "launchModal.widensReach": "Leathnaíonn sé an raon",
  "launchModal.isolationLevel": "Leibhéal leithlisithe",
  "launchModal.asTheRulesSay": "mar a deir na Rules",
  "launchModal.nowRunsIn": "Ritheann {name} {levelWord} anois, i {tier}",
  "launchModal.noRoleIn": "gan Role, i {tier}",
  "launchModal.thePermissionLevelPermissionMode":
    "D'athraigh an leibhéal ceada, an mód ceada, na gléasadh nó an leithlisiú tar éis an réamhamharc seo a tharraingt: {held}. Léigh arís iad sula lainseálann tú.",
  "launchModal.theLaunchAttemptIsStill": "Tá an iarracht lainseála fós ag filleadh.",
  "launchModal.waitingForTheLaunchPreview": "Ag feitheamh le réamhamharc na lainseála.",
  "launchModal.thePromptChangedAfterThis":
    "D'athraigh an leid tar éis an réamhamharc seo a tharraingt. Léigh arís é sula lainseálann tú.",
  "launchModal.theRolesToolsChangedAfter":
    "D'athraigh uirlisí an Role tar éis an réamhamharc seo a tharraingt. Léigh arís iad sula lainseálann tú.",
  "launchModal.startArenaRun": "Tosaigh rith Arena",
  "launchModal.startAgentRun": "Tosaigh rith gníomhaire",
  "launchModal.readPreviewAgain": "Léigh an réamhamharc arís",
  "launchModal.startingTheReviewedLaunchAttempt": "Ag tosú na hiarrachta lainseála athbhreithnithe…",
  "launchModal.readingTheLaunchPreview": "Ag léamh réamhamharc na lainseála…",
  "launchModal.baseBranch": "Bun-bhrainse",
  "launchModal.mainOrAnotherLocalBranch": "main nó brainse áitiúil eile",
  "launchModal.lanes": "Lánaí",
  "launchModal.eachLaneIsASeparate":
    "Is gníomhaire ar leith é gach lána ag úsáid a chuóta féin, ina chóip oibre féin, agus seoltar an leid chéanna chuige. Roghnaíonn tú ceann i Review; coinnítear na cinn eile go dtí do bhreithiúnas.",
  "launchModal.lane": "Lána {letter}",
  "launchModal.lane2": ", lána {letter}",
  "launchModal.roleRecordedOnTheTask": "Role a taifeadadh ar an Task",
  "launchModal.noRolesAreDefinedIn":
    "Níl Roles sainithe sa tionscadal seo, mar sin ní thaifeadann an lainseáil seo aon cheann. Sainíonn Socruithe → Casta → Roles ceann.",
  "launchModal.role": "Role",
  "launchModal.selectABaseBranch": "Roghnaigh bun-bhrainse",
  "launchModal.localBranches": "Brainsí áitiúla",
  "launchModal.branch": "Brainse",
  "launchModal.branchLine": "Brainse: {branch}",
  "launchModal.whereItRuns": "Cá ritheann sé",
  "launchModal.thisMachine2": "An meaisín seo",
  "launchModal.hostsInYourSshConfig": "Óstaigh i do chumraíocht ssh",
  "launchModal.repositoryPathOn": "Conair an stóir ar {alias}",
  "launchModal.nothingIsSentToUntil":
    "Ní sheoltar rud ar bith chuig {alias} go mbrúnn tú Lainseáil gníomhaire.",
  "launchModal.isolation": "Leithlisiú",
  "launchModal.unavailable": "Níl ar fáil",
  "launchModal.mounts": "Gléasadh: {mounts}",
  "launchModal.codeGraph": "Graf an chóid",
  "launchModal.giveThisAgentProofmeshsCode":
    "Tabhair uirlisí graf cóid Proofmesh don ghníomhaire seo (inléite amháin, áitiúil)",
  "launchModal.adds": "Cuireann leis: {adds}",
  "launchModal.baseCommit": "Bun-tiomantas",
  "launchModal.worktree": "Worktree",
  "launchModal.mounts2": "Gléasadh",
  "launchModal.none": "Gan aon cheann",
  "launchModal.writesInTheWorktree": "Scríobhann sa worktree",
  "launchModal.costBasis": "Bunús an chostais",
  "launchModal.mergeApproval": "Faomhadh cumaisc",
  "launchModal.host": "Óstach",
  "launchModal.repositoryThere": "Stór ansin",
  "launchModal.tmuxSession": "Seisiún tmux",
  "launchModal.commandLine": "Líne ordaithe",
  "launchModal.launchOnAHost": "Lainseáil ar óstach: {note}",
  "launchModal.scriptSentToShOn": "Script a sheoltar chuig sh ar {alias}",
  "launchModal.promptSentToEveryLane": "Leid a sheoltar chuig gach lána",
  "launchModal.promptSentToTheAgent": "Leid a sheoltar chuig an ngníomhaire",
  "launchModal.readTheNewPrompt": "Léigh an leid nua",
  "launchModal.readTheNewTools": "Léigh na huirlisí nua",
  "launchModal.readTheNewRestrictions": "Léigh na srianta nua",
  "launchModal.cancel": "Cealaigh",
  "launchModal.launchAgents": "Lainseáil {others} gníomhaire",
  "launchModal.launchAgent": "Lainseáil gníomhaire",
  "markdownView.viewing": "Ag féachaint ar {path}",
  "markdownView.savedBytesTo": "Sábháladh {bytes} beart chuig {path}. {unformatted}",
  "markdownView.thisFileIsEmpty": "Tá an comhad seo folamh.",
  "markdownView.switchTo": "Athraigh go",
  "markdownView.edit": "Eagar",
  "markdownView.toPutTheFirstLine": "chun an chéad líne a chur ann.",
  "markdownView.nothingCanBeAddedTo": "Ní féidir rud ar bith a chur leis anseo: {notWritable}",
  "markdownView.imageNotLoaded": "[níor lódáladh an íomhá",
  "museTrust.open": "Comhaid tionscadail do Muse",
  "museTrust.openWhy":
    "Féach cé acu de chomhaid an tionscadail seo is féidir le Muse a lódáil, agus socraigh an ligeann Tervin dó.",
  "museTrust.notLoaded":
    "Thosaigh Tervin Muse gan muinín sa tionscadal seo. Deir doiciméadacht Muse nach lódálann sé ansin scileanna, rialacha, crúcaí ná freastalaithe MCP an tionscadail.",
  "museTrust.allowed":
    "Thosaigh Tervin an Thread seo agus comhaid an tionscadail ceadaithe. Is é Muse féin a thuairiscíonn cad a rinne sé leo.",
  "museTrust.title": "Ligean do Muse comhaid an tionscadail seo a lódáil?",
  "museTrust.reading": "Na comhaid á léamh.",
  "museTrust.programs":
    "Is ríomhchláir iad crúcaí agus freastalaithe MCP. Má aontaíonn tú, is féidir le Muse iad a thosú le do chearta, agus ní fhiafraíonn Tervin díot sula ngníomhaíonn siad. Féadfaidh breiseán faoi .agents/ a chuid féin a thabhairt leis. Insíonn scileanna agus rialacha don ghníomhaire cad atá le déanamh.",
  "museTrust.flag":
    "Má aontaíonn tú, tosaíonn Tervin Muse le --trust-workspace san fhillteán seo, agus i gcóip oibre a dhéanann sé as, fad is gurb iad seo go díreach na comhaid. Coinnítear do fhreagra, agus seiceálann Tervin na comhaid arís ag gach tosú agus gach atosú. Ní athraíonn Thread atá ag rith anois.",
  "museTrust.limits":
    "An rud nach féidir le Tervin a chlúdach: ní fhoilsíonn Muse liosta iomlán den mhéid a lódálann sé, mar sin d'fhéadfadh sé comhad nach bhfuil anseo a léamh. Níl ríomhchlár a ainmníonn crúca nó freastalaí MCP ar an liosta, ná breiseán a suiteáladh ó áit eile. Is féidir le Muse comhad athraithe a léamh arís fad a bhíonn Thread ag rith.",
  "museTrust.folder": "Tosaíonn Muse in",
  "museTrust.repository": "Ainmnítear comhaid ó",
  "museTrust.digest": "Achoimre an liosta",
  "museTrust.files": "Comhaid ({count})",
  "museTrust.none": "Níor aimsigh Tervin aon chomhaid anseo a bhfuil sé ar eolas go lódálann Muse iad.",
  "museTrust.file": "{bytes} beart, SHA-256 {digest}",
  "museTrust.link": "sroichte trí nasc; is é {link} an comhad",
  "museTrust.hooks": "ainmníonn sé crúcaí: ríomhchláir is féidir le Muse a rith",
  "museTrust.servers": "ainmníonn sé freastalaithe MCP: ríomhchláir is féidir le Muse a thosú",
  "museTrust.unasked": "Níor aontaigh tú. Tosaíonn Tervin Muse anseo gan muinín sa tionscadal.",
  "museTrust.given": "D'aontaigh tú leis na comhaid seo go díreach ({at}).",
  "museTrust.through":
    "Tugadh an freagra sin do {project}. Má thógann tú ar ais anseo é, cuirtear deireadh leis ansin freisin.",
  "museTrust.stale":
    "D'aontaigh tú ({at}), ach níl na comhaid mar an gcéanna anois, nó níorbh fhéidir cuid acu a léamh. Fad is atá sé sin amhlaidh ní áirítear do fhreagra, agus tosaíonn Tervin Muse anseo gan muinín sa tionscadal.",
  "museTrust.changed": "Athraithe: {path}",
  "museTrust.added": "Curtha leis: {path}",
  "museTrust.removed": "Bainte: {path}",
  "museTrust.problems": "Ní féidir leat aontú leis na comhaid seo, mar:",
  "museTrust.agree": "Aontaigh leis na comhaid seo",
  "museTrust.withdraw": "Tóg mo fhreagra ar ais",
  "museTrust.decline": "Ná haontaigh",
  "museTrust.close": "Dún",
  "museTrust.again": "Léigh na comhaid arís",
  "museTrust.answering": "Na comhaid á seiceáil arís sula gcoinnítear do fhreagra.",
  "notebook.isStillBeingSavedIt": "Tá {path} á shábháil fós. Osclófar é nuair a bheidh sé sin déanta.",
  "notebook.wroteBytesTo": "Scríobhadh {bytes} beart chuig {path}.",
  "notebook.noRunsOutputWentInto": "Ní dheachaigh aschur aon rith isteach ann.",
  "notebook.whatRunsPrintedIsIn":
    "{n, plural, one {Tá an méid a chlóbhuail # rith} two {Tá an méid a chlóbhuail # rith} few {Tá an méid a chlóbhuail # rith} many {Tá an méid a chlóbhuail # rith} other {Tá an méid a chlóbhuail # rith}} sa chomhad.",
  "notebook.recordedRunsAreNamedIn":
    "{n, plural, one {Ainmnítear # rith taifeadta ann gan aschur, mar nach bhfuil ar an meaisín seo an méid a chlóbhuail sé.} two {Ainmnítear # rith taifeadta ann gan aschur, mar nach bhfuil ar an meaisín seo an méid a chlóbhuail siad.} few {Ainmnítear # rith taifeadta ann gan aschur, mar nach bhfuil ar an meaisín seo an méid a chlóbhuail siad.} many {Ainmnítear # rith taifeadta ann gan aschur, mar nach bhfuil ar an meaisín seo an méid a chlóbhuail siad.} other {Ainmnítear # rith taifeadta ann gan aschur, mar nach bhfuil ar an meaisín seo an méid a chlóbhuail siad.}}",
  "notebook.thereIsNoPaneTo": "Níl pána ar bith ann le cill a rith ann.",
  "notebook.thisCellReadsHereAnd":
    "Léann an chill seo “{command}” anseo agus tá “{command2}” sa chomhad anois. Níor seoladh rud ar bith. Sábháil an leabhar nótaí seo, nó oscail arís é chun a bhfuil sa chomhad a fheiceáil.",
  "notebook.notebooks": "Leabhair nótaí",
  "notebook.tervinNotebooksIn": ".tervin/notebooks/ i {projectRoot}",
  "notebook.close": "Dún",
  "notebook.isStillBeingSavedSo":
    "Tá {path} á shábháil fós, mar sin níor cruthaíodh leabhar nótaí den ainm sin.",
  "notebook.readingThisProjectsNotebooks": "Ag léamh leabhair nótaí an tionscadail seo…",
  "notebook.thisProjectHasNoNotebooks": "Níl leabhair nótaí ag an tionscadal seo.",
  "notebook.newNotebook": "Leabhar nótaí nua",
  "notebook.belowWritesOneAMarkdown": "thíos, scríobhann sé ceann: comhad markdown in",
  "notebook.committedToTheRepositoryHolding":
    ", tiomanta chuig an stór, ina bhfuil prós agus cealla ordaithe a ritear ceann ar cheann.",
  "notebook.commands": "{n, plural, one {# ordú} two {# ordú} few {# ordú} many {# n-ordú} other {# ordú}}",
  "notebook.runsInList":
    "{n, plural, one {# rith} two {# rith} few {# rith} many {# rith} other {# rith}} taifeadta",
  "notebook.runsDropped":
    "Fágadh {n, plural, one {# tagairt rith níos sine} two {# thagairt rith níos sine} few {# thagairt rith níos sine} many {# dtagairt rith níos sine} other {# tagairt rith níos sine}} ar lár: coinníonn leabhar nótaí an cúpla ceann is déanaí in aghaidh na cille. Tá na Blocks féin sa stair fós.",
  "notebook.discoveryStoppedAtItsCap":
    "Stop an fionnachtain ag a theorainn, mar sin is cuid é seo de a bhfuil ann seachas é ar fad.",
  "notebook.newNotebookName": "Ainm an leabhair nótaí nua",
  "notebook.typeANameFirst": "Clóscríobh ainm ar dtús.",
  "notebook.thisNotebookHasNotBeen":
    "Níor scríobhadh an leabhar nótaí seo fós. Ritear cill mar atá sí sa chomhad, mar sin sábháil ar dtús é.",
  "notebook.hasNotFinishedTervinFollows":
    "Níor chríochnaigh “{name}”. Leanann Tervin seicheamh amháin ag an am.",
  "notebook.theFocusedPaneHasNo":
    "Níl blaosc ag rith sa phána faoi fhócas, mar sin níl rud ar bith ann le hordú a sheoladh chuige.",
  "notebook.line": "Líne {line}: {detail}",
  "notebook.thisNotebookIsEmpty": "Tá an leabhar nótaí seo folamh.",
  "notebook.edit": "Eagar",
  "notebook.belowAddsProseAndCommand":
    "thíos, cuireann sé cealla próis agus ordaithe leis; is ordú amháin é cill, a ritear ceann ar cheann.",
  "notebook.thisNotebookHasNotBeen2":
    "Níor scríobhadh an leabhar nótaí seo fós. Is den chomhad é easpórtáil, mar sin sábháil ar dtús é.",
  "notebook.exportToAFile": "Easpórtáil chuig comhad",
  "notebook.includeWhatEachRunPrinted": "Cuir san áireamh a chlóbhuail gach rith",
  "notebook.exportWritesTheMarkdownWhere":
    "Scríobhann Easpórtáil an markdown san áit a dhíríonn tú air ar an meaisín seo. Ní sheoltar rud ar bith áit ar bith.",
  "notebook.thisPutsWhatEachRun":
    "Cuireann sé seo a chlóbhuail gach rith sa chomhad easpórtáilte. Is minic a bhíonn comhartha, ainm óstaigh nó comhadlann baile san aschur; ní bhíonn sé riamh sa leabhar nótaí tiomanta.",
  "notebook.whatEachRunPrintedStays":
    "Fanann a chlóbhuail gach rith i stair na Blocks agus níl sé sa chomhad.",
  "notebook.theExportIsTheFile":
    "Is é an comhad ar an diosca an easpórtáil, mar sin níl rud ar bith gan sábháil anseo inti.",
  "notebook.notWrittenYetSavingRecords":
    "Gan scríobh fós. Taifeadann sábháil an prós agus tagairt do gach rith: id a Block, a chód scoir agus an t-am. Riamh a aschur.",
  "notebook.aCellIsPutTo":
    "Cuirtear cill faoi bhráid Tervin Rules, clóscríobhtar ag leid an phána faoi fhócas í, agus seoltar í. Fanann a gclóbhuaileann sí i stair na Blocks.",
  "notebook.nothingHereDiffersFromThe": "Níl rud ar bith anseo difriúil ón gcomhad.",
  "notebook.saving": "Ag sábháil…",
  "notebook.save": "Sábháil",
  "notebook.cancel": "Cealaigh",
  "notebook.run": "Rith",
  "notebook.ranJustNow": "Rith anois díreach: {status}",
  "notebook.exit": "· scoir {exitCode}",
  "notebook.notInTheFileUntil": ". Níl sé sa chomhad go sábhálann tú.",
  "notebook.recordedHere": "Taifeadta anseo:",
  "notebook.blockIsNotInThis":
    "Níl Block {blockId} i stair an mheaisín seo, mar sin ní féidir a chlóbhuail sé a thaispeáint. D'fhéadfadh an rith a bheith déanta ar mheaisín eile agus tar éis teacht anseo leis an gcomhad.",
  "notebook.showAllBytes": "Taispeáin na {outputBytes} beart ar fad",
  "notebook.commandCell": "Cill ordaithe",
  "notebook.runsRecorded":
    "· {n, plural, one {# rith} two {# rith} few {# rith} many {# rith} other {# rith}} taifeadta",
  "notebook.remove": "Bain",
  "notebook.addProse": "Cuir prós leis",
  "notebook.addCommandCell": "Cuir cill ordaithe leis",
  "notebook.theFileIsMarkdownProse":
    "Is markdown é an comhad: scríobhtar prós mar markdown agus is bloc fálaithe é gach cill ordaithe a mharcálann Tervin mar inrite. Fanann sé inléite in aon eagarthóir agus i bpull request.",
  "paneTree.remote": "cianda",
  "paneTree.processExitedClosesThisPane": "Tá deireadh leis an bpróiseas. Dúnann {closeChord} an pána seo.",
  "paneTree.processExited": "Tá deireadh leis an bpróiseas.",
  "paneTree.resizePanes": "Athraigh méid na bpánaí",
  "partnerSheet.reportedPassed": "{command}: tuairiscíodh gur éirigh leis",
  "partnerSheet.reportedFailed": "{command}: tuairiscíodh gur theip air",
  "pasteHistory.thereIsNoPaneTo": "Níl pána ar bith ann le greamú ann.",
  "pasteHistory.pasteHistory": "Stair ghreamaithe",
  "pasteHistory.searchWhatYouCopiedOr": "Cuardaigh a chóipeáil nó a ghreamaigh tú anseo",
  "pasteHistory.searchPasteHistory": "Cuardaigh stair ghreamaithe",
  "pasteHistory.pasteHistoryIsSwitchedOff":
    "Tá an stair ghreamaithe múchta i Socruithe, mar sin níl rud ar bith á choinneáil.",
  "pasteHistory.settingsUnderMoreInThe": "Socruithe, faoi Tuilleadh sa bharra taoibh,",
  "pasteHistory.opensTheSettingThatSwitches": "osclaíonn sé an socrú a chuireann ar siúl arís é.",
  "pasteHistory.nothingYouCopiedOrPasted":
    "Níl rud ar bith a chóipeáil nó a ghreamaigh tú anseo a mheaitseálann “{query}”.",
  "pasteHistory.whatYouCopyOrPaste":
    "Feictear anseo a chóipeálann nó a ghreamaíonn tú laistigh de Tervin. Ní fheictear rud ar bith a chóipeáiltear i bhfeidhmchlár eile: ní féidir le Tervin gearrthaisce an chórais a léamh, agus ní dhéanann sé faire uirthi.",
  "pasteHistory.closeBelow": "Dún thíos",
  "pasteHistory.returnsToThePane": "filleann sé ar an bpána.",
  "pasteHistory.pasteHistoryEntries": "Iontrálacha na staire greamaithe",
  "pasteHistory.enterPastesItAtThe":
    "Greamaíonn Enter é ag leid an phána mar a dhéanfadh ⌘V. Ní sheoltar aon Return leis. Coinnithe sa chuimhne amháin, {pASTEHISTORYCAP} iontráil ar a mhéad, agus imithe nuair a scoireann Tervin.",
  "pasteHistory.forgetEveryEntryNowRather": "Déan dearmad ar gach iontráil, anois seachas ag an scor",
  "pasteHistory.clear": "Glan",
  "pasteHistory.close": "Dún",
  "pathComplete.couldNotCompletePaths": "Níorbh fhéidir conairí a chomhlánú: {error}",
  "pathComplete.noFileMatchesTheIndex":
    "Ní mheaitseálann aon chomhad “{query}”. Siúlann an t-innéacs an tionscadal oscailte agus géilleann sé do .gitignore.",
  "pathComplete.typeToSearchTheProjects":
    "Clóscríobh chun comhaid an tionscadail a chuardach. Siúlann an t-innéacs an tionscadal oscailte agus géilleann sé do .gitignore.",
  "pathComplete.fileCompletions": "Comhlánuithe comhaid",
  "projectInstructions.cursorRules": "Rialacha Cursor",
  "projectInstructions.copilotInstructions": "Treoracha Copilot",
  "projectInstructions.windsurfRules": "Rialacha Windsurf",
  "projectInstructions.clineRules": "Rialacha Cline",
  "projectInstructions.aLocalModel": "Samhail áitiúil",
  "projectInstructions.couldNotReadTheProject": "Níorbh fhéidir an tionscadal a léamh: {error}",
  "projectInstructions.lookingForInstructionFiles": "Ag lorg comhaid treoracha…",
  "projectInstructions.instructionsInForce": "Treoracha i bhfeidhm",
  "projectInstructions.readingAs": "Á léamh mar",
  "projectInstructions.runtimeToReportReadershipFor": "Runtime chun a thuairisciú cad a léann sé",
  "projectInstructions.noInstructionFilesHere": "Níl comhaid treoracha anseo.",
  "projectInstructions.theNestedSearchWasCapped":
    "Cuireadh teorainn leis an gcuardach neadaithe; d'fhéadfadh cinn eile a bheith níos doimhne sa chrann. Léann an chuid is mó de ghníomhairí AGENTS.md ag fréamh an tionscadail.",
  "projectInstructions.anAgentsMdYouCommit":
    "Léann an chuid is mó de ghníomhairí, Claude Code agus Codex san áireamh, AGENTS.md a thiomnaíonn tú ag fréamh an tionscadail; liostaíonn Tervin a bhfuil ann agus ní scríobhann sé aon chuid de.",
  "projectInstructions.personalNotCommitted": "· pearsanta, gan tiomnú",
  "projectInstructions.theNestedSearchWasCapped2":
    "Cuireadh teorainn leis an gcuardach neadaithe, mar sin d'fhéadfadh níos mó ná é seo a bheith ann.",
  "projectInstructions.mcpServers": "Freastalaithe MCP",
  "projectInstructions.configuredInOtherToolsFiles":
    "Cumraithe i gcomhaid uirlisí eile. Ainmneacha amháin: ní léann Tervin ordú ná timpeallacht freastalaí anseo.",
  "projectInstructions.couldNotBeParsed": "níorbh fhéidir é a pharsáil: {error}",
  "projectInstructions.noServersConfigured": "níl freastalaithe cumraithe",
  "projectInstructions.couldBeAdopted": "D'fhéadfaí iad a ghlacadh",
  "projectInstructions.tervinSuppliesMcpServersTo":
    "Soláthraíonn Tervin freastalaithe MCP do ghníomhairí ACP, nach bhfuil cumraíocht dá gcuid féin acu. Cuireann cóipeáil ceann acu uirlisí le gníomhaire, mar sin ní ghlactar le rud ar bith go huathoibríoch: roghnaigh é faoi Socruithe, Gníomhairí, Freastalaithe MCP do ghníomhairí ACP.",
  "projectInstructions.from": "ó {source}",
  "projectInstructions.tervinAlreadyHasThisName": "· tá an t-ainm seo ag Tervin cheana",
  "projectInstructions.ignoredIsPresent": "déantar neamhaird de, tá {beside} ann",
  "projectInstructions.perHost": "Claude: {claude}. Codex: {codex}. Muse: {muse}.",
  "projectInstructions.read": "léite",
  "projectInstructions.ignored": "déantar neamhaird de",
  "projectInstructions.readAfterWorkspaceTrust": "léite tar éis muinín sa spás oibre",
  "projectInstructions.inForce": "i bhfeidhm",
  "projectInstructions.afterTrust": "tar éis muiníne",
  "projectInstructions.thisRuntimeDoesNotRead": "Ní léann an runtime seo an comhad seo.",
  "projectInstructions.notRead": "gan léamh",
  "projectInstructions.thisRuntimeReadsNoInstruction":
    "Ní léann an runtime seo comhaid treoracha ar bith, mar sin is féidir le Tervin an téacs a chur ar aghaidh chuige. Ní go huathoibríoch: athraíonn sé a ndúradh leis an ngníomhaire.",
  "projectInstructions.tervinCanPassIn": "Is féidir le Tervin é a chur ar aghaidh",
  "projectInstructions.tervinHasNoVerifiedEntry":
    "Níl iontráil fhíoraithe ag Tervin don runtime seo. D'fhéadfadh sé an comhad seo a léamh nó neamhaird a dhéanamh de, agus b'olca buille faoi thuairim ná é sin a rá.",
  "projectInstructions.unknown": "anaithnid",
  "projectInstructions.claudeCodeHardcodesClaudeMd":
    "Tá aimsiú CLAUDE.md / AGENTS.md códaithe go crua i Claude Code (fíoraithe i 2.1.352)",
  "projectInstructions.codexReadsAgentsMdAs": "Léann Codex AGENTS.md mar a chomhad treoracha",
  "projectInstructions.museReadsAgentsMdOr":
    "Léann Muse AGENTS.md, nó CLAUDE.md san áit nach bhfuil AGENTS.md taobh leis, agus ní léann ach nuair atá muinín curtha sa spás oibre (breathnaithe i 1.5.5)",
  "projectInstructions.geminiCliReadsGeminiMd": "Léann Gemini CLI GEMINI.md mar a chomhad comhthéacs",
  "projectInstructions.cursorReadsCursorrulesAndCursor": "Léann Cursor .cursorrules agus .cursor/rules/",
  "projectInstructions.copilotReadsGithubCopilotInstructions":
    "Léann Copilot .github/copilot-instructions.md",
  "projectInstructions.claudeCodeLoadsAgentsMd":
    "Ní lódálann Claude Code AGENTS.md leis féin ach san áit nach bhfuil CLAUDE.md ná CLAUDE.local.md sa tionscadal (ó 2.1.277; fíoraithe i 2.1.352). Lódálann CLAUDE.md a iompórtálann @AGENTS.md, nó socrú instructionFiles Claude, é fós, agus ní léann Tervin ceachtar acu",
  "projectInstructions.museReadsOneFilePer":
    "Léann Muse comhad amháin in aghaidh an fhillteáin, agus tagann AGENTS.md roimh CLAUDE.md (breathnaithe i 1.5.5)",
  "projectInstructions.yourHomeDirectorySoEvery": "do chomhadlann baile, mar sin gach tionscadal",
  "projectInstructions.projectRoot": "fréamh an tionscadail",
  "promptHistory.keptTheLastDaysOf":
    "Coinníodh na {days} lá deireanacha de stair na ngníomhairí agus baineadh {n} imeacht níos sine. Scriostar sa chúlra iontrálacha iniúchta atá níos sine ná sin. Níor baineadh do na Blocks.",
  "promptHistory.agentHistoryAndTheAudit":
    "Coinneofar stair na ngníomhairí agus an loga iniúchta gan teorainn.",
  "promptHistory.agentHistoryIsKeptFor":
    "Coinnítear stair na ngníomhairí ar feadh {days} lá, agus ní raibh ceann ar bith sean go leor le baint. Scriostar sa chúlra iontrálacha iniúchta atá níos sine ná sin.",
  "promptHistory.prompts": "Leideanna",
  "promptHistory.searching": "Ag cuardach…",
  "promptHistory.noMatches": "Níl toradh ar bith",
  "promptHistory.nothingRecordedYet": "Níor taifeadadh rud ar bith fós",
  "promptHistory.results":
    "{n, plural, one {# toradh} two {# thoradh} few {# thoradh} many {# dtoradh} other {# toradh}}",
  "promptHistory.you": "tusa",
  "promptHistory.searchWhatYouAskedAnd": "Cuardaigh a d'fhiafraigh tú, agus a d'fhreagair gníomhairí",
  "promptHistory.searchPrompts": "Cuardaigh leideanna",
  "promptHistory.nothingMatchesSearchCoversYour":
    "Ní mheaitseálann rud ar bith “{query}”. Clúdaíonn an cuardach do leideanna agus a d'fhreagair gníomhairí.",
  "promptHistory.noAgentPromptsRecordedYet": "Níor taifeadadh leid ghníomhaire ar bith fós.",
  "promptHistory.newThreadOnTheAgents": "Thread nua ar dhromchla na nGníomhairí",
  "promptHistory.startsAThreadItsPrompts":
    "tosaíonn sé Thread; coinnítear anseo a leideanna agus a fhreagraí agus is féidir iad a chuardach.",
  "promptHistory.projectThisWasAskedIn": "An tionscadal inar fiafraíodh é seo",
  "promptHistory.copy": "Cóipeáil",
  "promptHistory.loadThisPromptIntoThe":
    "Lódáil an leid seo i mbosca teachtaireachta na nGníomhairí. Ní sheoltar í.",
  "promptHistory.reuse": "Úsáid arís",
  "promptHistory.openThread": "Oscail an Thread",
  "promptHistory.tervinCouldNotReadHow":
    "Níorbh fhéidir le Tervin a léamh cá fhad a choinnítear stair na ngníomhairí, mar sin níl aon tréimhse marcáilte thíos. Ní scriosann socrú nach féidir leis a léamh rud ar bith. {retentionUnread}",
  "promptHistory.keepAgentHistoryFor": "Coinnigh stair na ngníomhairí ar feadh",
  "promptHistory.neverDeleteAgentHistoryOr": "Ná scrios stair na ngníomhairí ná iontrálacha iniúchta riamh",
  "promptHistory.deleteAgentEventsAndAudit":
    "Scrios imeachtaí gníomhairí agus iontrálacha iniúchta atá níos sine ná {days} lá",
  "promptHistory.thisCoversAgentHistorySaved":
    "Clúdaíonn sé seo stair na ngníomhairí, aschur sábháilte na bpánaí agus an loga iniúchta. Coinnítear orduithe, agus an t-aschur atá taifeadta ina gcuid bloc.",
  "proofmeshFresh.proofmeshReadingHowCurrentIts": "Proofmesh: á léamh cé chomh reatha is atá a snapshot.",
  "proofmeshFresh.stopKeepingItFresh": "Stop á choinneáil úr",
  "proofmeshFresh.keepItFresh": "Coinnigh úr é",
  "proofmeshFresh.runs": "Ritheann: {command}",
  "proofmeshFresh.proofmeshSaid": "Dúirt Proofmesh: {last}",
  "savedCommands.thereIsNoPaneTo": "Níl pána ar bith ann le hordú a sheoladh chuige.",
  "savedCommands.fillIn": "Líon isteach {name}",
  "savedCommands.saveACommand": "Sábháil ordú",
  "savedCommands.savedCommands": "Orduithe sábháilte",
  "savedCommands.searchSavedCommands": "Cuardaigh orduithe sábháilte",
  "savedCommands.searchSavedCommands2": "Cuardaigh orduithe sábháilte",
  "savedCommands.nothingSavedMatches": "Ní mheaitseálann rud ar bith sábháilte “{query}”.",
  "savedCommands.nothingYetSaveOne":
    "Níl rud ar bith sábháilte fós. {control} thíos, scríobhann sé ceann, agus na codanna a athraíonn ainmnithe: {example}.",
  "savedCommands.toFill": "{n} le líonadh",
  "savedCommands.forgetThisCommand": "Déan dearmad ar an ordú seo",
  "savedCommands.forget": "Déan dearmad",
  "savedCommands.enterFillsThePromptWith":
    "Líonann Enter an leid leis an ordú mar théacs clóscríofa. Ní sheoltar aon Return leis; tá feidhm ag ceangail eochracha do bhlaoisce.",
  "savedCommands.close": "Dún",
  "savedCommands.thisIsWhatWillBe": "Is é seo a chlóscríobhfar",
  "savedCommands.notFilledInOneWith":
    "{unfilled} gan líonadh isteach. Seoltar ceann a bhfuil réamhshocrú aige mar an réamhshocrú sin; seoltar ceann gan réamhshocrú mar a ionadchoinneálaí, mar atá scríofa.",
  "savedCommands.itIsTypedIntoThe":
    "Clóscríobhtar isteach sa phána é gan Return; tá feidhm ag ceangail eochracha do bhlaoisce.",
  "savedCommands.back": "Ar ais",
  "savedCommands.typeIntoThePane": "Clóscríobh isteach sa phána",
  "savedCommands.name": "Ainm",
  "savedCommands.commandNameThePartsThat": "Ordú. Ainmnigh na codanna a athraíonn:",
  "savedCommands.or": "nó",
  "savedCommands.whatItDoesOptional": "Cad a dhéanann sé (roghnach)",
  "savedCommands.noPartsToFillIn": "Níl codanna le líonadh; téann sé díreach isteach sa phána.",
  "savedCommands.youWillBeAskedFor": "Iarrfar ort: {unique}",
  "savedCommands.save": "Sábháil",
  "savedPrompts.nothingYetKeepOne":
    "Níl leid ar bith coinnithe fós. {control} thíos, scríobhann sé ceann, agus na codanna a athraíonn ainmnithe: {example}.",
  "savedPrompts.keepAPrompt": "Coinnigh leid",
  "searchOverlay.n1LongCommand": "1 ordú fada",
  "searchOverlay.longCommands": "{inPart} ordú fada",
  "searchOverlay.searchedInPart": ", {result} cuardaithe go páirteach",
  "searchOverlay.noMatch": "gan mheaitseáil{inPart}",
  "searchOverlay.stopped": "stoptha tar éis 2 shoicind",
  "searchOverlay.inCommands": "i {commands} ordú",
  "searchOverlay.andOnScreen": "{commands} agus ar an scáileán",
  "searchOverlay.regularExpression": "Slonn ionadaíochta",
  "searchOverlay.findInScrollback": "Aimsigh sa scrollback",
  "searchOverlay.findInTerminal": "Aimsigh sa teirminéal",
  "searchOverlay.noPane": "gan phána",
  "searchOverlay.matchCase": "Meaitseáil an cás",
  "searchOverlay.wholeWord": "Focal iomlán",
  "searchOverlay.previousMatch": "An mheaitseáil roimhe",
  "searchOverlay.previous": "Roimhe (⇧⏎)",
  "searchOverlay.nextMatch": "An chéad mheaitseáil eile",
  "searchOverlay.next": "Ar aghaidh (⏎)",
  "searchOverlay.closeFindInTerminal": "Dún aimsiú sa teirminéal",
  "searchOverlay.closeEsc": "Dún (Esc)",
  "terminalPane.onTheAlternateScreen": "ar an scáileán malartach",
  "terminalPane.aPaneWasReattachedIts": "Athcheanglaíodh pána{boundary}; tá a sheisiún fós ag rith.",
  "terminalPane.notEverythingCameBack": "Níor tháinig gach rud ar ais: {missing}.",
  "terminalPane.blocksResumeAtItsShells":
    "Atosaíonn Blocks ag an gcéad leid eile óna bhlaosc; ní thaifeadtar ordú atá ar siúl cheana.",
  "terminalPane.aCommandStartedInThis":
    "Thosaigh ordú sa phána seo gan marc deiridh leide roimhe. Tá Blocks fós á dtaifeadadh; ní féidir leis an tobar iad a tharraingt agus ní féidir an líne a chlóscríobhann tú a léamh.",
  "terminalPane.aPromptWasDrawnHere":
    "Tarraingíodh leid anseo agus lean aschur gan marc deiridh leide ná marc ordaithe eatarthu. Níl rud ar bith sa phána seo á thaifeadadh mar Block.",
  "terminalPane.theShellAtThisPrompt":
    "Marcálann an bhlaosc ag an leid seo a horduithe, ach níl síniú an phána seo ar na marcanna, mar sin ní thaifeadann Tervin iad. Oscail pána nua ar an meaisín seo le haghaidh Blocks.",
  "terminalPane.thisShellPrintedTheSecret":
    "Chlóbhuail an bhlaosc seo an rún a shíníonn a marcanna, mar sin ní thaifeadann Tervin rud ar bith eile anseo. Oscail pána nua le haghaidh Blocks.",
  "terminalPane.sshConfigResolvesTo": "Réitíonn `~/.ssh/config` {target} go {configuredTarget}.",
  "terminalPane.blocksAreNotFormingIn":
    "Níl Blocks á ndéanamh sa phána seo: tá `{command}` ag rith agus níor tháinig marc leide ar bith ón taobh istigh de.{resolved}",
  "terminalPane.thisPaneHasNoTerminal":
    "Níl teirminéal ag an bpána seo fós, mar sin níl rud ar bith le leideadh.",
  "terminalPane.hintModeIsNotAvailable":
    "Níl an mód leideanna ar fáil fad atá clár lánscáileáin ag rith: ní féidir na lipéid a tharraingt ansin.",
  "terminalPane.noLinkPathOrHash": "Níl nasc, conair ná hais ar an scáileán sa phána seo.",
  "terminalPane.thisPaneHasNoTerminal2":
    "Níl teirminéal ag an bpána seo fós, mar sin níl scrollback le bogadh tríd.",
  "terminalPane.viModeScrollbackIsNot":
    "Níl scrollback sa mhód vi ar fáil fad atá clár lánscáileáin ag rith: ní choinníonn an scáileán malartach scrollback.",
  "terminalPane.theseRowsWereNotCaptured": "níor gabhadh na rónna seo",
  "terminalPane.thisShell": "an bhlaosc seo",
  "terminalPane.commandsInThisPaneWill":
    "Ní ghabhfar orduithe sa phána seo mar Blocks: níl crúca blaoisce ag Tervin do {shell}.",
  "terminalPane.lostTheConnectionToThe":
    "Cailleadh an nasc le maoirseoir na bpánaí: {reason} Deir gach pána a bhí ina sheilbh sin agus tairgeann sé a sheisiún a lorg arís; níor tuairiscíodh rud ar bith mar scortha, mar nach bhfacthas rud ar bith ag scor.",
  "terminalPane.interactiveSession": "seisiún idirghníomhach",
  "terminalPane.localPty": "pty áitiúil",
  "terminalPane.tmuxCcOverSsh": "tmux -CC thar ssh",
  "terminalPane.on": "ar {host}: {cwd}",
  "terminalPane.alternateScreen": "scáileán malartach",
  "terminalPane.aProgramIsPaintingThe":
    "Tá clár ag péinteáil na greille ar fad; ní thaifeadtar rud ar bith fad atá sí aige.",
  "terminalPane.sessionEnded": "seisiún críochnaithe",
  "terminalPane.theProcessExitedNothingIs":
    "Tá deireadh leis an bpróiseas; ní thaifeadtar rud ar bith go dtosaíonn seisiún nua.",
  "terminalPane.noSessionYet": "gan seisiún fós",
  "terminalPane.tervinAskedForASession": "D'iarr Tervin seisiún anseo agus níor freagraíodh é.",
  "terminalPane.notRecordingCommands": "gan orduithe á dtaifeadadh",
  "terminalPane.somePromptMarks": "roinnt marcanna leide",
  "terminalPane.shellIntegrationOn": "comhtháthú blaoisce ar siúl",
  "terminalPane.tervinsHookIsLoadedHere":
    "Tá crúca Tervin luchtaithe anseo, mar sin is rith é gach ordú a thuairiscíonn sé.",
  "terminalPane.running": "{running} ag rith",
  "terminalPane.thisPaneReachesBeyondThis":
    "Sroicheann an pána seo thar an meaisín seo. Ní Tervin a lainseáil an t-iompar, mar sin ní féidir leis é a ainmniú.",
  "terminalPane.isRunningInThisPane":
    "Tá {runtimeId} ag rith sa phána seo. Osclaíonn sé seo taifead Tervin air, “{title}”.",
  "terminalPane.noBranch": "gan bhrainse",
  "terminalPane.mode": "Mód: {name}. {description}",
  "terminalPane.readingInputItDoesNot":
    "Ag léamh ionchur nach macallaíonn sé: scáileán gan sábháil, craoladh á choinneáil siar, greamú gan choinneáil",
  "terminalPane.searchScrollback": "Cuardaigh an scrollback",
  "terminalPane.noMatchFor": "Gan mheaitseáil do “{missed}”",
  "terminalPane.hjklMoveWBWords":
    "hjkl bog · w b focail · gg G foircinn · / cuardaigh · n an chéad cheann eile · v V roghnaigh · y cóipeáil · Esc fág",
  "terminalPane.finishedCommands": "· {finished} ordú críochnaithe",
  "terminalPane.recordingIsPausedThisProgram": "Tá an taifeadadh ar sos: tá an ghreille ag an gclár seo",
  "terminalPane.nothingIsInterceptedWhileThis":
    "Ní thascradh rud ar bith fad atá sé seo in airde, agus tagann liosta na ritheanna ar ais nuair a imíonn sé.",
  "terminalPane.jumpToBottom": "Léim go bun, {distance}",
  "terminalPane.jumpToBottom2": "Léim go bun",
  "terminalPane.connecting": "Ag ceangal",
  "terminalPane.disconnected": "Dícheangailte",
  "terminalPane.reconnect": "Ceangail arís",
  "terminalPane.controlModeEnded": "Tá deireadh leis an mód rialaithe",
  "terminalPane.nothingAboveIsUpdating": "{reason} Níl rud ar bith thuas á nuashonrú. {ended}",
  "terminalPane.connections": "Naisc",
  "terminalPane.startingANewSession": "Seisiún nua á thosú",
  "terminalPane.supervisorUnreachable": "Ní féidir an maoirseoir a shroichint",
  "terminalPane.whateverWasRunningHereIs":
    "Ní atosaítear cibé rud a bhí ag rith anseo, agus d'fhéadfadh sé a bheith fós ag rith áit nach bhfeiceann an fhuinneog seo é.",
  "terminalPane.nothingAboveIsUpdatingThe":
    "{reason} Níl rud ar bith thuas á nuashonrú. D'fhéadfadh an seisiún a bheith fós ag rith áit nach bhfeiceann an fhuinneog seo é, mar sin ní thuairiscítear rud ar bith mar scortha. Iarrann Athcheangail ar mhaoirseoir é",
  "terminalPane.startsAFreshShell": "tosaíonn sé blaosc úr",
  "terminalPane.runs": "ritheann {hostCommand}",
  "terminalPane.newSessionLeavingWhateverWas":
    "; Seisiún nua {hostCommand}, ag fágáil cibé rud a bhí ag rith san áit a bhfuil sé.",
  "terminalPane.reattach": "Athcheangail",
  "terminalPane.newSession": "Seisiún nua",
  "terminalPane.tervinNoLongerHasThe":
    "Níl an t-ordú a shroich an t-óstach ag Tervin a thuilleadh, mar sin ní féidir leis ceangal arís. Oscail an t-óstach arís ó Naisc.",
  "terminalPane.ended": "Chríochnaigh {command}.",
  "terminalPane.exitedWithStatus": "Scoir {command} le stádas {exitCode}.",
  "terminalPane.reconnectRunsItAgain": "{ended} Ritheann Ceangail arís an t-ordú an athuair: {nEWSESSION}",
  "terminalPane.runningAgain": "Ag rith {command} arís: {nEWSESSION}",
  "terminalPane.aNewShellOnThe":
    "blaosc nua ar an óstach, faoi bhun an aschuir thuas. Tá deireadh leis an nasc leis an gceann roimhe, agus ní aischuirtear rud ar bith thuas.",
  "terminalPane.copy": "Cóipeáil",
  "terminalPane.nothingSelected": "níl rud ar bith roghnaithe",
  "terminalPane.paste": "Greamaigh",
  "terminalPane.selectAll": "Roghnaigh gach rud",
  "terminalPane.select": "Roghnaigh {kind}",
  "terminalPane.openWithDefaultApplication": "Oscail leis an bhfeidhmchlár réamhshocraithe",
  "terminalPane.sendSelectionToAgent": "Seol an roghnúchán chuig gníomhaire",
  "terminalPane.searchInThisPane": "Cuardaigh sa phána seo",
  "terminalPane.renamePane": "Athainmnigh an pána",
  "terminalPane.clearTerminal": "Glan an teirminéal",
  "terminalPane.movePaneToTab": "Bog an pána go cluaisín: {tabDisplayTitle}",
  "terminalPane.confirmPaste": "Deimhnigh an greamú",
  "terminalPane.pasteLines": "Greamaigh {lines} líne?",
  "terminalPane.enablingBracketedPasteInYour":
    "Má chumasaíonn tú greamú idir lúibíní i do bhlaosc, baintear an leid seo.",
  "terminalPane.cancel": "Cealaigh",
  "terminalPane.confirmOpeningAPathOutside": "Deimhnigh oscailt conaire lasmuigh den tionscadal",
  "terminalPane.openAPathOutsideThe": "Oscail conair lasmuigh den tionscadal?",
  "terminalPane.opensInTheEditorYou": "Osclaítear san eagarthóir a roghnaigh tú i Socruithe.",
  "terminalPane.opensWithYourDefaultApplication":
    "Osclaítear leis an bhfeidhmchlár réamhshocraithe atá agat don chomhad seo.",
  "terminalPane.open": "Oscail",
  "themeEditor.defaultTextInTheWell": "Téacs réamhshocraithe sa tobar",
  "themeEditor.cursor": "Cúrsóir",
  "themeEditor.copy": "cóip de {name}",
  "themeEditor.thisIsNotAPalette": "Ní pailéad é seo fós.",
  "themeEditor.aSavedPaletteAlreadyHas":
    "Tá an id {id} ag pailéad sábháilte cheana, agus chuirfeadh sábháil an chinn seo ina áit. Tabhair a id féin don cheann seo, nó oscail an pailéad sin agus cuir in eagar é.",
  "themeEditor.writtenTo": "Scríofa chuig {path}",
  "themeEditor.theColoursOf": "dathanna {name}",
  "themeEditor.into": "isteach i {name}",
  "themeEditor.loadedFromNothingIsSaved":
    "{read}Lódáladh {editing} ó {picked}{editing2}. Ní shábháltar rud ar bith go sábhálann tú é.",
  "themeEditor.editing": "{name} á chur in eagar",
  "themeEditor.newPaletteFrom": "Pailéad nua ó {name}",
  "themeEditor.cancel": "Cealaigh",
  "themeEditor.saveChanges": "Sábháil na hathruithe",
  "themeEditor.saveAndApply": "Sábháil agus cuir i bhfeidhm",
  "themeEditor.name": "Ainm",
  "themeEditor.id": "Id",
  "themeEditor.drawnFor": "Tarraingthe le haghaidh",
  "themeEditor.aDarkBackground": "Cúlra dorcha",
  "themeEditor.aLightBackground": "Cúlra geal",
  "themeEditor.saysWhatTheseHuesWere":
    "Deir sé cad ina aghaidh a roghnaíodh na lí seo. Léitear pailéad a tarraingíodh do leathanach geal go híseal ar an teirminéal dorcha.",
  "themeEditor.note": "Nóta",
  "themeEditor.oneLineOnWhatThis": "Líne amháin faoi chuspóir an phailéid seo. Taispeántar sa roghnóir é.",
  "themeEditor.exportToAFile": "Easpórtáil chuig comhad",
  "themeEditor.importFromAFile": "Iompórtáil ó chomhad…",
  "themeEditor.deleteConfirm": "Scrios {name} · deimhnigh",
  "themeEditor.keepIt": "Coinnigh é",
  "themeEditor.deletePalette": "Scrios an pailéad",
  "themeEditor.previewTerminal": "Réamhamharc · teirminéal {name}",
  "themeEditor.oneColourIsNotA":
    "Tá dath amháin nach luach heics é fós, mar sin is é seo an pailéad iomlán deireanach.",
  "themeEditor.contrastCannotBeMeasuredUntil":
    "Ní féidir codarsnacht a thomhas go mbeidh gach dath ina luach heics.",
  "themeEditor.whatTheWellIsRead": "trína léitear an tobar, áit a bhfuil WCAG AA {aa}:1",
  "themeEditor.aProgramsOwnOutputUnreadable": "aschur an chláir féin, doléite faoi bhun {aaLarge}:1",
  "themeEditor.contrast": "Codarsnacht",
  "themeEditor.aWarningNotABlock": "Rabhadh, ní bac: sábháltar an pailéad ar an dá chaoi.",
  "themeEditor.ansiBlackIsExactlyThe":
    "is é dubh ansi go beacht an tobar, mar sin ní phéinteálann clár a líonann bloc leis rud ar bith",
  "themeEditor.measuredOnTheTerminalThe":
    "{name} · {ratio} · {ratio2} · tomhaiste ar theirminéal {name2}, an ceann atá i bhfeidhm",
  "themeEditor.paletteSlotsOnTheTerminal":
    "{n} sliotán pailéid ar theirminéal {name} · an ceann is laige {name2} ag {ratio} · {n2} faoi bhun WCAG AA, rud atá coitianta do na sliotáin gheala agus lag",
  "themeEditor.ansiBlackAFillRather":
    "dubh ansi · {ratio} · líonadh seachas dath téacs, mar sin tomhaistear é agus ní chomhairtear thuas é",
  "themeEditor.swatch": "swatch {key}",
  "threadPanel.noThreadOpenSendOne":
    "Níl Thread oscailte. Déan cur síos ar thasc sa bhosca teachtaireachta thíos agus seol é le {control}.",
  "threadPanel.theSendButton": "cnaipe Seol",
  "threadPanel.nothingHasHappenedOnThis": "Níor tharla rud ar bith ar an Thread seo fós.",
  "threadPanel.typesThisAtTheFocused":
    "Clóscríobhann sé seo ag leid an phána faoi fhócas. Ní sheoltar aon Return leis; tá feidhm ag ceangail eochracha do bhlaoisce.",
  "threadPanel.plan": "Plean",
  "threadPanel.resume": "Atosaigh",
  "threadPanel.tools": "Uirlisí",
  "threadPanel.edits": "Eagarthóireachtaí",
  "threadPanel.gate": "Geata",
  "threadPanel.cost": "Costas",
  "threadRecord.inProgress": "ar siúl",
  "threadRecord.toDo": "le déanamh",
  "tmuxSessions.detach": "Dícheangail",
  "tmuxSessions.cancel": "Cealaigh",
  "tmuxSessions.attachAsTabs": "Ceangail mar chluaisíní",
  "triggers.newTrigger": "Truicear nua",
  "triggers.yourTriggersCouldNotBe": "Níorbh fhéidir do thruicir a léamh: {unavailable}",
  "triggers.readingYourTriggers": "Ag léamh do thruicear…",
  "triggers.tervinStoresUpToTriggers":
    "Stórálann Tervin suas le {maxStored} truicear agus tá {n} ar an liosta seo cheana. Níor cuireadh rud ar bith leis.",
  "triggers.theLastSaveIsStill":
    "Tá an Sábháil deireanach á stóráil fós. Brúigh Sábháil arís a luaithe a bheidh.",
  "triggers.nothingWasSaved": "Níor sábháladh rud ar bith. {blank}",
  "triggers.nothingWasSaved2": "Níor sábháladh rud ar bith. {reason}",
  "triggers.nothingWasSaved3": "Níor sábháladh rud ar bith. {aboutTrigger}",
  "triggers.savedTriggersMatchingOutputNow":
    "Sábháilte. {n, plural, one {# truicear} two {# thruicear} few {# thruicear} many {# dtruicear} other {# truicear}} ag meaitseáil aschuir anois.",
  "triggers.theListNowShowsTheirs":
    "{reason} Taispeánann an liosta anois a gcuid siúd agus d'athruithe os a gcionn; seiceáil é, ansin Sábháil.",
  "triggers.matchingOutputNowOfStored":
    "{inForce} ag meaitseáil aschuir anois, as {n} atá stóráilte anseo agus {n2} sa tionscadal seo. Tiomsaítear suas le {maxEnabled} truicear atá curtha ar siúl ag an am; stóráiltear suas le {maxStored}.",
  "triggers.ofTheseAreSwitchedOn":
    "Tá {enabled} díobh seo curtha ar siúl agus tiomsaítear {maxEnabled} ag an am. Má shábhálann tú an liosta seo, fágtar an chuid eile ainmnithe agus gan rud ar bith á mheaitseáil acu.",
  "triggers.youHaveNoTriggers": "Níl truicear ar bith agat.",
  "triggers.addATrigger": "Cuir truicear leis",
  "triggers.belowWritesAPatternAnd":
    "thíos, scríobhann sé patrún agus ní scríobhann sé rud ar bith eile: ní ritheann rud ar bith agus ní sheoltar rud ar bith go n-iarrann gníomh é.",
  "triggers.save": "Sábháil",
  "triggers.changesHereAreNotSaved":
    "Ní shábháiltear na hathruithe anseo, agus níl rud ar bith á mheaitseáil acu go sábháiltear iad.",
  "triggers.isSwitchedOn": "Tá {name} curtha ar siúl",
  "triggers.close": "Dún",
  "triggers.edit": "Eagar",
  "triggers.remove": "Bain",
  "triggers.tervinCouldNotPutThis":
    "Níorbh fhéidir le Tervin an patrún seo a chur faoi bhráid an innill: {reason}",
  "triggers.editing": "“{name}” á chur in eagar",
  "triggers.name": "Ainm",
  "triggers.patternMatchedOneLineAt":
    "Patrún. Meaitseáiltear líne amháin ag an am, agus seichimh éalaithe bainte cheana, mar sin",
  "triggers.and": "agus",
  "triggers.areTheEndsOfThe": "foircinn na líne iad.",
  "triggers.sampleOutputPasteWhatA":
    "Aschur samplach. Greamaigh a chlóbhuail pána: scanann an t-inneall a ritheann pána an téacs seo, gan phána, gan chomhad agus gan phróiseas taobh thiar de.",
  "triggers.whatAMatchDoesChosen":
    "Cad a dhéanann meaitseáil, roghnaithe anseo. Meaitseálann truicear nach n-iarrann aon chuid de go ciúin.",
  "triggers.saySoInTheNotice": "Abair é sin sa ráille fógraí",
  "triggers.oneLineNamingThisTrigger":
    "Líne amháin a ainmníonn an truicear seo agus an líne a mheaitseáil sé, comhairthe suas seachas arís agus arís fad atá sé ag meaitseáil.",
  "triggers.noteTheMatchOnThe": "Breac an mheaitseáil ar an Block",
  "triggers.writesTheMatchedLineOnto":
    "Scríobhann sé an líne mheaitseáilte ar an Block inar rith an t-ordú. Teastaíonn Block uaidh: pána gan chomhtháthú blaoisce, nó ceann a osclaíodh díreach ar mheaisín eile, meaitseáiltear é agus níl rud ar bith ann le nóta a scríobh air.",
  "triggers.noOpenPaneIsForming":
    "Níl pána oscailte ar bith ag déanamh Blocks faoi láthair, mar sin níl áit ar bith ag nóta le tuirlingt.",
  "triggers.runACommand": "Rith ordú",
  "triggers.waitsForTheMatchedCommand":
    "Fanann sé go gcríochnaíonn an t-ordú meaitseáilte, ansin cuireann sé faoi bhráid Tervin Rules é mar ghníomhaí gan mhaoirseacht: ní chlóscríobhtar ag an leid é ach amháin má cheadaíonn riail nó duine é. Ní thosaíonn truicear a bhfuil rud á rith aige cheana arís é, agus diúltaítear de réir ainm do mheaitseáil i bpána gan teorainneacha ordaithe.",
  "triggers.startAThreadAboutThe": "Tosaigh Thread faoin meaitseáil",
  "triggers.waitsForTheMatchedCommand2":
    "Fanann sé go gcríochnaíonn an t-ordú meaitseáilte, ansin tosaíonn sé Thread amháin le do leid agus aschur an ordaithe sin ceangailte leis.",
  "triggers.attachTheOutputOfThe": "Ceangail aschur an ordaithe a mheaitseáil",
  "triggers.theOnlyThingOnThis":
    "An t-aon rud ar an leathanach seo a sheolann rud ar bith den mheaisín seo, agus an t-aon toiliú atá ann dó. Gan é ní thosaítear Thread ar bith.",
  "triggers.thisTriggerAlsoAsksTo": "Iarrann an truicear seo freisin {kept}.",
  "triggers.pasteOutputAboveToSee":
    "Greamaigh aschur thuas chun a fheiceáil cé na línte de a mheaitseálann an patrún seo.",
  "triggers.thePatternCompiledAndMatched":
    "Tiomsaíodh an patrún agus níor mheaitseáil sé líne ar bith den sampla seo, rud is freagra difriúil é ó phatrún nárbh fhéidir a thiomsú.",
  "triggers.matchingLines":
    "{n, plural, one {# líne a mheaitseálann} two {# líne a mheaitseálann} few {# líne a mheaitseálann} many {# líne a mheaitseálann} other {# líne a mheaitseálann}}",
  "triggers.theNumbersAreTheOnes":
    ". Is iad na huimhreacha na huimhreacha a chuireann Block ar línte, ag comhaireamh ón gcéad líne d'aschur.",
  "triggers.lineCutToWhatThe": "líne gearrtha go dtí a léann an scanóir",
  "triggers.furtherMatchesWereFoundAnd":
    "Aimsíodh {suppressed} meaitseáil eile agus níor liostaíodh iad. Patrún a shroicheann é sin i sampla greamaithe, sroicheann sé é in aghaidh fíoraschuir freisin.",
  "triggers.onlyTheHeadOfThis":
    "Níor scanadh ach ceann an tsampla seo. Tá an chuid eile níos faide ná mar a thástálann Tervin in aon iarracht amháin, mar sin ní dhéantar aon éileamh faoi ar an dá thaobh.",
  "triggers.thisProjectHasNoCommitted": "Níl truicir thiomanta ag an tionscadal seo. Is é atá iontu",
  "triggers.inTheRepositoryWhichTervin": "sa stór, a léann Tervin agus nach scríobhann sé riamh ann.",
  "triggers.openTheProjectDirectory": "Oscail comhadlann an tionscadail",
  "triggers.showsWhereItGoes": "taispeánann sé cá dtéann sí.",
  "triggers.offInTheFile": "múchta sa chomhad",
  "triggers.runs": "Ritheann: {command}",
  "triggers.startsAThread": "Tosaíonn sé Thread: {prompt}",
  "triggers.matchedCommandsOutputAttached": "(aschur an ordaithe mheaitseáilte ceangailte)",
  "triggers.noOutputAttachedSoNothing": "(gan aschur ceangailte, mar sin ní thosaíonn rud ar bith)",
  "triggers.asksToRunACommand":
    "Iarrann “{name}” ordú a rith agus tá a líne ordaithe folamh. Brúnn líne ordaithe fholamh Return ag leid cibé pána a mheaitseáil.",
  "triggers.asksToStartAThread":
    "Iarrann “{name}” Thread a thosú agus tá a leid folamh. Is é an leid an méid iomlán a sheolfaí.",
  "triggers.theNoteOnTheBlock": "an nóta ar an Block",
  "triggers.theOutputItAttachesTo": "an t-aschur a cheanglaíonn sé le Thread",
  "triggers.thePromptItWouldType": "an leid ag a gclóscríobhfadh sé a ordú",
  "triggers.noOpenPaneIsForming2":
    "Níl pána oscailte ar bith ag déanamh Blocks, mar sin {n, plural, one {níl rud ar bith ag} two {níl rud ar bith ag} few {níl rud ar bith ag} many {níl rud ar bith ag} other {níl rud ar bith ag}} {what} le greamú de. Tuairiscítear meaitseáil fós.",
  "universalSearch.anyTime": "Am ar bith",
  "universalSearch.pastDay": "Lá anuas",
  "universalSearch.pastWeek": "Seachtain anuas",
  "universalSearch.pastMonth": "Mí anuas",
  "universalSearch.theFiltersCouldNotBe":
    "Níorbh fhéidir {n, plural, one {an scagaire} two {na scagairí} few {na scagairí} many {na scagairí} other {na scagairí}} {named} a thógáil: {reasons} {n, plural, one {Tá sé} two {Tá siad} few {Tá siad} many {Tá siad} other {Tá siad}} ar iarraidh anseo mar gur theip ar léamh, ní mar nach bhfuil rud ar bith ann le roghnú.",
  "universalSearch.blocks": "Blocks",
  "universalSearch.noBlockMatchesBlocksNeed":
    "Ní mheaitseálann aon Block “{query}”. Teastaíonn comhtháthú blaoisce ó Blocks: rith ordú i dteirminéal agus is féidir a théacs, a aschur agus a chód scoir a chuardach anseo.",
  "universalSearch.prompts": "Leideanna",
  "universalSearch.noPromptOrReplyMatches":
    "Ní mheaitseálann aon leid ná freagra “{query}”. Fágtar réasúnaíocht gníomhaire amach as an innéacs d'aon ghnó, mar sin ní féidir frása nach raibh ach ansin a aimsiú.",
  "universalSearch.files": "Comhaid",
  "universalSearch.noFileMatchesTheIndex":
    "Ní mheaitseálann aon chomhad “{query}”. Siúlann an t-innéacs an tionscadal oscailte agus géilleann sé do .gitignore, mar sin ní chuardaítear comhad lasmuigh d'fhréamh an tionscadail, ná ceann a ndéanann git neamhaird de.",
  "universalSearch.commits": "Tiomantais",
  "universalSearch.noCommitMatchesSubjectsAuthor":
    "Ní mheaitseálann aon tiomantas “{query}”. Cuardaítear ábhair, ainmneacha údar agus tús sha, thar stair le déanaí an stóir seo.",
  "universalSearch.sessions": "Seisiúin",
  "universalSearch.noSessionMatches": "Ní mheaitseálann aon seisiún “{query}”.",
  "universalSearch.branch": "Brainse",
  "universalSearch.agent": "Gníomhaire",
  "universalSearch.host": "Óstach",
  "universalSearch.tag": "Clib",
  "universalSearch.thereIsNoFocusedPane": "Níl pána faoi fhócas ann chun “{command}” a chur ann.",
  "universalSearch.thisBuildDoesNotKnow":
    "Níl a fhios ag an tógáil seo cad a chuardaíonn an fhoinse “{source}”, mar sin ní féidir leis a rá cad a mheaitseálfadh anseo. Tá an t-óstach níos nuaí ná an comhéadan seo.",
  "universalSearch.typeToSearchWhatThe":
    "Clóscríobh chun cuardach a dhéanamh ar a bhfuil na pánaí oscailte a choinneáil, na horduithe a rith tú, leideanna agus freagraí gach Thread, ainmneacha agus téacs na gcomhad sa tionscadal seo, agus tiomantais an stóir seo.",
  "universalSearch.blocksPromptsFileNamesAnd":
    "{failure} Níor cuardaíodh Blocks, leideanna, ainmneacha comhad ná tiomantais.",
  "universalSearch.enterTypesACommandAt":
    "Clóscríobhann Enter ordú ag leid an phána faoi fhócas. Ní sheoltar aon Return leis; tá feidhm ag ceangail eochracha do bhlaoisce. Osclaíonn leid a Thread; osclaíonn líne scrollback an pána ina bhfuil sí, agus osclaíonn líne comhaid an comhad ansin.",
  "universalSearch.searching": "Ag cuardach…",
  "universalSearch.onlyWhatSThreadsRan":
    "Ní thaispeántar ach a rith Thread {agent}. Níl Thread ag ordú a chlóscríobh tú i ngnáthphána, mar sin níl sé anseo fiú má mheaitseálann sé.",
  "universalSearch.thereIsNoTableBehind":
    "Níl tábla ar bith taobh thiar díobh seo, mar sin ní hé an freagra céanna é agus “níor mheaitseáil rud ar bith”.",
  "universalSearch.undrawn":
    "Thuairiscigh an fhoinse seo {n, plural, one {# mheaitseáil} two {# mheaitseáil} few {# mheaitseáil} many {# meaitseáil} other {# meaitseáil}} agus níorbh fhéidir leis an tógáil seo {n, plural, one {í} two {iad} few {iad} many {iad} other {iad}} a tharraingt.",
  "universalSearch.notSearched": "gan chuardach",
  "universalSearch.matches":
    "{n, plural, one {# mheaitseáil} two {# mheaitseáil} few {# mheaitseáil} many {# meaitseáil} other {# meaitseáil}}",
  "universalSearch.soFar": "{counted} go dtí seo",
  "universalSearch.theMostAskedFor": "{counted} · an líon is mó a iarradh",
  "universalSearch.aPaneThatHasClosed": "pána atá dúnta",
  "universalSearch.open": "oscailte",
  "webPage.webPage": "leathanach gréasáin: {site}",
  "welcome.aTerminalFirstAgentsRun":
    "Teirminéal ar dtús. Ritheann gníomhairí taobh le do bhlaosc, agus coinníonn Tervin taifead ar a ndearna gach ceann díobh.",
  "welcome.whereAgentsAreStarted": "Áit a dtosaítear gníomhairí",
  "welcome.from": "Ó",
  "welcome.agents": "Gníomhairí",
  "welcome.n3OrACardOn": "(⌘3) nó cárta ar",
  "welcome.board": "Board",
  "welcome.n2AnAgentStartedThere":
    "(⌘2). Ritheann gníomhaire a thosaítear ansin faoi Tervin Rules, ina worktree git féin mura roghnaíonn tú comhadlann an tionscadail.",
  "welcome.anAgentYouTypeInto": "Gníomhaire a chlóscríobhann tú isteach i bpána tú féin, amhail",
  "welcome.isRecordedAsAThread":
    ", taifeadtar é mar Thread ach ní chuirtear geata air: feiceann Tervin a ndéanann sé agus ní féidir leis é a stopadh.",
  "welcome.whatObservedMeans": "Cad is brí le “breathnaithe”",
  "welcome.tervinSawTheActionAnd":
    "Chonaic Tervin an gníomh agus níorbh fhéidir leis é a stopadh. San áit a bhfanann runtime le freagra Tervin, deir an comhéadan faofa nó diúltaithe; san áit nach bhfanann, deir sé breathnaithe, agus ní deir sé faofa riamh.",
  "welcome.offUntilYouTurnThem": "Múchta go gcuireann tú ar siúl iad",
  "welcome.externalControl": "Rialú seachtrach:",
  "welcome.andApplescriptSettingsBridge": "agus AppleScript (Socruithe › Droichead)",
  "welcome.andProjectFilesOverMcp":
    ", agus comhaid tionscadail thar MCP, gach ceann lena lasc féin (Socruithe › Droichead)",
  "welcome.touchIdInFrontOf": "Touch ID os comhair faomhadh Ard agus Criticiúil",
  "welcome.bannersRaisedByAProgram": "Meirgí a ardaíonn clár i bpána (Socruithe › Fógraí)",
  "welcome.tokenUseCostMachineLoad":
    "Úsáid token, costas, ualach an mheaisín, leaganacha uirlisí, agus timpeallacht Python, leagan Node agus comhthéacs Kubernetes gach pána (Socruithe › Léamha)",
  "welcome.nothingLeavesThisMachineThat": "Ní fhágann rud ar bith an meaisín seo nár cheangail tú.",
  "workflows.isNotInAnExtension":
    "Níl {path} i mbreiseán atá in úsáid a thuilleadh. Léadh an liosta seo díreach anois.",
  "workflows.isNotInThisProjects":
    "Níl {path} i .tervin/ an tionscadail seo a thuilleadh. Léadh an liosta seo díreach anois.",
  "workflows.wroteBytesTo": "Scríobhadh {bytes} beart chuig {path}.",
  "workflows.thereIsNoPaneTo": "Níl pána ar bith ann le sreabhadh oibre a rith ann.",
  "workflows.workflows": "Sreafaí oibre",
  "workflows.tervinWorkflowsIn": ".tervin/workflows/ i {projectRoot}",
  "workflows.close": "Dún",
  "workflows.readingThisProjectsWorkflows": "Ag léamh sreafaí oibre an tionscadail seo…",
  "workflows.thisProjectHasNoWorkflows":
    "Níl sreafaí oibre ag an tionscadal seo. Is comhad YAML é ceann a thiomnaíonn tú chuig",
  "workflows.tervinReadsThatDirectoryAnd":
    ". Léann Tervin an chomhadlann sin agus ní scríobhann sé riamh inti.",
  "workflows.thisProjectsTervinHasChanged":
    "Athraíodh .tervin/ an tionscadail seo ó cumasaíodh é, mar sin ní féidir rud ar bith ann a thosú go mbeidh sé léite arís.",
  "workflows.thisProjectsTervinIsNot":
    "Níl .tervin/ an tionscadail seo cumasaithe, mar sin ní féidir rud ar bith ann a thosú go mbeidh na línte ordaithe léite.",
  "workflows.openProjectDirectory": "Oscail comhadlann an tionscadail",
  "workflows.discoveryStoppedAtItsCap":
    "Stop an fionnachtain ag a theorainn, mar sin is cuid é seo de a bhfuil ann seachas é ar fad.",
  "workflows.aWorkflowRunsInThe":
    "Ritheann sreabhadh oibre sa phána faoi fhócas, céim amháin ag an am. Téann gach céim trí Tervin Rules ar dtús, agus stopann an rith ag an gcéad cheann nach n-éiríonn leis. Scríobhann Easpórtáil an comhad san áit a dhíríonn tú air ar an meaisín seo.",
  "workflows.warpFormatOneCommand": "Formáid Warp · ordú amháin",
  "workflows.steps": "{n, plural, one {# chéim} two {# chéim} few {# chéim} many {# gcéim} other {# céim}}",
  "workflows.toFill": "{n} le líonadh",
  "workflows.exportToAFile": "Easpórtáil chuig comhad",
  "workflows.foundNotEnabledItsCommand":
    "Aimsithe · gan chumasú. Ní féidir a línte ordaithe a ullmhú go gcumasaítear .tervin/ an tionscadail seo.",
  "workflows.declaredUnderArgumentsAndUsed":
    "{unusedArguments} dearbhaithe faoi arguments: agus gan ordú ar bith á n-úsáid.",
  "workflows.keysThisBuildDoesNot": "Eochracha nach ngníomhaíonn an tógáil seo orthu: {unrecognised}",
  "workflows.valuesAreSubstitutedAsWritten":
    "Cuirtear luachanna in ionad mar atá scríofa agus ní chuirtear comharthaí athfhriotail orthu don bhlaosc. Is iad na horduithe féin an chéad scáileán eile, sula seoltar aon cheann díobh.",
  "workflows.back": "Ar ais",
  "workflows.showTheCommands": "Taispeáin na horduithe",
  "workflows.warpFormatOneCommandWhich": "Formáid Warp: ordú amháin, a éiríonn leis nó nach n-éiríonn.",
  "workflows.stepsInThisOrderThe":
    "{n} céim, san ord seo. Stopann an rith ag an gcéad cheann nach n-éiríonn leis.",
  "workflows.notFilledInTheyStay":
    "{unfilled} gan líonadh isteach. Fanann siad sna horduithe, mar sin teipeann ar chéim ag an leid seachas rith le hargóint ar iarraidh.",
  "workflows.hasNotFinishedTervinFollows":
    "Níor chríochnaigh “{name}”. Leanann Tervin seicheamh amháin ag an am, mar sin ní féidir an ceann seo a thosú go mbeidh an ceann sin thart.",
  "workflows.theFocusedPaneHasNo":
    "Níl blaosc ag rith sa phána faoi fhócas, mar sin níl rud ar bith ann le seicheamh a sheoladh chuige.",
  "workflows.eachStepIsPutTo":
    "Cuirtear gach céim faoi bhráid Tervin Rules, clóscríobhtar ag leid an phána faoi fhócas í, agus seoltar í. Stopann an rith ag an gcéad chéim nach n-éiríonn léi.",
  "workflows.lineOnHost":
    "Cuirtear an líne seo os do chomhair, agus ansin clóscríobhtar í ag an mblaosc ar {host}. Ní fheicfidh Tervin ar rith sí.",
  "workflows.nothingWillBeSubmittedWhile": "Ní sheolfar rud ar bith fad atá seicheamh eile ar siúl fós.",
  "workflows.thisPaneCannotReportWhat":
    "Ní féidir leis an bpána seo a thuairisciú cad a rinne céim, mar sin ní sheolfar rud ar bith chuige.",
  "workflows.hasNotFinished": "Níor chríochnaigh “{name}”.",
  "workflows.thisPaneCannotReportWhat2": "Ní féidir leis an bpána seo a thuairisciú cad a rinne céim.",
  "workflows.run": "Rith",
  "workflows.exit": "{status} · scoir {exitCode}",
  "workflows.inFlight": "ar bun",
  "workflows.notSubmitted": "gan seoladh",
  "workflows.waitingItsTurn": "ag fanacht lena sheal",
  "workflows.everyStepThatRanLeft":
    "D'fhág gach céim a rith Block sa phána seo, lena aschur agus a chód scoir.",
  "workflows.noBlockFromHost":
    "Ní insíonn rud ar bith ar {host} do Tervin cad a rinne líne, mar sin níl aon Block ná cód scoir ann.",
  "workflows.cancellingStopsTheNextStep":
    "Má chealaíonn tú, ní sheoltar an chéad chéim eile. Ní mharaítear céim atá ag rith sa phána cheana.",
  "workflows.backToWorkflows": "Ar ais go dtí na sreafaí oibre",
  "workflows.cancel": "Cealaigh",
  "workspaceDirectory.readingThisProjectsTervinDirectory":
    "Ag léamh chomhadlann .tervin/ an tionscadail seo…",
  "workspaceDirectory.thisProjectHasNoTervin":
    "Níl comhadlann .tervin/ ag an tionscadal seo. Is gnáthchomhadlann í ceann a thiomnaítear chuig an stór, ina bhfuil sreafaí oibre, leabhair nótaí, orduithe sábháilte agus cumraíochtaí lainseála a fhaigheann gach duine a oibríonn ar an stór.",
  "workspaceDirectory.thisProjectHasATervin":
    "Tá comhadlann .tervin/ ag an tionscadal seo agus níl rud ar bith inti fós. Is comhaid a thiomnaíonn tú chuici iad sreafaí oibre agus truicir; scríobhtar leabhair nótaí trí",
  "workspaceDirectory.newNotebook": "Leabhar nótaí nua",
  "workspaceDirectory.onTheNotebooksPanelTervin":
    "ar phainéal na Leabhar Nótaí. Léann Tervin an chomhadlann seo agus ní scríobhann sé riamh inti.",
  "workspaceDirectory.noProject": "gan tionscadal",
  "workspaceDirectory.holdsCharactersOutsidePrintableAscii":
    "Tá carachtair ann lasmuigh den ASCII inphriontáilte; d'fhéadfadh ord na tarraingthe a bheith difriúil ón ord clóscríofa.",
  "workspaceDirectory.holdsCharactersOutsidePrintableAscii2":
    "Tá carachtair ann lasmuigh den ASCII inphriontáilte; d'fhéadfadh ord na tarraingthe a bheith difriúil ón ord ina n-úsáidtear an chonair.",
  "workspaceDirectory.itsCodePointsInOrder": "A chódphointí, in ord",
  "workspaceDirectory.pane": "pána",
  "workspaceDirectory.writtenAs": "Scríofa mar",
  "workspaceDirectory.opensIn": "Osclaíonn in",
  "workspaceDirectory.waitingForTheHostTo":
    "Ag fanacht go ndéarfaidh an t-óstach cá dtéann an chomhadlann seo.",
  "workspaceDirectory.theRepository": "an stór",
  "workspaceDirectory.resolvedInsideAtTheLast":
    "Réitíodh laistigh de {root} ag an tseiceáil dheireanach sula dtosaíonn an bhlaosc, is é sin an fhuinneog seo ag fiafraí den óstach arís nuair a bhrúitear Oscail. Ní sheiceáiltear arís comhadlann a bogadh, a cuireadh ina háit nó a baineadh tar éis na seiceála sin.",
  "workspaceDirectory.theRootOf": "fréamh {root}",
  "workspaceDirectory.theRepositoryRoot": "fréamh an stóir",
  "workspaceDirectory.notResolvedAtThatCheck":
    "Níor réitíodh ag an tseiceáil sin, mar sin tosaítear an pána seo ag {root} ina ionad, conair nach seiceáiltear arís ach oiread tar éis seiceáil Oscail.",
  "workspaceDirectory.notTyped": "Gan clóscríobh",
  "workspaceDirectory.runs": "Ritheann",
  "workspaceDirectory.typedNotRun": "Clóscríofa, gan rith",
  "workspaceDirectory.aCommandWithACode":
    "Ní ritear ordú a bhfuil cód-phointe ann atá tarraingthe mar U+XXXX. Tairgtear ina theirminéal é, leis an gcarachtar féin.",
  "workspaceDirectory.eachCodePointDrawnAs":
    "Clóscríobhtar gach cód-phointe atá tarraingthe mar U+XXXX anseo mar an carachtar féin.",
  "workspaceDirectory.droppedFromTheFileA":
    "Fágtha ar lár ón gcomhad: {dropped}. Ní féidir le leagan amach tiomanta a roghnú cad a ritheann ná cad leis a ritheann sé, mar sin osclaítear an pána seo mar bhlaosc logála isteach.",
  "workspaceDirectory.theNewWorktree": "an worktree nua",
  "workspaceDirectory.theFolderYouChose": "an fillteán a roghnaigh tú",
  "workspaceDirectory.readingTheLayoutWasRefused": "Diúltaíodh an leagan amach a léamh:",
  "workspaceDirectory.askingWhereItsDirectoriesLead": "Diúltaíodh fiafraí cá dtéann a chomhadlanna:",
  "workspaceDirectory.nothingWasOpened": "Níor osclaíodh rud ar bith.",
  "workspaceDirectory.theLayoutFileChanged": "d'athraigh an comhad leagain amach",
  "workspaceDirectory.theRepositoryRootChanged": "d'athraigh fréamh an stóir",
  "workspaceDirectory.whereADirectoryLeadsChanged": "d'athraigh an áit a dtéann comhadlann",
  "workspaceDirectory.nothingWasOpenedSinceThis":
    "Níor osclaíodh rud ar bith: ó tarraingíodh an t-athbhreithniú seo, d'athraigh an tionscadal nó an rud a dtéann na freagraí chuige. Fiafraítear arís é thíos.",
  "workspaceDirectory.nothingWasOpened2": "Níor osclaíodh rud ar bith:",
  "workspaceDirectory.theProjectChangedFrom": "D'athraigh an tionscadal ó",
  "workspaceDirectory.changedTo": "go",
  "workspaceDirectory.sinceThisReviewWasDrawn":
    "ó tarraingíodh an t-athbhreithniú seo, mar sin níor osclaíodh rud ar bith. Léitear an t-athbhreithniú thíos arís don tionscadal ina bhfuil an fhuinneog.",
  "workspaceDirectory.whileOpenWasCheckingSo":
    "fad a bhí Oscail ag seiceáil, mar sin níor osclaíodh rud ar bith. Léitear an t-athbhreithniú thíos arís don tionscadal ina bhfuil an fhuinneog.",
  "workspaceDirectory.nothingWasOpenedSinceThis2":
    "Níor osclaíodh rud ar bith: ó tarraingíodh an t-athbhreithniú seo, {changed}. Léitear an t-athbhreithniú thíos arís óna bhfuil ann anois.",
  "workspaceDirectory.reviewOfACommittedLayout": "Athbhreithniú ar leagan amach tiomanta",
  "workspaceDirectory.layout": "Leagan amach",
  "workspaceDirectory.repositoryRoot": "Fréamh an stóir",
  "workspaceDirectory.readingTheLayoutAndAsking":
    "Ag léamh an leagain amach agus ag fiafraí den óstach cá dtéann a chomhadlanna…",
  "workspaceDirectory.openAsksTheHostAgain":
    "Fiafraíonn Oscail den óstach arís, agus ní osclaíonn sé iad seo ach amháin murar athraigh rud ar bith thuas. {count}",
  "workspaceDirectory.openAsksTheHostAgain2":
    "Fiafraíonn Oscail den óstach arís, agus ní osclaíonn sé na pánaí seo ach amháin murar athraigh rud ar bith thuas. Clóscríobhtar na horduithe agus fanann siad le Return.",
  "workspaceDirectory.askingTheHostAgain": "Ag fiafraí den óstach arís…",
  "workspaceDirectory.theHostDidNotSay":
    "Ní dúirt an t-óstach cá dtéann gach comhadlann, mar sin ní féidir rud ar bith a oscailt.",
  "workspaceDirectory.theTwoAnswersNamedDifferent":
    "D'ainmnigh an dá fhreagra fréamhacha stóir difriúla, mar sin ní féidir rud ar bith a oscailt.",
  "workspaceDirectory.nothingInThisLayoutCan": "Ní féidir rud ar bith sa leagan amach seo a oscailt.",
  "workspaceDirectory.back": "Ar ais",
  "workspaceDirectory.open": "Oscail",
  "panehead.pane": "pána {ordinal}",
  "panehead.paneName": "Ainm an phána",
  "command.esc": "esc",
  "dialog.close": "Dún",
  "sidebar.toggleSidebar": "Scoránaigh an barra taoibh",
  "contrast.aaLarge": "AA mór",
  "contrast.belowAaLarge": "faoi bhun AA mór",
  "ground.dark": "Dorcha",
  "ground.light": "Geal",
  "board.noAgent": "Gan ghníomhaire",
  "board.assignAgent": "Sann gníomhaire",
  "board.anAgentIsOnThis": "Tá gníomhaire ar an Task seo i Thread nach bhfuil ag an bhfuinneog seo.",
  "board.taskActions": "Gníomhartha Task",
  "board.role": "Role: {name}",
  "board.spec": "Spec",
  "board.reconnect": "Ceangail arís",
  "board.fetchBranch": "Faigh an brainse",
  "board.checksRunning": "Seiceálacha ag rith",
  "board.stoppedAt": "Stoptha ag {stoppedAt}",
  "board.sendBack": "Seol ar ais",
  "board.runChecksAgain": "Rith na seiceálacha arís",
  "board.openReview": "Oscail Review",
  "board.openTerminal": "Oscail teirminéal",
  "chart.noDataYetThisSeries":
    "Níl sonraí ar bith fós. Tosaíonn an tsraith seo a luaithe a thuairiscíonn runtime í.",
  "codeMap.noCargoTomlPackageJson":
    "Níl Cargo.toml, package.json, pnpm-workspace.yaml ná graphify-out/graph.json ag fréamh an tionscadail seo. Is iadsan na comhaid a léitear léarscáil astu, agus ní pharsálann Tervin féin aon chód foinseach, mar sin gan ceann níl rud ar bith le tarraingt.",
  "codeMap.noMapReadYetNothing":
    "Níor léadh léarscáil fós. Níor léadh ná níor ritheadh rud ar bith: deir gach foinse thuas cad a dhéanann sé nuair a bhrúnn tú í.",
  "diagnostics.diagnostics": "Diagnóisic",
  "diffView.saveLine": "Sábháil an líne",
  "diffView.saveLines": "Sábháil na línte",
  "diffView.removeLine": "Bain an líne",
  "diffView.removeLines": "Bain na línte",
  "diffView.cancel": "Cealaigh",
  "diffView.returnSavesEscapeGivesBack":
    "Sábhálann ⌘Return, tugann Escape ar ais. Osclaíonn Eagar go dtí seo, ar líne eile, na línte suas go dtí í.",
  "diffView.commentOnLine": "Trácht ar líne {n} ar thaobh {side}",
  "diffView.whatYouTyped": "A chlóscríobh tú",
  "diffView.changedSinceYouOpenedThis":
    "D'athraigh {name} ó d'oscail tú é seo. Níor sábháladh rud ar bith. Is é seo a chlóscríobh tú:",
  "diffView.discardIt": "Caith amach é",
  "diffView.editLinesTo": "Cuir línte {min} go {max} in eagar",
  "diffView.editLine": "Cuir líne {n} in eagar",
  "diffView.editToHere": "Eagar go dtí seo",
  "diffView.edit": "Eagar",
  "graph.running": "Ag rith",
  "graph.waiting": "Ag feitheamh",
  "graph.noPackagesOnThisMap": "Níl pacáistí ar an léarscáil seo",
  "graph.noAgentsRunning": "Níl gníomhairí ag rith",
  "graph.packagesAndDependencies":
    "{packages, plural, one {# phacáiste} two {# phacáiste} few {# phacáiste} many {# bpacáiste} other {# pacáiste}}, {dependencies, plural, one {# spleáchas} two {# spleáchas} few {# spleáchas} many {# spleáchas} other {# spleáchas}}",
  "graph.threadsAndHandoffs":
    "{n, plural, one {# Thread} two {# Thread} few {# Thread} many {# Thread} other {# Thread}}, {handoffs, plural, one {# aistriú taifeadta} two {# aistriú taifeadta} few {# aistriú taifeadta} many {# n-aistriú taifeadta} other {# aistriú taifeadta}}",
  "graph.rolesAndHandoffs":
    "{n, plural, one {# ról} two {# ról} few {# ról} many {# ról} other {# ról}}, {handoffs, plural, one {# aistriú taifeadta} two {# aistriú taifeadta} few {# aistriú taifeadta} many {# n-aistriú taifeadta} other {# aistriú taifeadta}}",
  "history.history": "Stair",
  "history.aboutTheseResults": "Maidir leis na torthaí seo",
  "history.slowestHere": "An ceann is moille anseo",
  "history.searchRunsOverCommandText": "Ritheann an cuardach thar théacs na n-orduithe",
  "history.and": "agus",
  "history.outputAShellsHistoryHolds":
    "aschur. Ní choinníonn stair blaoisce ach ar chlóscríobh tú, mar sin is féidir an bhratach a dheisigh tógáil sé mhí ó shin a aimsiú anseo agus ní in áit ar bith eile.",
  "lanes.arenaLanes": "Lánaí Arena",
  "lanes.picked": "Roghnaithe",
  "literal.codePoint": "cód-phointe {code}",
  "picker.filterModels": "Scag samhlacha",
  "previewGrantSheet.letAnAgentDriveThis": "Lig do ghníomhaire an réamhamharc seo a thiomáint",
  "previewGrantSheet.startOpensANewWindow":
    "Osclaíonn Tosaigh fuinneog nua ar an leathanach seo don Thread a roghnaíonn tú. Ní choinníonn sí rud ar bith agus níl sí sínithe isteach áit ar bith. Is féidir leis an ngníomhaire cliceáil, clóscríobh agus dul go leathanaigh eile ag",
  "previewGrantSheet.thePageCanSendWhat":
    ". Is féidir leis an leathanach an méid a chlóscríobhann an gníomhaire a sheoladh chuig an seoladh sin. Cuireann Stop anseo nó i mbarra na fuinneoige sin deireadh leis an seisiún agus dúnann sé é.",
  "previewGrantSheet.chooseARunningThread": "Roghnaigh Thread atá ag rith",
  "previewGrantSheet.noThreadIsRunning": "Níl Thread ar bith ag rith.",
  "previewGrantSheet.refuse": "Diúltaigh",
  "previewGrantSheet.starting": "Ag tosú…",
  "previewGrantSheet.start": "Tosaigh",
  "review.changeSet": "Tacar athruithe",
  "review.per": "De réir {reviewer}, {where}{severity}: {text} {cut}{state}.",
  "review.changeSets": "Tacair athruithe",
  "review.confirm": "Deimhnigh",
  "review.blame": "Blame",
  "review.fromReviewers": "Ó léirmheastóirí",
  "review.arguments": "Argóintí",
  "review.in": "I {cwd}",
  "review.filesSent": "Comhaid a sheoltar",
  "review.run": "Rith",
  "review.cancel": "Cealaigh",
  "review.stop": "Stop",
  "review.failingCase": "Cás teipe: {failingCase}",
  "review.evidence": "Fianaise: {evidence}",
  "review.verify": "Fíoraigh",
  "review.fillAPaneWithThe": "Líon pána leis an gcás teipe",
  "review.commentWithIt": "Trácht leis",
  "review.drop": "Caith ar leataobh",
  "review.comments": "Tráchtanna",
  "review.writeTheCommentFirst": "Scríobh an trácht ar dtús",
  "review.addComment": "Cuir trácht leis",
  "review.remove": "Bain",
  "review.includeItWhenSending": "Cuir san áireamh é agus é á sheoladh",
  "reviewCommit.whatGitPrinted": "A chlóbhuail git",
  "reviewCommit.copyOfTheRepo": "Cóip den stór",
  "reviewCommit.copiesOfTheRepo": "Cóipeanna den stór",
  "reviewCommit.commit": "Tiomnaigh",
  "reviewCommit.commitMessage": "Teachtaireacht thiomantais",
  "reviewCommit.writeAMessageFirst": "Scríobh teachtaireacht ar dtús.",
  "reviewCommit.push": "Push",
  "reviewCommit.commitsThatGo": "Tiomantais a théann",
  "reviewCommit.staged": "Ar an stáitse",
  "reviewCommit.compareWithABranch": "Cuir i gcomparáid le brainse",
  "reviewCommit.branches": "Brainsí",
  "reviewCommit.branchTagOrCommit": "Brainse, clib nó tiomantas",
  "reviewCommit.compare": "Cuir i gcomparáid",
  "reviewCommit.committedHere": "Tiomanta anseo",
  "reviewGit.overlap": "Forluí",
  "reviewGit.reach": "Raon",
  "reviewGit.confirm": "Deimhnigh",
  "reviewGit.cancel": "Cealaigh",
  "reviewGit.circuitBreaker": "Circuit-breaker",
  "reviewGit.hypotheses": "Hipitéisí",
  "reviewGit.experiments": "Turgnaimh",
  "reviewGit.gates": "Geataí",
  "reviewGit.conflicts": "Coinbhleachtaí",
  "reviewGit.discardIt": "Caith amach é",
  "reviewGit.noLines": "Gan línte",
  "reviewGit.useThis": "Úsáid é seo",
  "reviewHistory.checkout": "Checkout",
  "reviewHistory.checkouts": "Checkouts",
  "reviewHistory.file": "Comhad",
  "reviewHistory.read": "Léigh",
  "reviewPull.branchesOnOrigin": "Brainsí ar origin",
  "reviewPull.copyOfTheRepo": "Cóip den stór",
  "reviewPull.copiesOfTheRepo": "Cóipeanna den stór",
  "reviewPull.from": "Ó",
  "reviewPull.branchToOpenItFrom": "Brainse lena oscailt uaidh",
  "reviewPull.chooseAPushedBranch": "Roghnaigh brainse ar a ndearnadh push",
  "reviewPull.into": "isteach i",
  "reviewPull.branchItGoesInto": "Brainse ina dtéann sé",
  "reviewPull.chooseABranch": "Roghnaigh brainse",
  "reviewPull.pullRequest": "Pull request",
  "reviewPull.commitsItHolds": "Tiomantais atá ann",
  "reviewPull.commitAndPush": "Tiomnaigh agus déan push",
  "reviewPull.newPullRequest": "Pull request nua",
  "reviewPull.title": "Teideal",
  "reviewPull.text": "Téacs",
  "reviewPull.createRunsThisOnceWith":
    "Ritheann Cruthaigh é seo uair amháin, leis an teideal agus an téacs thuas. Ní dhéanann sé push ar rud ar bith, agus níl obair gan tiomnú ann.",
  "reviewPull.writeATitleFirst": "Scríobh teideal ar dtús.",
  "reviewRewrite.applyTo": "Cuir i bhfeidhm ar",
  "reviewRewrite.notText": "Ní téacs é.",
  "reviewRewrite.copyOfTheRepo": "Cóip den stór",
  "reviewRewrite.copiesOfTheRepo": "Cóipeanna den stór",
  "reviewRewrite.whatBecomesOf": "Cad a dhéanfar de {subject}",
  "reviewRewrite.newMessageFor": "Teachtaireacht nua do {subject}",
  "reviewVoice.reviewVoice": "Review Voice",
  "reviewVoice.against": "In aghaidh",
  "reviewVoice.stop": "Stop",
  "reviewVoice.stopping": "Ag stopadh…",
  "reviewVoice.filesInTheDiff": "Comhaid sa diff",
  "reviewVoice.changedAndLeftOutOf": "Athraithe, agus fágtha ar lár ón diff ag review-voice",
  "reviewVoice.sentAsThisRepositorysConventions": "{path}, seolta mar ghnáis an stóir seo",
  "reviewVoice.cutByReviewVoiceAs": ", gearrtha ag review-voice mar a thaispeántar",
  "reviewVoice.run": "Rith",
  "reviewVoice.cancel": "Cealaigh",
  "reviewVoice.dismiss": "Ruaig",
  "reviewVoice.whyItIsNotA": "Cén fáth nach toradh é, roghnach",
  "reviewVoice.neverFlag": "Ná marcáil riamh",
  "reviewVoice.whyItShouldNotBe": "Cén fáth nár cheart é a ardú arís, roghnach",
  "reviewVoice.rewrite": "Athscríobh",
  "reviewVoice.theWordsToUseInstead": "Na focail le húsáid ina ionad",
  "reviewVoice.aRewriteNeedsItsWords": "Teastaíonn a chuid focal ó athscríobh.",
  "reviewVoice.keep": "Coinnigh",
  "reviewVoice.raiseSeverity": "Ardaigh an déine",
  "reviewVoice.lowerSeverity": "Laghdaigh an déine",
  "reviewVoice.onlyInThisRepository": "Sa stór seo amháin",
  "reviewVoice.whyTheseFindings": "Cén fáth na torthaí seo",
  "rowMenu.moreActions": "Tuilleadh gníomhartha",
  "runs.filterRuns": "Scag ritheanna",
  "runs.taskId": "Id an Task",
  "runs.specHash": "Hais an Spec",
  "runs.applyFilters": "Cuir na scagairí i bhfeidhm",
  "runs.resetFilters": "Athshocraigh na scagairí",
  "runs.refreshRuns": "Athnuaigh ritheanna",
  "runs.verifyChain": "Fíoraigh an slabhra",
  "runs.tamperEvidentNotSignedAnything":
    "Feictear má bhaintear dó, ach níl sé sínithe. Is féidir le haon rud a scríobhann chuig an mbunachar sonraí seo a rónna a athshéalú freisin.",
  "runs.walkingTheChain": "Ag siúl an tslabhra…",
  "runs.readingRuns": "Ag léamh ritheanna...",
  "runs.selectARunToRead": "Roghnaigh Run chun a rian a léamh.",
  "runs.recordedRuns": "Ritheanna taifeadta",
  "runs.run": "Rith",
  "runs.actor": "Aisteoir",
  "runs.outcome": "Toradh",
  "runs.gate": "Geata",
  "runs.started": "Tosaithe",
  "runs.duration": "Fad",
  "runs.task": "Task {task}",
  "runs.thisBuildCannotReadThis": "Ní féidir leis an tógáil seo an geata seo a léamh.",
  "runs.tervinCouldStopThisAction": "D'fhéadfadh Tervin an gníomh seo a stopadh.",
  "runs.thisWasNotAnEnforceable": "Níorbh é seo geata inchurtha i bhfeidhm.",
  "runs.olderRuns": "Ritheanna níos sine",
  "runs.readingTheSelectedTrace": "Ag léamh an riain roghnaithe...",
  "runs.copyAsMarkdown": "Cóipeáil mar Markdown",
  "runs.copyAsInTotoStatement": "Cóipeáil mar ráiteas in-toto",
  "runs.copyingTheSelectedTrace": "Ag cóipeáil an riain roghnaithe…",
  "runs.theStoredInlineOutputCould": "Níorbh fhéidir an t-aschur inlíne stóráilte a dhíchódú.",
  "runs.checkpoints": "Seicphointí",
  "runs.openInReview": "Oscail i Review",
  "runs.after": "tar éis {command}",
  "runs.replay": "Athsheinn",
  "runs.replay2": "Athsheinn {name}",
  "runs.replayIsDeterministic": "Tá an athsheinm cinntitheach",
  "runs.tervinReRunsTheRecorded":
    "Ritheann Tervin na himeachtaí taifeadta arís in ord. Ní ghlaonn sé ar shamhail ar bith agus ní scríobhann sé comhad, mar sin cruthaíonn athsheinm cad a tharla, ní cad a tharlódh anois.",
  "runs.to": "{a} go {b}",
  "runs.pipelineSteps": "Céimeanna na píblíne",
  "runs.noStepSummaryBesideThis":
    "Níl achoimre céime taobh leis an Block seo: rith sé sula raibh run.json ann, nó ba --dry-run é. Lorgaíodh {lookedAt}.",
  "runs.perRunJsonWrittenBy": "de réir run.json, scríofa ag an script",
  "runs.refused": "diúltaithe",
  "runs.ran": "rite",
  "runs.exit": "scoir {exit}",
  "runs.circuitBreakerSession": "Seisiún circuit-breaker",
  "runs.circuitBreakerSessionWasOpen":
    "Bhí an seisiún seo oscailte le linn an Run seo, agus bhí sé fós oscailte nuair a léadh a loga. Seo iad na hiontrálacha a thug circuit-breaker; ní gá gur ón Run seo a tháinig gach ceann acu.",
  "runs.circuitBreakerLogIsEmpty": "Níl aon iontráil i loga an tseisiúin.",
  "runs.recordedByCircuitBreaker": "taifeadta ag circuit-breaker",
  "runs.byScriptsWardenMjs": "ag scripts/warden.mjs: {refusedBecause}",
  "runs.selectedRunTrace": "Rian an Run roghnaithe",
  "runs.run2": "Run {id}",
  "runs.tervinObservedThisActionAnd":
    "Bhreathnaigh Tervin an gníomh seo agus níorbh fhéidir leis é a stopadh.",
  "runs.thisBuildCannotReadThe": "Ní féidir leis an tógáil seo an geata a thaifead an ró seo a léamh.",
  "runs.noGateWasAsked": "Níor fiafraíodh geata.",
  "runs.ended": "Críochnaithe",
  "runs.exitCode": "Cód scoir",
  "runs.noExitCodeWasRecorded": "Níor taifeadadh cód scoir.",
  "runs.role": "Role",
  "runs.noRoleWasRecordedOn": "Níor taifeadadh Role ar an Run seo.",
  "runs.task2": "Task",
  "runs.noTaskWasRecordedOn": "Níor taifeadadh Task ar an Run seo. Taifeadann lainseáil ón Board ceann.",
  "runs.noSpecWasRecordedOn":
    "Níor taifeadadh Spec ar an Run seo. Taifeadann lainseáil ón Board ceann nuair atá Spec faofa ag an Task.",
  "runs.cost": "Costas",
  "runs.noCostWasRecordedOn": "Níor taifeadadh costas ar an Run seo.",
  "runs.tervinRecordsNoLinkFrom":
    "Ní thaifeadann Tervin nasc ó Run amháin go ceann eile, mar sin ní tharraingítear ceann anseo.",
  "runs.theSealCoversTheRun": "Clúdaíonn an séala ró an Run, ní a imeachtaí Block ná Thread is inathraithe.",
  "runs.recordedRunRowAndSeal": "Ró Run taifeadta agus séala",
  "runs.findingsItLeftOnA": "Torthaí a d'fhág sé ar Task",
  "runs.theSidecarsClaimsKeptOn":
    "Éilimh an sidecar, coinnithe ar an Task faoi Ó léirmheastóirí i Review. Ní chlúdaíonn an séala iad.",
  "runs.onlyTheFirst200Are": "Ní léitear ach an chéad 200.",
  "runs.onTask": "{path}:{line} ({side}){kept}: {text} {state}, ar Task {taskId}.",
  "runs.namedBlock": "Block ainmnithe",
  "runs.blockExit": "Block {id} · {status} · scoir",
  "runs.notRecorded": "níor taifeadadh",
  "runs.ms": "{durationMs} ms",
  "runs.durationNotRecorded": "níor taifeadadh fad",
  "runs.storedInlineOutputOnlySpill":
    "Aschur inlíne stóráilte amháin; ní léitear comhaid doirte. {totalBytes} beart san iomlán taifeadta.",
  "runs.outputWasTruncated": "Teascadh an t-aschur.",
  "runs.recordedBlockFields": "Réimsí Block taifeadta",
  "runs.thisRunNamesNoBlock": "Ní ainmníonn an Run seo Block.",
  "runs.theNamedBlockIsNot": "Níl an Block ainmnithe ar fáil: {blockId}.",
  "runs.threadEvents": "Imeachtaí an Thread",
  "runs.theseAreTheThreadsEvents":
    "Is iad seo imeachtaí an Thread san ord stóráilte, ní amlíne chúisíoch an Run seo.",
  "runs.storedEventRowsReadLimit":
    "Léadh {eventRowsRead} ró imeachta stóráilte, teorainn {eventLimit}; díchódaíodh {n}.",
  "runs.couldNotBeDecoded": "Níorbh fhéidir {unreadable} a dhíchódú.",
  "runs.theReadReachedItsLimit":
    "Shroich an léamh a theorainn; d'fhéadfadh tuilleadh imeachtaí Thread a bheith fágtha.",
  "runs.thisRunNamesNoThread": "Ní ainmníonn an Run seo Thread.",
  "runs.theThreadRecordIsNot": "Níl taifead an Thread ann.",
  "runs.noThreadEventsWereRetained":
    "Níor coinníodh imeachtaí Thread sa léamh seo. D'fhéadfadh an coinneáil iad a bhearradh; ní chiallaíonn sé sin nár tharla rud ar bith.",
  "runs.handoff": "aistriú",
  "runs.observedTervinCouldNotStop": "breathnaithe: níorbh fhéidir le Tervin an gníomh seo a stopadh",
  "runs.recordedEvent": "Imeacht taifeadta",
  "sparkline.noTokensReported": "níor tuairiscíodh token",
  "tabMenu.renameTab": "Athainmnigh an cluaisín",
  "tabMenu.colour": "Dath: {c}",
  "tabMenu.noColour": "Gan dath",
  "tabMenu.group": "Grúpa…",
  "tabMenu.group2": "Grúpa: {g}",
  "tabMenu.leaveGroup": "Fág an grúpa",
  "tabMenu.closeTab": "Dún an cluaisín",
  "timeline.approvalRequested": "iarradh faomhadh",
  "timeline.completed": "críochnaithe",
  "timeline.at": "{kind} ag {at}",
  "timeline.playhead": "Ceann seinnte",
  "timeline.pause": "Cuir ar sos",
  "timeline.play": "Seinn",
  "timeline.playbackSpeedTimesPressTo": "Luas athsheanma, {speed} uair. Brúigh chun dul timpeall.",
  "timeline.playbackSpeed": "Luas athsheanma",
  "timeline.live": "Beo",
  "timeline.scrubbed": "Scrobtha",
  "toast.dismiss": "Ruaig",
  "themefile.readAndNotKeptAs": "Léite agus gan choinneáil, mar níl áit ag pailéad dóibh: {dropped}.",
  "themefile.anIdMayHoldLowercase":
    "Is féidir le id litreacha cás íochtair, digití, - agus _ a bheith ann, tosú le litir nó digit, agus rith go {mAXTHEMEID} carachtar. Ní féidir {jSON} a bheith ina ainm comhaid, agus easpórtáiltear pailéad faoina id.",
  "themefile.thatFileIsNotJson": "Ní JSON é an comhad sin: {reason}",
  "themefile.lineOfThatFileIs":
    "Ní líne eochair = luach í líne {what} den chomhad sin, mar sin ní téama Ghostty é.",
  "themefile.thatFileSetsWhichTervin":
    "Socraíonn an comhad sin {key}, nach léann Tervin. Ní léitear ach téama Ghostty nach bhfuil ann ach a dhathanna, mar sin diúltaítear do chumraíocht iomlán seachas leath di a úsáid.",
  "themefile.paletteIsNotOneOf":
    "Ní ceann de phailéad 0 go 15 agus dath ina dhiaidh é \"palette = {value}\".",
  "themefile.thatFileSetsTwiceAnd":
    "Socraíonn an comhad sin {slot} faoi dhó, agus níl aon bhealach le fáil amach cé acu a bhí i gceist.",
  "themefile.thatFileGivesAsWhich": "Tugann an comhad sin {slot} mar {jSON}, rud nach dath #rrggbb é.",
  "themefile.thatGhosttyThemeHasNo": "Níl {missing} ag an téama Ghostty sin.",
  "themefile.thatFileIsNotA":
    "Ní liosta airíonna é an comhad sin a choinníonn foclóir amháin, mar sin ní scéim dathanna iTerm2 é.",
  "themefile.thatFileHoldsWhichIs":
    "Coinníonn an comhad sin {jSON}, rud nach dath é. Ní léitear ach scéim dathanna iTerm2, mar sin diúltaítear do chomhad sainroghanna iomlán seachas leath de a úsáid.",
  "themefile.thatFileGivesItsTwice":
    "Tugann an comhad sin a {field} do {slot} faoi dhó, agus níl aon bhealach le fáil amach cé acu a bhí i gceist.",
  "themefile.thatFileGivesWithoutA":
    "Tugann an comhad sin {slot} gan comhpháirt dhearg, uaine agus ghorm idir 0 agus 1.",
  "themefile.thatIterm2ColourSchemeHas": "Níl {missing} ag an scéim dathanna iTerm2 sin.",
  "themefile.importedFromIterm2":
    "Iompórtáilte ó scéim dathanna iTerm2 a tarraingíodh do {background}.{read}",
  "themefile.coloursAreGivenIn": "Tugtar a dathanna i {spaces} agus léitear mar sRGB iad.",
  "themefile.carriedTransparency": "Le trédhearcacht, rud nach bhfuil ag pailéad: {names}.",
  "themes.dark": "Dorcha",
  "themes.light": "Geal",
  "themes.aStoredTheme": "téama stóráilte",
  "themes.notAnObject": "ní oibiacht é",
  "themes.noId": "gan id",
  "themes.paletteHasNoName": "níl ainm ar phailéad {id}",
  "themes.paletteHasNoNote": "níl nóta ag pailéad {id}",
  "themes.paletteDoesNotSayWhether":
    "ní deir pailéad {id} ar tarraingíodh é le haghaidh cúlra dorcha nó geal",
  "themes.paletteHasNoAnsiColours": "níl dathanna ANSI ag pailéad {id}",
  "themes.paletteIsNotAHex": "pailéad {id}: ní dath heics é {key}",
  "themes.paletteBackgroundIsNotA": "pailéad {id}: ní dath heics é background",
  "themes.paletteAnsiIsNotA": "pailéad {id}: ní dath heics é ansi.{key}",
  "themes.moreThanCustomPalettesThe":
    "níos mó ná {mAXCUSTOMPALETTES} pailéad saincheaptha; níor lódáladh an chuid eile",
  "themes.paletteUsesTheIdOf": "úsáideann pailéad {jSON} id pailéid ionsuite",
  "themes.paletteUsesAnIdKept": "úsáideann pailéad {jSON} id atá coinnithe do bhreiseáin",
  "themes.paletteUsesAnIdKept2": "úsáideann pailéad {jSON} id atá coinnithe do do chumraíocht Ghostty",
  "themes.paletteIsListedTwice": "tá pailéad {jSON} liostaithe faoi dhó",
  "api.inThisWorktree": "sa worktree seo",
  "api.inTheProjectOutsideThis": "sa tionscadal, lasmuigh den worktree seo",
  "api.inYourHomeDirectory": "i do chomhadlann baile",
  "api.outsideTheProject": "lasmuigh den tionscadal",
  "api.inASystemDirectory": "i gcomhadlann chórais",
  "api.partOfThisLineCould":
    "Níorbh fhéidir cuid den líne seo a léamh, mar nach bhfuil na comharthaí athfhriotail cothrom, mar sin níl aon chonair inti sa liosta thíos.",
  "api.isExpandedByTheShell":
    "Leathnaíonn an bhlaosc `{text}`, mar sin cinntear cad a ainmníonn sé tar éis do Tervin féachaint.",
  "api.isASubstitutionSoWhat":
    "Is ionadaíocht é `{text}`, mar sin cinneann an bhlaosc cad a ainmníonn sé agus d'fhéadfadh sé a bheith in áit ar bith.",
  "api.wasGivenARecursiveFlag":
    "Tugadh bratach athchúrsach do `{program}`, mar sin sroicheann sé gach rud faoi na conairí thíos, ní hamháin na conairí féin.",
  "api.allowedByAGate": "Ceadaithe ag geata",
  "api.refusedByAGate": "Diúltaithe ag geata",
  "api.heldAndNobodyAnswered": "Coinnithe, agus níor fhreagair aon duine",
  "api.observedNotGated": "Breathnaithe, gan gheata",
  "api.nothingAsked": "Níor fiafraíodh rud ar bith",
  "api.aGateThisBuildCannot": "Geata nach féidir leis an tógáil seo a léamh",
  "api.succeeded": "D'éirigh leis",
  "api.failed": "Theip",
  "api.interrupted": "Idirbhriste",
  "api.endedUnobserved": "Críochnaithe, gan bhreathnú",
  "api.neverRan": "Níor rith riamh",
  "api.anEndingThisBuildCannot": "Deireadh nach féidir leis an tógáil seo a léamh",
  "api.endedNoExitStatus": "Críochnaithe, gan stádas scoir",
  "arena.notObservedRunningInThis": "níor breathnaíodh ag rith san fhuinneog seo",
  "arena.tokensOnlyTok": "gan ach líon na dtoken, {tokens} tok",
  "arena.notReported": "níor tuairiscíodh",
  "board.backlog": "Riaráiste",
  "board.inProgress": "In progress",
  "board.reviewAndApproval": "Athbhreithniú agus faomhadh",
  "board.toDo": "To do",
  "board.inReview": "In review",
  "board.done": "Done",
  "board.workNobodyHasStartedHas": "níl rud ar bith le hathbhreithniú ar obair nár thosaigh aon duine",
  "board.aHeldCardHasNot":
    "níor oibríodh ar chárta atá coinnithe, mar sin níl toradh ann le breithiúnas a thabhairt air",
  "board.queuedForAnAgentIs": "ní hionann a bheith sa scuaine do ghníomhaire agus a bheith déanta ag ceann",
  "board.aBlockedCardIsUnblocked":
    "díbhlocáiltear cárta blocáilte sula ndéantar athbhreithniú air, ní dhéantar athbhreithniú air agus é i bhfostú",
  "board.thisMoveIsNotIn": "níl an t-aistriú seo sa tábla aistrithe, agus níor taifeadadh cúis ar bith leis",
  "broadcasttabs.aShell": "blaosc",
  "broadcasttabs.pane": "{name} (pána {ids})",
  "disclosure.guided": "Treoraithe",
  "disclosure.standard": "Caighdeánach",
  "disclosure.expert": "Saineolaí",
  "disclosure.tervinHasNoLevelThat": "Níl leibhéal ar bith ag Tervin a bhaineann deimhniú sábháilteachta.",
  "disclosure.yourDisclosureLevelWasStored":
    "Stóráladh do leibhéal nochta mar {quoted}, nach leibhéal é atá ag Tervin, mar sin tá {disclosure} i bhfeidhm.{bypass} Cuireann ceann a roghnú i Socruithe ina áit.",
  "ghostty.aLaterLineReplacesIt": "Cuireann líne níos déanaí ina áit.",
  "ghostty.aLaterLineClearsIt": "Glanann líne níos déanaí é.",
  "ghostty.itCountsBytesAndTervin":
    "Comhaireann sé bearta agus comhaireann Tervin línte. Úsáidtear scrollback-limit-lines.",
  "ghostty.programsInAPaneCan":
    "Is féidir le cláir i bpána an luch a úsáid i Tervin, agus coinníonn Scoránaigh tuairisciú luiche é ó phána amháin ag an am.",
  "ghostty.settingsAppearancePasteWithA":
    "Tá an cnaipe láir ag Socruithe, Cuma, Greamaigh le cliceáil. Greamaíonn Tervin le cnaipe amháin.",
  "ghostty.aDimmedPaneFadesToward": "Téann pána maolaithe i léig i dtreo chúlra an teirminéil féin.",
  "ghostty.tervinAsksYouEachTime":
    "Fiafraíonn Tervin díot gach uair a theastaíonn ó chlár an ghearrthaisce a léamh, agus ní athraíonn comhad ar bith é sin.",
  "ghostty.whetherAProgramMayWrite":
    "Fiafraítear nó diúltaítear i Tervin an bhféadfaidh clár an ghearrthaisce a scríobh, agus ní athraíonn comhad ar bith é sin.",
  "ghostty.tervinsOwnQuestionBeforeA": "Fanann ceist Tervin féin roimh ghreamú, is cuma cad a deir comhad.",
  "ghostty.tervinHasItsOwnSetting": "Tá a shocrú féin ag Tervin dó, nach dtógtar ó Ghostty.",
  "ghostty.tervinHasItsOwnSettings": "Tá a shocruithe féin ag Tervin don chloigín, nach dtógtar ó Ghostty.",
  "ghostty.tervinLeavesWhatIsOver":
    "Fágann Tervin a bhfuil fágtha ó cholúin agus róanna iomlána ar dheis agus ag bun.",
  "ghostty.tervinDrawsThatSpaceAs": "Tarraingíonn Tervin an spás sin mar chúlra an teirminéil féin.",
  "ghostty.usedAsTheLeastTervin": "Úsáidtear mar {least}, an méid is lú a cheadaíonn Tervin.",
  "ghostty.usedAsTheMostTervin": "Úsáidtear mar {most}, an méid is mó a cheadaíonn Tervin.",
  "ghostty.tervinTakesOnlyTheName": "Ní ghlacann Tervin anseo ach ainm meáchain, amhail Light nó SemiBold.",
  "ghostty.ofAFontsAxesTervin":
    "As aiseanna cló, socraíonn Tervin an meáchan, wght, agus gan aon cheann eile.",
  "ghostty.itIsNotAWeight": "Ní meáchan é.",
  "ghostty.ofAFontWithFixed": "I gcás cló le meáchain sheasta, tarraingíonn Tervin an ceann is gaire.",
  "ghostty.tervinCopiesToTheClipboard":
    "Cóipeálann Tervin chuig an ngearrthaisce. Níl an dara ceann aige do roghnúcháin.",
  "ghostty.ghosttyCopiesToASecond":
    "Cóipeálann Ghostty chuig an dara gearrthaisce anseo, nach bhfuil ag Tervin, mar sin ní chóipeáiltear rud ar bith.",
  "ghostty.itIsNotOneOf": "Ní ceann de luachanna Ghostty é.",
  "ghostty.itAsksFirstAsV":
    "Fiafraíonn sé ar dtús mar a dhéanann ⌘V, agus ní fhiafraíonn fad a úsáideann clár an luch.",
  "ghostty.aRightClickOpensThe": "Osclaíonn deaschliceáil roghchlár an phána i Tervin, nó greamaíonn sé.",
  "ghostty.itIsNotAnOpacity": "Ní teimhneacht é.",
  "ghostty.dimmedByTheMostTervin": "Maolaithe {dim}%, an méid is mó a cheadaíonn Tervin.",
  "ghostty.itIsNotASize": "Ní méid é.",
  "ghostty.itIsNotANumber": "Ní líon línte é.",
  "ghostty.itIsNotAContrast": "Ní cóimheas codarsnachta é.",
  "ghostty.itIsNotANumber2": "Ní líon pointí é, ná dhá cheann.",
  "ghostty.theLeftAndTheRight": "an taobh clé agus an taobh deas",
  "ghostty.theTopAndTheBottom": "an barr agus an bun",
  "ghostty.usedAsForBothTervin":
    "Úsáidtear mar {space} don dá cheann: tá uimhir amháin ag Tervin do {sides}.",
  "ghostty.tervinDrawsABlockA": "Tarraingíonn Tervin bloc, barra nó líne faoi.",
  "ghostty.itIsNotTrueOr": "Ní fíor ná bréagach é.",
  "ghostty.line": "{config}, líne {line}",
  "ghostty.thisLine": "An líne seo",
  "ghostty.notUsed": "Gan úsáid: {problem}.",
  "ghostty.tervinHasNoSettingFor": "Níl socrú ag Tervin dó.",
  "ghostty.tervinsPaletteHoldsTheColours": "Coinníonn pailéad Tervin na dathanna 0 go 15.",
  "ghostty.itHoldsACharacterA": "Tá carachtar ann nach féidir le hainm cló a bheith aige.",
  "ghostty.ghosttyUsesItOnlyWith": "Ní úsáideann Ghostty é ach le font-family, agus níl ceann socraithe.",
  "ghostty.theLineSetsTheWeight": "Socraíonn an líne {key} an meáchan.",
  "ghostty.tervinTakesTheBackgroundThe":
    "Tógann Tervin an cúlra, an téacs, an cúrsóir agus na dathanna 0 go 15 ó théama.",
  "ghostty.tervinStopsAtTheFirst":
    "Stopann Tervin ag an gcéad chluaisín, áit a dtéann Ghostty timpeall go dtí an ceann deireanach.",
  "ghostty.tervinStopsAtTheLast":
    "Stopann Tervin ag an gcluaisín deireanach, áit a dtéann Ghostty timpeall go dtí an chéad cheann.",
  "ghostty.tervinHasNoKeyTables":
    "Níl táblaí eochracha ag Tervin, ina gciallaíonn eochair rud éigin eile go bhfágtar an tábla.",
  "ghostty.thatActionTakesNoParameter": "Ní ghlacann an gníomh sin paraiméadar.",
  "ghostty.itDoesNotSayBy": "Ní deir sé cé mhéad.",
  "ghostty.itWouldSendSomethingTo":
    "Sheolfadh sé rud éigin chuig an teirminéal, agus ní ghlacann Tervin eochair mar sin ó chomhad.",
  "ghostty.withFewerTabsTervinSays":
    "Le níos lú cluaisíní deir Tervin amhlaidh, áit a dtéann Ghostty go dtí an ceann deireanach.",
  "ghostty.tervinsStepIs1": "Is é 1 céim Tervin.",
  "ghostty.tervinsStepIsItsOwn": "Is leis féin céim Tervin.",
  "ghostty.tervinsQuickTerminalHasA":
    "Tá eochair uile-chórais dá chuid féin ag teirminéal tapa Tervin, i Socruithe, Méarchlár.",
  "ghostty.copyIsMacossOwnC": "Is é ⌘C de chuid macOS féin an Chóipeáil i Tervin.",
  "ghostty.tervinHasNoActionFor": "Níl gníomh ag Tervin dó.",
  "ghostty.itAsksForTheKey":
    "Iarrann sé an eochair ar ais nuair nach dtarlaíonn rud ar bith, rud nach ndéanann Tervin ach chun pána nó cluaisín a dhúnadh, a bhogadh agus dul chuige de réir uimhreach.",
  "ghostty.itClearsTheLinesAbove":
    "Glanann sé na línte os a chionn, rud atá déanta. Fanann eochracha Tervin féin; athraíonn Socruithe, Méarchlár iad.",
  "ghostty.theKeyItAddsAn": "Ní úsáidtear an eochair lena gcuireann sé gníomh.",
  "ghostty.tervinCannotGoOnIn":
    "Ní féidir le Tervin leanúint ar aghaidh i bhfuinneog atá díreach oscailte aige.",
  "ghostty.aChainLineAddsAn":
    "Cuireann líne slabhra gníomh léi nach féidir le Tervin, agus ní hé a leath an rud a deir do chumraíocht.",
  "ghostty.itActsOnThePane": "Gníomhaíonn sé ar an bpána a bhfuil an méarchlár aige faoin am sin.",
  "ghostty.aKeyHeldSystemWide": "Socraítear eochair a choinnítear ar fud an chórais i Socruithe, Méarchlár.",
  "ghostty.tervinSendsAKeysAction": "Seolann Tervin gníomh eochrach chuig pána amháin.",
  "ghostty.tervinDoesNotBothAct":
    "Ní ghníomhaíonn Tervin ar eochair agus é a chur ar aghaidh ag an am céanna.",
  "ghostty.tervinsOwnKeysStaySettings": "Fanann eochracha Tervin féin; athraíonn Socruithe, Méarchlár iad.",
  "ghostty.tervinCannotNameThatKey": "Ní féidir le Tervin an eochair sin a ainmniú.",
  "ghostty.escapeLetsGoOfA": "Scaoileann Escape seicheamh i Tervin.",
  "ghostty.tervinHasNoActionThat": "Níl gníomh ag Tervin nach ndéanann rud ar bith.",
  "ghostty.youChoseTheKeyFor": "Roghnaigh tú an eochair do {label} i Tervin.",
  "ghostty.youGaveToInTervin": "Thug tú {keys} do {label} i Tervin.",
  "ghostty.yourGhosttyConfigCouldNot": "Níorbh fhéidir do chumraíocht Ghostty a léamh: {e}",
  "ghostty.tervinIsUsingYourGhostty":
    "Tá Tervin ag úsáid do chumraíocht Ghostty. Deir Socruithe, Cuma cad a thóg sé uaithi agus múchann sé í.",
  "ghostty.tervinCanUseYourGhostty":
    "Is féidir le Tervin do chumraíocht Ghostty a úsáid: a cló, a téama, a cúrsóir, a scrollback agus a heochracha. Cuir ar siúl é i Socruithe, Cuma.",
  "hostinstall.installOnMuse": "Suiteáil {plugin} ar Muse",
  "hostinstall.installOn": "Suiteáil {plugin} ar {host}",
  "hostinstall.activateOnMuse": "Gníomhachtaigh {plugin} ar Muse",
  "keymap.newPane": "Pána nua",
  "keymap.splitRight": "Scoilt ar dheis",
  "keymap.splitDown": "Scoilt síos",
  "keymap.closePane": "Dún an pána",
  "keymap.focusNextPane": "Fócas ar an gcéad phána eile",
  "keymap.focusPreviousPane": "Fócas ar an bpána roimhe",
  "keymap.focusPaneLeft": "Fócas ar an bpána ar chlé",
  "keymap.focusPaneRight": "Fócas ar an bpána ar dheis",
  "keymap.focusPaneUp": "Fócas ar an bpána thuas",
  "keymap.focusPaneDown": "Fócas ar an bpána thíos",
  "keymap.moveDividerLeft": "Bog an roinnteoir ar chlé",
  "keymap.moveDividerRight": "Bog an roinnteoir ar dheis",
  "keymap.moveDividerUp": "Bog an roinnteoir suas",
  "keymap.moveDividerDown": "Bog an roinnteoir síos",
  "keymap.undoLayoutChange": "Cealaigh athrú leagain amach",
  "keymap.redoLayoutChange": "Athdhéan athrú leagain amach",
  "keymap.evenOutPanes": "Cothromaigh na pánaí",
  "keymap.focusWaitingPane": "Fócas ar an bpána atá ag feitheamh",
  "keymap.swapPaneWithNext": "Babhtáil an pána leis an gcéad cheann eile",
  "keymap.movePaneLeft": "Bog an pána ar chlé",
  "keymap.movePaneRight": "Bog an pána ar dheis",
  "keymap.movePaneUp": "Bog an pána suas",
  "keymap.movePaneDown": "Bog an pána síos",
  "keymap.duplicatePane": "Déan cóip den phána",
  "keymap.reopenClosedTabOrPane": "Athoscail cluaisín nó pána dúnta",
  "keymap.detachPaneToNewTab": "Scar an pána go cluaisín nua",
  "keymap.floatPaneOrPutBack": "Cuir an pána ar snámh, nó cuir ar ais é",
  "keymap.dockPaneLeft": "Dugáil an pána ar chlé",
  "keymap.dockPaneRight": "Dugáil an pána ar dheis",
  "keymap.dockPaneBottom": "Dugáil an pána ag bun",
  "keymap.focusFloatingOrDocked": "Fócas ar an bpána ar snámh nó dugáilte",
  "keymap.newSpace": "Spás nua",
  "keymap.nextSpace": "An chéad spás eile",
  "keymap.previousSpace": "An spás roimhe",
  "keymap.newTabInThisSplit": "Cluaisín nua sa scoilt seo",
  "keymap.joinAnotherSplitsTabs": "Ceangail cluaisíní scoilte eile",
  "keymap.leaveThisSplitsTabs": "Fág cluaisíní na scoilte seo",
  "keymap.movePaneToNewWindow": "Bog an pána go fuinneog nua",
  "keymap.moveTabToNewWindow": "Bog an cluaisín go fuinneog nua",
  "keymap.newTab": "Cluaisín nua",
  "keymap.newTabInAGit": "Cluaisín nua i worktree Git",
  "keymap.newTerminal": "Teirminéal nua",
  "keymap.newWindow": "Fuinneog nua",
  "keymap.closeTab": "Dún an cluaisín",
  "keymap.nextTab": "An chéad chluaisín eile",
  "keymap.previousTab": "An cluaisín roimhe",
  "keymap.cycleTabs": "Téigh timpeall na gcluaisíní",
  "keymap.cycleTabsBackwards": "Téigh timpeall na gcluaisíní ar gcúl",
  "keymap.moveTabEarlier": "Bog an cluaisín níos luaithe",
  "keymap.moveTabLater": "Bog an cluaisín níos déanaí",
  "keymap.commandPalette": "Pailéad orduithe",
  "keymap.palettePreviousChord": "Pailéad, an teaglaim roimhe",
  "keymap.findInTerminal": "Aimsigh sa teirminéal",
  "keymap.searchEverywhere": "Cuardaigh gach áit",
  "keymap.savedCommands": "Orduithe sábháilte",
  "keymap.jumpToADirectory": "Léim go comhadlann",
  "keymap.commandHistory": "Stair orduithe",
  "keymap.describeACommand": "Déan cur síos ar ordú",
  "keymap.dictateOrStop": "Deachtaigh, nó stop",
  "keymap.pasteHistory": "Stair ghreamaithe",
  "keymap.findNext": "Aimsigh an chéad cheann eile",
  "keymap.findPrevious": "Aimsigh an ceann roimhe",
  "keymap.keyboardReference": "Tagairt mhéarchláir",
  "keymap.closeOverlay": "Dún an forleagan",
  "keymap.pinTheAgentsPanel": "Greamaigh painéal na nGníomhairí",
  "keymap.toggleFileExplorer": "Scoránaigh taiscéalaí na gcomhad",
  "keymap.hideOrShowTabStrip": "Folaigh nó taispeáin stiall na gcluaisíní",
  "keymap.settings": "Socruithe",
  "keymap.terminalSurface": "Dromchla an Teirminéil",
  "keymap.boardSurface": "Dromchla an Board",
  "keymap.agentsSurface": "Dromchla na nGníomhairí",
  "keymap.reviewSurface": "Dromchla Review",
  "keymap.historySurface": "Dromchla na Staire",
  "keymap.graphSurface": "Dromchla Graph",
  "keymap.usageSurface": "Dromchla na hÚsáide",
  "keymap.diagnosticsSurface": "Dromchla na Diagnóisice",
  "keymap.settingsSurface": "Dromchla na Socruithe",
  "keymap.connections": "Naisc",
  "keymap.newThread": "Thread nua",
  "keymap.switchAgentProfile": "Athraigh próifíl an ghníomhaire",
  "keymap.interruptTheCurrentTurn": "Idirbhris an babhta reatha",
  "keymap.denyThisPanesRequest": "Diúltaigh iarratas an phána seo",
  "keymap.interruptFromComposer": "Idirbhris ón mbosca teachtaireachta",
  "keymap.cycleAgentMode": "Athraigh mód an ghníomhaire",
  "keymap.sendToAgent": "Seol chuig an ngníomhaire",
  "keymap.routeToAgentOrTerminal": "Treoraigh chuig gníomhaire nó teirminéal",
  "keymap.selectAll": "Roghnaigh gach rud",
  "keymap.clearTerminal": "Glan an teirminéal",
  "keymap.copyWithLinesJoined": "Cóipeáil agus línte ceangailte",
  "keymap.showACoveredValue": "Taispeáin luach clúdaithe",
  "keymap.toggleMouseReporting": "Scoránaigh tuairisciú na luiche",
  "keymap.increaseFontSize": "Méadaigh méid an chló",
  "keymap.decreaseFontSize": "Laghdaigh méid an chló",
  "keymap.resetFontSize": "Athshocraigh méid an chló",
  "keymap.completeThisCommand": "Comhlánaigh an t-ordú seo",
  "keymap.broadcastInputToThisTab": "Craol ionchur chuig an gcluaisín seo",
  "keymap.viModeScrollback": "Scrollback sa mhód vi",
  "keymap.hintLinksPathsAndHashes": "Leideanna do naisc, conairí agus haiseanna",
  "keymap.takeSuggestedWord": "Glac an focal molta",
  "keymap.ignoreThisSuggestion": "Déan neamhaird den mholadh seo",
  "keymap.previousBlock": "An Block roimhe",
  "keymap.nextBlock": "An chéad Block eile",
  "keymap.previousBookmark": "An leabharmharc roimhe",
  "keymap.nextBookmark": "An chéad leabharmharc eile",
  "keymap.aSpaceAtEitherEnd":
    "Bheadh spás ag ceachtar den dá cheann dofheicthe ar lipéad an cheangail. Scríobh \\x20 san áit a bhfuil spás imill i gceist, le go dtaispeánfaidh an ró cad a sheolann sé.",
  "keymap.xNeedsTwoHexDigits": "Teastaíonn dhá dhigit heics ó \\x, mar atá i \\x1b.",
  "keymap.xIsPastTheOne":
    "Tá \\x{hex} thar raon aon bhirt a chlúdaíonn an éalú seo (00–7F). Do chód-phointe os a chionn scríobh \\uXXXX, nó an carachtar féin.",
  "keymap.uNeedsFourHexDigits": "Teastaíonn ceithre dhigit heics ó \\u, mar atá i \\u00e9.",
  "keymap.uIsHalfOfA":
    "Is leath de phéire ionadaíoch é \\u{hex}, nach féidir le seicheamh beart UTF-8 ar bith a iompar leis féin. Scríobh an carachtar féin.",
  "keymap.theTextEndsInA": "Críochnaíonn an téacs le cúlslais aonair. Scríobh \\\\ do cheann liteartha.",
  "keymap.isNotAnEscapeThis":
    "Ní éalú é \\{next} a léann an réimse seo. An liosta iomlán: \\\\, \\r, \\n, \\t, \\xHH agus \\uXXXX.",
  "keymap.goToATabBy": "Téigh go cluaisín de réir a shuímh",
  "keymap.goToTab": "Téigh go cluaisín {arg}",
  "keymap.sendTextToThePane": "Seol téacs chuig an bpána",
  "keymap.theTextAsItWill":
    "An téacs mar a sheolfar é, gach beart le feiceáil: carachtair liteartha móide \\\\, \\r, \\n, \\t, \\xHH (00-7F) agus \\uXXXX. Ní chuirtear rud ar bith leis, mar sin críochnaíonn ceangal atá ceaptha Return a bhrú le \\r.",
  "keymap.then": "ansin {label}",
  "keymap.movesToTheStartOf": "bogann sé go tús na líne",
  "keymap.interruptsTheRunningCommand": "idirbhriseann sé an t-ordú atá ag rith",
  "keymap.signalsEndOfFile": "comharthaíonn sé deireadh comhaid",
  "keymap.movesToTheEndOf": "bogann sé go deireadh na líne",
  "keymap.killsToTheEndOf": "maraíonn sé go deireadh na líne",
  "keymap.searchesHistoryBackwards": "cuardaíonn sé an stair ar gcúl",
  "keymap.killsTheLine": "maraíonn sé an líne",
  "keymap.deletesTheWordBeforeThe": "scriosann sé an focal roimh an gcúrsóir",
  "keymap.suspendsTheRunningCommand": "cuireann sé an t-ordú atá ag rith ar fionraí",
  "keymap.anOverlayIsAField": "is réimse le liosta faoi é forleagan",
  "keymap.theComposerIsABox": "is bosca é an bosca teachtaireachta ina gclóscríobhann tú leid",
  "keymap.aChordWithNoModifier":
    "Is gnáthchlóscríobh í teaglaim gan mionathraitheoir, agus {field}: d'fhreagródh an eochair don ghníomh seo in ionad an réimse a shroichint. {advice}",
  "keymap.aBindingHereWouldTake": "{named} Bhainfeadh ceangal anseo ón teirminéal é. {advice}",
  "keymap.aChordWithNoModifier2":
    "Is gnáthchlóscríobh í teaglaim gan mionathraitheoir, agus ní bhfaigheadh an teirminéal an eochair choíche. {advice}",
  "keymap.ctrlAtAShellPrompt":
    "Ctrl-{chord}: {taken} ag leid blaoisce. Má cheanglaíonn tú anseo é, bainfear ón teirminéal é.",
  "keymap.isNotAValidChord": "Ní teaglaim ná seicheamh teaglamaí bailí é “{keys}”.",
  "layouts.theTerminalProfileIsNo":
    "Níl próifíl an teirminéil {profileId} i terminals.toml a thuilleadh, mar sin osclaíonn {titles} i “{name}” gan a téama agus a cló. Ní bhaintear don rud a ritheann siad: sábháladh an t-ordú, an chomhadlann agus an timpeallacht leis an gcumraíocht.",
  "layouts.aControlCharacterWhichA": "carachtar rialaithe, a léann eagarthóir líne mar eochair",
  "layouts.aBidirectionalFormattingCharacterWhich":
    "carachtar formáidithe déthreoch, a athraíonn an t-ord ina dtarraingítear an t-ordú",
  "layouts.aLineOrParagraphSeparator":
    "deighilteoir líne nó alt, ar féidir le radharc é a tharraingt mar dheireadh líne",
  "layouts.aLoneSurrogateHalfOf": "leath aonair ionadaíoch, leath carachtair, a chlóscríobhfaí mar U+FFFD",
  "layouts.notTypedItHoldsThe":
    "Gan clóscríobh: tá {named} ann. Osclaíonn an pána gan rud ar bith clóscríofa.",
  "layouts.tab": "Cluaisín {index},",
  "layouts.theRepositoryRoot": "fréamh an stóir",
  "layouts.thisLayoutIsNotValid":
    "Ní JSON bailí é an leagan amach seo, mar sin ní osclaítear rud ar bith ann.",
  "layouts.thisLayoutDoesNotName":
    "Ní ainmníonn an leagan amach seo leagan leagain amach a léann an tógáil seo, mar sin ní osclaítear rud ar bith ann.",
  "layouts.thisLayoutsSoNothingIn": "{problem} sa leagan amach seo, mar sin ní osclaítear rud ar bith ann.",
  "layouts.thisLayoutHasNoList":
    "Níl liosta pánaí ag an leagan amach seo, mar sin ní osclaítear rud ar bith ann.",
  "layouts.thisLayoutDefinesMoreThan":
    "Sainíonn an leagan amach seo níos mó ná {mAXCOMMITTEDPANES} pána ({n}), mar sin ní osclaítear rud ar bith ann: liostaíonn an t-athbhreithniú gach pána, agus ní léann aon duine liosta chomh fada sin.",
  "layouts.paneOfThisLayoutHas":
    "Níl id ag pána {index} den leagan amach seo, mar sin ní osclaítear rud ar bith ann.",
  "layouts.thisLayoutDefinesThePane": "Sainíonn an leagan amach seo an pána",
  "layouts.moreThanOnceSoNothing":
    "níos mó ná uair amháin, mar sin ní osclaítear rud ar bith ann: ní fhéadfadh an t-athbhreithniú a rá cé acu sainiú a dhéanfadh é.",
  "layouts.thisLayoutHasNoList2":
    "Níl liosta cluaisíní ag an leagan amach seo, mar sin ní osclaítear rud ar bith ann.",
  "layouts.tabOfThisLayoutHas":
    "Níl crann a pharsálann ag cluaisín {index} den leagan amach seo, mar sin ní osclaítear rud ar bith ann.",
  "layouts.thisLayoutsTreesHoldMore":
    "Tá níos mó ná {mAXCOMMITTEDNODES} nód i gcrainn an leagain amach seo, mar sin ní osclaítear rud ar bith ann.",
  "layouts.tabSTreeIsNested":
    "Tá crann chluaisín {index} neadaithe níos mó ná {mAXCOMMITTEDDEPTH} leibhéal ar doimhne, mar sin ní osclaítear rud ar bith sa leagan amach seo.",
  "layouts.thisTabHoldsNoOther": "Níl aon phána eile sa chluaisín seo, mar sin ní osclaítear é.",
  "layouts.names": "ainmníonn",
  "layouts.andAnother": "; agus",
  "layouts.which": ", ar le",
  "layouts.holds": "é",
  "layouts.aPaneOpensInOne":
    ". Ní osclaíonn pána ach i gcluaisín amháin, mar sin osclaíonn sé ansin.{notOpened}",
  "layouts.whichThisLayoutDoesNot":
    ", nach sainíonn an leagan amach seo, mar sin fágtar an chuid sin dá chrann ar lár.{notOpened}",
  "layouts.holdsNoPaneSoIt": "níl pána ar bith ann, mar sin ní osclaítear é.",
  "layouts.opensInAnotherWindowNumber":
    "osclaíonn sé i bhfuinneog eile, uimhir {number} den leagan amach seo.",
  "layouts.putsPanesBehindOneAnother":
    "cuireann sé pánaí taobh thiar dá chéile i scoilt amháin, mar sin ní fheictear gach pána atá liostaithe anseo nuair a osclaíonn sé.",
  "layouts.hasASplitWhoseWritten":
    "tá scoilt ann nach aon uimhir dheimhneach amháin do gach cuid a choinníonn sí iad na codanna scríofa uirthi, mar sin leagtar amach an scoilt sin i gcodanna cothroma.",
  "layouts.hasATitleHoldingA":
    "tá teideal air a choinníonn cód-phointe atá tarraingthe mar éalú anseo, mar sin osclaítear é leis an teideal Shell.",
  "layouts.thePane": "Tá an pána",
  "layouts.isDefinedAndNoTab": "tá sé sainithe agus ní ainmníonn aon chluaisín é, mar sin ní osclaíonn sé.",
  "layouts.andItsCommandIsTyped": ", agus clóscríobhtar a ordú ansin.",
  "layouts.climbsOutOfTheRepository":
    "dreapann sé amach as an stór, mar sin osclaíonn an pána seo ag {place},",
  "layouts.thisPaneOpensAt": "Osclaíonn an pána seo ag {place},",
  "layouts.itsNameOrTitleHolds":
    "Tá cód-phointe atá tarraingthe mar éalú anseo ina ainm nó ina theideal, mar sin osclaítear é leis an ainm Shell, seachas é sin a iompar isteach ina cheanntásc agus i stiall na gcluaisíní.",
  "layouts.noTabInThisLayout":
    "Níl pána ar féidir é a oscailt ag aon chluaisín sa leagan amach seo, mar sin ní osclaítear rud ar bith.",
  "linediff.theseTwoDifferOverLines":
    "Tá difríocht idir an dá cheann seo thar {n} líne ar thaobh amháin agus {n2} ar an taobh eile, rud atá níos mó ná mar a ailíníonn Tervin. Tá an dá leagan thíos, gan ailíniú. Níor scríobhadh rud ar bith ar an dá thaobh.",
  "links.open": "Oscail {what}",
  "links.composeTo": "Cum chuig {what}",
  "links.openAtLine": "Oscail {what} ag líne {what2}",
  "links.openAt": "Oscail {what} ag {what2}:{what3}",
  "links.openAtLine2": "Oscail {path} ag líne {what}",
  "links.openHttpLocalhost": "Oscail http://localhost:{port}",
  "links.searchFor": "Cuardaigh {what}",
  "links.openIssue": "Oscail ceist {what}",
  "links.showCommit": "Taispeáin tiomantas {text}",
  "links.commitHash": "hais tiomantais",
  "links.emailAddress": "seoladh ríomhphoist",
  "links.issueReference": "tagairt do cheist",
  "links.stackFrame": "fráma cruaiche",
  "links.thisPasteContainsLinesWithout":
    "Tá {lines} líne sa ghreamú seo. Gan greamú idir lúibíní ritheann an bhlaosc gach ceann de réir mar a thagann sé.",
  "links.thisPasteIsCharacters": "Tá an greamú seo {length} carachtar.",
  "markdown.thisLinkHasNoDestination": "Níl ceann scríbe ag an nasc seo.",
  "markdown.thisLinksDestinationContainsControl": "Tá carachtair rialaithe i gceann scríbe an naisc seo.",
  "markdown.thisLinkStartsWithAnd": "Tosaíonn an nasc seo le // agus ainmníonn sé óstach seachas conair.",
  "markdown.isNotASchemeTervin": "{name}: ní scéim í a osclaíonn Tervin.",
  "overlap.youInYourProjectDirectory": "tusa, i gcomhadlann do thionscadail",
  "overlap.anAgent": "gníomhaire",
  "overlap.on": "{by} ar {taskKey}",
  "overlap.yourProjectDirectory": "Comhadlann do thionscadail",
  "overlap.anAgentsCopy": "Cóip ghníomhaire",
  "overlap.on2": "{who} ar {runtimeName}",
  "overlap.yourProjectDirectory2": "comhadlann do thionscadail",
  "overlap.theCopyOfTheRepo": "an chóip den stór ina n-oibríonn {checkout}",
  "overlap.filesAlsoChangedBy":
    "{n, plural, one {# chomhad} two {# chomhad} few {# chomhad} many {# gcomhad} other {# comhad}} athraithe freisin ag {who}",
  "panes.sideBySide": "taobh le taobh",
  "panes.stacked": "cruachta",
  "panes.grid": "greille",
  "panes.columnsThatScroll": "colúin a scrollaíonn",
  "panes.mainAndStack": "príomhphána agus cruach",
  "placement.tervinStartedThisThreadIn":
    "Thosaigh Tervin an Thread seo i {path}, agus tuairiscíonn an runtime go bhfuil sé ag obair i {reportedCwd} ina ionad.",
  "placement.thoseDisagreeSoTervinDoes":
    "Níl an dá cheann sin ag teacht le chéile, mar sin ní deir Tervin cé na comhaid ina dtuirlingíonn a chuid eagarthóireachtaí.",
  "placement.notWhereItStarted": "ní sa áit inar thosaigh sé",
  "placement.editingTheProjectDirectoryDirectly":
    "Ag eagarthóireacht chomhadlann an tionscadail go díreach. Beidh coinbhleacht ann má chuireann Thread eile na comhaid chéanna in eagar.",
  "placement.sharedTree": "crann comhroinnte",
  "placement.tervinCutThisThreadA":
    "Ghearr Tervin worktree don Thread seo ar {branch}, agus tuairiscíonn an runtime go bhfuil sé ag obair i {reportedCwd} ina ionad.",
  "placement.thoseDisagreeSoTervinDoes2":
    "Níl an dá cheann sin ag teacht le chéile, mar sin ní éilíonn Tervin go bhfuil eagarthóireachtaí an Thread seo leithlisithe ó do chrann féin.",
  "placement.notInItsWorktree": "ní ina worktree",
  "placement.workingInItsOwnWorktree":
    "Ag obair ina worktree féin ar {branch}. Coinnítear athruithe gan tiomnú nuair a stopann an Thread seo.",
  "placement.itWasCheckedOutAt": "Rinneadh checkout de ag HEAD, mar sin níl obair nár thiomnaigh tú ann.",
  "renderer.rendererPinnedToInSettings": "Rindreálaí pionnáilte le {forced} sna socruithe.",
  "renderer.thePreviousRunStoppedResponding":
    "Stop an rith roimhe seo de bheith ag freagairt agus é ag úsáid an rindreálaí {attempted}, mar sin d'athraigh Tervin go {next}. Is féidir le Socruithe → Cuma rindreálaí a phionnáil.",
  "reviewvoice.reviewVoiceWasStoppedAfter":
    "Stopadh review-voice tar éis {stoppedAfterSecs} s; ní fios ar athraigh sé a stór.",
  "reviewvoice.reviewVoiceWasEndedBy": "Chuir comhartha deireadh le review-voice.",
  "reviewvoice.reviewVoiceExited": "Scoir review-voice {exit}.",
  "runrecord.neverRunFromTervin": "Níor ritheadh ó Tervin riamh",
  "runrecord.atStepOf": "ag céim {what} as {steps}",
  "runrecord.refusedBeforeAnythingWasSubmitted": "Diúltaithe sular seoladh rud ar bith",
  "runrecord.failedExit": "Theip{where}, scoir {exitCode} · {took}",
  "runrecord.typedOnHost": "Clóscríofa ar {host}, ní fhacthas ag rith é",
  "runrecord.maybeTypedOnHost": "Seolta chuig {host}, ní fios ar clóscríobhadh é",
  "runrecord.stoppedWaiting": "Stopadh den fheitheamh{where} · {took}",
  "runrecord.refusedSeveralCommandLines": "Diúltaithe{where}: roinnt línte ordaithe",
  "runrecord.paneStoppedReporting": "Stop an pána de thuairisciú{where} · {took}",
  "scrollback.scrollbackViMode": "Scrollback sa mhód vi",
  "scrollback.lineOf": "líne {line} as {total}",
  "scrollback.selectingLines": "línte á roghnú",
  "scrollback.selecting": "ag roghnú",
  "scrollback.pending": "{pending} ar feitheamh",
  "session.tabsSplitsEachPanesDirectory":
    "Tagann cluaisíní, scoilteanna, comhadlann gach pána agus a aschur le déanaí ar ais ag an lainseáil.",
  "session.recentOutputIsSavedUnencrypted":
    "Sábháiltear aschur le déanaí gan chriptiú, gach 30 soicind fad atá pána ag clóbhualadh, sa bhunachar sonraí áitiúil céanna leis na Blocks, agus téann sé as feidhm ar an bhfuinneog choinneála chéanna. Má mhúchann tú é seo, scriostar é agus deirtear ar oibrigh sé sin.",
  "session.aPaneWhoseSessionThe":
    "Tagann pána a bhfuil a sheisiún á choinneáil fós ag an deamhan ar ais agus é ag rith, faoi líne a deir go bhfuil an seisiún os a chionn beo; maidir le pána nach féidir leis a thabhairt ar ais, tosaíonn sé blaosc úr faoi bhun a sheanaschuir, faoin líne a deir nach bhfuil rud ar bith thuas ag rith. Deir gach pána cé acu den dá cheann é.",
  "session.theProcessesDoNotThey":
    "Ní thagann na próisis; scoir siad leis an aip, mar sin tosaíonn gach pána blaosc úr faoi bhun a sheanaschuir, agus deir sé amhlaidh.",
  "severity.refused": "Diúltaithe",
  "severity.error": "Earráid",
  "severity.warning": "Rabhadh",
  "count.errors":
    "{n, plural, one {# earráid} two {# earráid} few {# earráid} many {# n-earráid} other {# earráid}}",
  "count.warnings":
    "{n, plural, one {# rabhadh} two {# rabhadh} few {# rabhadh} many {# rabhadh} other {# rabhadh}}",
  "count.info": "{n, plural, one {# eolas} two {# eolas} few {# eolas} many {# n-eolas} other {# eolas}}",
  "count.hints": "{n, plural, one {# leid} two {# leid} few {# leid} many {# leid} other {# leid}}",
  "count.panes": "{n, plural, one {# phána} two {# phána} few {# phána} many {# bpána} other {# pána}}",
  "count.commandLines":
    "{n, plural, one {# líne ordaithe} two {# líne ordaithe} few {# líne ordaithe} many {# líne ordaithe} other {# líne ordaithe}}",
  "count.cells": "{n, plural, one {# chill} two {# chill} few {# chill} many {# gcill} other {# cill}}",
  "count.servers":
    "{n, plural, one {# fhreastalaí} two {# fhreastalaí} few {# fhreastalaí} many {# bhfreastalaí} other {# freastalaí}}",
  "count.messages":
    "{n, plural, one {# teachtaireacht} two {# theachtaireacht} few {# theachtaireacht} many {# dteachtaireacht} other {# teachtaireacht}}",
  "count.characters":
    "{n, plural, one {# charachtar} two {# charachtar} few {# charachtar} many {# gcarachtar} other {# carachtar}}",
  "blockStatus.running": "ag rith",
  "blockStatus.succeeded": "d'éirigh leis",
  "blockStatus.failed": "theip air",
  "blockStatus.interrupted": "idirbhriste",
  "blockStatus.unknown": "anaithnid",
  "steprunner.tervinDidNotSayWhich":
    "Ní dúirt Tervin cén chomhadlann ar cinneadh an chéim seo di. Tosaigh arís é.",
  "steprunner.theStepsAfterItWere":
    "{n, plural, one {Níor seoladh an # chéim ina dhiaidh.} two {Níor seoladh an # chéim ina dhiaidh.} few {Níor seoladh na # chéim ina dhiaidh.} many {Níor seoladh na # gcéim ina dhiaidh.} other {Níor seoladh na # céim ina dhiaidh.}}",
  "steprunner.stepsRanAndEachOne":
    "{name}: {n, plural, one {rith # chéim} two {rith # chéim} few {rith # chéim} many {rith # gcéim} other {rith # céim}}, agus d'éirigh le gach ceann acu.",
  "steprunner.typedOnHost":
    "{name}: clóscríofa ag an mblaosc ar {host}. Ní fheiceann Tervin ar rith sé; taispeánann an pána é.",
  "steprunner.maybeTypedOnHost":
    "{name}: tugtha do tmux ar {host}, nár dhúirt ar chlóscríobh sé é. Féach ar an bpána sula ritheann tú arís é.",
  "steprunner.typed": "clóscríofa, ní fhacthas ag rith é",
  "steprunner.maybeTyped": "seolta, ní fios ar clóscríobhadh é",
  "steprunner.oneStepOnHost":
    "Ní ghlacann an bhlaosc ar {host} ach líne amháin ag an am ó Tervin, mar ní insíonn rud ar bith ansin do Tervin cathain a chríochnaíonn céim. Rith na céimeanna seo sa bhlaosc tú féin.",
  "steprunner.wasNotStarted": "Níor tosaíodh {name}. {reason}",
  "steprunner.stoppedBeforeNothingWasSubmitted":
    "Stop {name} roimh {where}: {reason} Níor seoladh rud ar bith di.{rest}",
  "steprunner.stoppedAt": "Stop {name} ag {where}: {describeFailure}{rest}",
  "steprunner.stoppedWaitingAtNoBlock":
    "Stop {name} den fheitheamh ag {where}: níor tháinig Block di laistigh de {n, plural, one {# nóiméad} two {# nóiméad} few {# nóiméad} many {# nóiméad} other {# nóiméad}}. D'fhéadfadh sí a bheith fós ag rith sa phána. Níor maraíodh rud ar bith, agus níor seoladh rud ar bith eile.{rest}",
  "steprunner.stoppedAtFinishedInThis":
    "Stop {name} ag {where}: chríochnaigh `{command}` sa phána seo agus níorbh é an rith a sheol é, mar sin ní hé an seicheamh seo atá á dhéanamh ag an bpána a thuilleadh.{rest}",
  "steprunner.stoppedBeforeItIsCommand":
    "Stop {name} roimh {where}: is {n, plural, one {# líne ordaithe} two {# líne ordaithe} few {# líne ordaithe} many {# líne ordaithe} other {# líne ordaithe}} í, agus níor chuir an clár sa phána seo greamú idir lúibíní ar siúl, mar sin thiocfaidís mar {n, plural, one {# ordú ar leith} two {# ordú ar leith} few {# ordú ar leith} many {# n-ordú ar leith} other {# ordú ar leith}} seachas mar chéim amháin. Níor seoladh rud ar bith di.{rest}",
  "steprunner.stoppedAt2": "Stop {name} ag {where}: {reason}{rest}",
  "steprunner.wasCancelledAtNothingAfter":
    "Cealaíodh {name} ag {where}. Níor seoladh rud ar bith ina dhiaidh; tá aon rud atá ag rith sa phána cheana fós ag rith.{rest}",
  "steprunner.exit": "{status} · scoir {exitCode}",
  "steprunner.beingChecked": "á sheiceáil",
  "steprunner.waitingForPermission": "ag feitheamh le cead",
  "steprunner.waitingItsTurn": "ag fanacht lena sheal",
  "steprunner.notSubmitted": "gan seoladh",
  "steprunner.theSequence": "an seicheamh",
  "steprunner.stepOf": "céim {what} as {n}, `{command}`",
  "steprunner.underWay.checking": "{name}: {where} á sheiceáil.",
  "steprunner.underWay.waiting": "{name}: ag feitheamh le cead do {where}.",
  "steprunner.underWay.running": "{name}: {where} á rith.",
  "steprunner.underWay.finished": "{name}: críochnaithe ag {where}.",
  "steprunner.finished": "críochnaithe",
  "steprunner.itFailed": "theip air.",
  "steprunner.itExited": "scoir sé {exitCode}.",
  "steprunner.itWasInterrupted": "idirbhriseadh é.",
  "steprunner.tervinCouldNotTellWhether":
    "Níorbh fhéidir le Tervin a rá ar éirigh léi, mar sin stop an seicheamh ansin.",
  "steprunner.thisPaneHasNoShell":
    "Níl blaosc ag rith sa phána seo, mar sin níl rud ar bith ann le seicheamh a sheoladh chuige.",
  "steprunner.aSequenceStopsOnThe":
    "Stopann seicheamh ag an gcéad chéim nach n-éiríonn léi, agus ní féidir leis an bpána seo a thuairisciú cad a rinne céim. {reason}",
  "steprunner.containsTheControlCharacterWhich":
    "Tá an carachtar rialaithe {control} i {which}, a ngníomhaíonn teirminéal air mar eochair seachas é a chlóscríobh mar théacs, mar sin ní thiocfadh sé mar an t-aon ordú atá liostaithe.",
  "steprunner.containsWhichIsNotDrawn":
    "Tá {unseen} i {which}, nach dtarraingítear mar é féin san áit a liostaítear an chéim, mar sin níorbh é an rud a ritheadh an líne a taispeánadh.",
  "steprunner.isCommandLinesAndTervin":
    "Is é atá i {which} ná {n, plural, one {# líne ordaithe} two {# líne ordaithe} few {# líne ordaithe} many {# líne ordaithe} other {# líne ordaithe}}, agus seolann Tervin céim mar líne amháin: bheadh gach líne nua ina Return, nó léifeadh eagarthóir nach bhfeiceann Tervin mar eochracha iad. Rith de láimh é, nó roinn ina chéimeanna é.",
  "steprunner.isBlankSoItsReturn":
    "Tá {which} bán, mar sin rithfeadh a Return cibé rud atá clóscríofa ag an leid.",
  "steprunner.thisSequenceHasNoSteps": "Níl céim ar bith sa seicheamh seo.",
  "steprunner.stepOf2": "Céim {what} as {n}",
  "steprunner.tervinHasNoWayTo": "Níl aon bhealach ag Tervin scríobh chuig an bpána seo a thuilleadh.",
  "steprunner.theSequenceEndedBeforeThis": "Chríochnaigh an seicheamh “{name}” sular freagraíodh é seo.",
  "steprunner.tervinRulesCouldNotBe": "Níorbh fhéidir fiafraí de Tervin Rules faoin gcéim seo: {reason}",
  "steprunner.thePermissionRequestWasDenied": "Diúltaíodh an t-iarratas cead.",
  "steprunner.thisStepWasEditedTimes":
    "Cuireadh an chéim seo in eagar {mAXEDITSPERSTEP} uair gan í a fhaomhadh.",
  "steprunner.theEditedCommand": "An t-ordú curtha in eagar",
  "steprunner.thePermissionRequestCameBack":
    "Tháinig an t-iarratas cead ar ais mar “{result}”, nach freagra é ar féidir leis an tógáil seo gníomhú air.",
  "store.terminalFirst": "Teirminéal ar dtús",
  "store.terminalInspectorClosed": "Teirminéal, iniúchóir dúnta",
  "store.missionControl": "Ionad rialaithe misin",
  "store.agentsNoInspectorBesideIt": "Gníomhairí, gan iniúchóir taobh leis",
  "store.reviewDesk": "Deasc athbhreithnithe",
  "store.reviewInspectorOpen": "Review, iniúchóir oscailte",
  "store.debugBench": "Binse dífhabhtaithe",
  "store.diagnosticsInspectorOpen": "Diagnóisic, iniúchóir oscailte",
  "store.broadcastToPanes":
    "Craoladh · {total, plural, one {# phána} two {# phána} few {# phána} many {# bpána} other {# pána}}",
  "store.broadcastToTabs":
    "Craoladh · {total, plural, one {# phána} two {# phána} few {# phána} many {# bpána} other {# pána}} i {tabs, plural, one {# chluaisín} two {# chluaisín} few {# chluaisín} many {# gcluaisín} other {# cluaisín}}",
  "store.broadcastToSome":
    "Craoladh · {reachable} as {total, plural, one {# phána} two {# phána} few {# phána} many {# bpána} other {# pána}}; {why}",
  "store.broadcastToSomeInTabs":
    "Craoladh · {reachable} as {total, plural, one {# phána} two {# phána} few {# phána} many {# bpána} other {# pána}} i {tabs, plural, one {# chluaisín} two {# chluaisín} few {# chluaisín} many {# gcluaisín} other {# cluaisín}}; {why}",
  "store.oneShellHasExited": "tá deireadh le blaosc amháin",
  "store.shellsHaveExited": "tá deireadh le {exited} blaosc",
  "store.oneHasNoSessionYet": "níl seisiún fós ag ceann amháin",
  "store.haveNoSessionYet": "níl seisiún fós ag {starting}",
  "store.oneHasLostItsSupervisor": "chaill ceann amháin a mhaoirseoir",
  "store.haveLostTheirSupervisor": "chaill {lost} a maoirseoir",
  "store.broadcastIsOnWhatYou":
    "Tá craoladh ar siúl: téann a gclóscríobhann tú i bpána a chlúdaíonn sé chuig gach pána a chlúdaíonn sé ag an am céanna. Ní chuireann rud ar bith geata air, agus seoltar greamú a dheimhníonn tú uair amháin chuig gach ceann acu. Ní cheanglaíonn pánaí nua; múch é agus cuir ar siúl arís é chun iad a chur san áireamh.",
  "store.broadcastIsHoldingAPane":
    "Tá craoladh á choinneáil siar: tá pána a chlúdaíonn sé ag léamh ionchur nach macallaíonn sé (leid fhocail faire), mar sin ní shroicheann a gclóscríobhann tú na cinn eile. Atosaíonn sé nuair a fhreagraítear an leid sin.",
  "store.aShell": "blaosc",
  "store.n1PaneRunningAnAgent": "Fágadh 1 phána ar lár ina raibh gníomhaire ag rith: {agents}.",
  "store.panesRunningAnAgentWere": "Fágadh {n} pána ar lár ina raibh gníomhaire ag rith: {agents}.",
  "store.n1PaneOnTheAlternate": "Fágadh 1 phána ar an scáileán malartach ar lár: {fullScreen}.",
  "store.panesOnTheAlternateScreen": "Fágadh {n} pána ar an scáileán malartach ar lár: {fullScreen}.",
  "store.thisMachine": "an meaisín seo",
  "store.theWindowIsTooNarrow":
    "Tá an fhuinneog róchúng chun an t-iniúchóir a chur taobh leis an teirminéal gan an teirminéal a thabhairt faoi bhun 80 colún. Leathnaigh an fhuinneog agus tiocfaidh an t-iniúchóir ar ais má bhí sé oscailte.",
  "store.theAgentsSurfaceIsThe":
    "Is é dromchla na nGníomhairí an Thread, mar sin níl aon rud ag an iniúchóir le cur leis taobh leis. Osclaíonn sé ar gach dromchla eile.",
  "store.sWorktreeIsNotOn":
    "Níl worktree {title}, {worktree}, ar an diosca a thuilleadh, mar sin níor osclaíodh teirminéal ann. {reason}",
  "store.nothingToDetachThisPane":
    "Níl rud ar bith le dícheangal: is é an pána seo an t-aon cheann ina chluaisín.",
  "store.broadcastNeedsASecondPane":
    "Teastaíonn an dara pána sa chluaisín seo le haghaidh craolta: clúdaíonn sé na pánaí atá oscailte nuair a chuireann tú ar siúl é, agus ní cheanglaíonn pánaí a osclaítear ina dhiaidh sin.",
  "store.broadcastWasNotSwitchedOn":
    "Níor cuireadh craoladh ar siúl: teastaíonn dhá phána ar a laghad nach bhfágann sé ar lár, agus tá {n} sa chluaisín seo. {leftOut}",
  "store.whatYouTypeInThis": "A gclóscríobhann tú sa phána seo, ní shroicheann sé ach é.",
  "store.focusOneAndChooseIn": "Cuir fócas ar cheann agus roghnaigh “{add}” sa phailéad chun é a chur leis.",
  "store.moreWereAlsoRefused": "Diúltaíodh {n} eile freisin.",
  "store.customPalettesLoadedRefused":
    "Lódáladh {n, plural, one {# phailéad saincheaptha} two {# phailéad saincheaptha} few {# phailéad saincheaptha} many {# bpailéad saincheaptha} other {# pailéad saincheaptha}}. Diúltaithe: {first}.{more}",
  "store.moreWereAlsoBroughtForward": "Tugadh {n} eile chun tosaigh freisin.",
  "store.theStoredWindowThemeIs":
    "Ní ceann atá ag an tógáil seo é an téama fuinneoige stóráilte {jSON}, mar sin tá an fhuinneog dorcha. Roghnaigh téama i Socruithe → Cuma.",
  "store.theStoredTerminalPaletteIs":
    "Níl an pailéad teirminéil stóráilte {jSON} suiteáilte anseo, mar sin tarraingítear pánaí i {findPalette}. Roghnaigh ceann i Socruithe → Cuma ina áit.",
  "store.tervinCouldNotReadWhat":
    "Níorbh fhéidir le Tervin a léamh cén obair chúlra a rinne sé sa seisiún seo, mar sin ní liostaíonn an Deck aon chuid di. {reason}",
  "store.aProgramOnAskedTo":
    "D'iarr clár ar {where} {bytes} beart a scríobh chuig an ngearrthaisce. Tá scríobh chuig an ngearrthaisce socraithe ar Diúltaigh, mar sin níor scríobhadh rud ar bith.",
  "store.aProgramOnWroteTo":
    "Scríobh clár ar {where} chuig an ngearrthaisce. Ceadaíonn tú an t-óstach seo i gcónaí; cealaíonn Socruithe → Tervin Rules é sin.",
  "store.aProgramOnAskedTo2":
    "D'iarr clár ar {where} {bytes} beart a scríobh chuig an ngearrthaisce. Ceadaíonn tú an t-óstach seo, ach dhiúltaigh an córas an scríobh, mar sin níl an ghearrthaisce athraithe. Caithfidh an fhuinneog a bheith faoi fhócas le go dtuirlingeoidh scríobh.",
  "store.theClipboardWriteFromWas":
    "Ceadaíodh an scríobh chuig an ngearrthaisce ó {host}, ach dhiúltaigh an córas é, mar sin níl an ghearrthaisce athraithe. Ní féidir le webview scríobh chuici fad nach bhfuil a fhuinneog faoi fhócas.",
  "store.thereIsNoTerminalProfile": "Níl próifíl teirminéil darb ainm {id} ann.",
  "store.couldNotBeRead": "Níorbh fhéidir {name} a léamh: {reason}",
  "store.isStoredAsALaunch":
    "Tá {name} stóráilte mar chumraíocht lainseála agus ní ceann í a thuilleadh. Déan dearmad air agus sábháil an socrú arís.",
  "store.aLaunchConfigurationNeedsA": "Teastaíonn ainm ó chumraíocht lainseála.",
  "store.thereIsNothingHereThat":
    "Níl rud ar bith anseo ar féidir é a athoscailt, mar sin níl rud ar bith le sábháil. Ní féidir pána ina bhfuil gníomhaire ag rith a atosú; tá a Thread i Stair.",
  "store.describesNoPaneThatCan":
    "Ní dhéanann “{name}” cur síos ar aon phána is féidir a oscailt, mar sin níor osclaíodh rud ar bith.",
  "store.tervinCouldNotReadIts":
    "Níorbh fhéidir le Tervin a iarratais cead atá ar feitheamh a léamh, mar sin d'fhéadfadh ceann atá ag feitheamh gan a bheith ar an scáileán, agus d'fhéadfadh ceann a freagraíodh in áit eile a bheith fós ann. {reason}",
  "store.backTo": "Ar ais go {title}",
  "store.thePane": "an pána",
  "store.backTo2": "Ar ais go {panes}",
  "store.theSessionEndedBeforeA":
    "Chríochnaigh an seisiún sula bhféadfaí leid choinnithe a sheoladh. Tá sí coinnithe os cionn bhosca na teachtaireachta: “{summarise}”",
  "store.theSessionEndedBeforeHeld":
    "Chríochnaigh an seisiún sula bhféadfaí {n} leid choinnithe a sheoladh. Tá siad coinnithe os cionn bhosca na teachtaireachta.",
  "store.sendingAHeldPromptFailed": "Theip ar leid choinnithe a sheoladh: {unsent} (“{summarise}”)",
  "store.hasNoWindowsToAttach":
    "Níl fuinneoga ag “{session}” le ceangal, mar sin níor osclaíodh rud ar bith.",
  "store.aTmuxSession": "seisiún tmux",
  "store.tmuxAddedAWindowTo":
    "Chuir tmux fuinneog le {session}, nach dtaispeántar anseo. Dícheangail agus ceangail arís chun é a fheiceáil mar chluaisín.",
  "store.tmuxControlModeEnded": "Tá deireadh le mód rialaithe tmux",
  "store.controlModeToEnded": "Tá deireadh leis an mód rialaithe le {session}. {ended}",
  "store.files":
    "{n, plural, one {# chomhad} two {# chomhad} few {# chomhad} many {# gcomhad} other {# comhad}}",
  "store.commands": "{n, plural, one {# ordú} two {# ordú} few {# ordú} many {# n-ordú} other {# ordú}}",
  "store.openProjectDirectoryInThe":
    "Oscail “Comhadlann an tionscadail” i bpailéad na n-orduithe chun é a léamh.",
  "store.itsTriggersAreAlreadyMatching":
    "{n, plural, one {Tá a # truicear} two {Tá a # thruicear} few {Tá a # thruicear} many {Tá a # dtruicear} other {Tá a # truicear}} ag meaitseáil aschur an tionscadail seo cheana, rud nach ritheann rud ar bith; is éard a chlúdaíonn an cumasú ansin ná na horduithe a ritheann siad agus na Thread a thosaíonn siad.",
  "store.itsPolicyYamlHas1":
    "Tá 1 riail ina policy.yaml a dhiúltaíonn nó a fhiafraíonn, agus ní fhanann sí go gcumasófar an chomhadlann seo. Deir Socruithe, Faomhadh an bhfuil sí i bhfeidhm.",
  "store.itsPolicyYamlHasRules":
    "Tá {restricting} riail ina policy.yaml a dhiúltaíonn nó a fhiafraíonn, agus ní fhanann siad go gcumasófar an chomhadlann seo. Deir Socruithe, Faomhadh cé na cinn atá i bhfeidhm.",
  "store.theRestOfTheDirectory":
    "{rules} Níl an chuid eile den chomhadlann cumasaithe go mbeidh sí léite arís.",
  "store.nothingFromItIsEnabled": "Níl aon chuid di cumasaithe go mbeidh sí léite arís.",
  "store.hasACommittedTervinDirectory":
    "Tá comhadlann .tervin/ thiomanta ag {projectRoot} a athraíodh ó chumasaigh tú í: {files}, {commands}. {off}{matching} {read}",
  "store.theRestOfTheDirectory2":
    "{rules} Níl an chuid eile den chomhadlann cumasaithe, agus níor ritheadh rud ar bith.",
  "store.nothingInItIsEnabled": "Níl aon chuid di cumasaithe, agus níor ritheadh rud ar bith.",
  "store.hasACommittedTervinDirectory2":
    "Tá comhadlann .tervin/ thiomanta ag {projectRoot}: {files}, {commands}. {off}{matching} {read}",
  "store.theProjectRootIsNow":
    "Is é {root} fréamh an tionscadail anois; {kept}, agus baineann an t-aistriú leis an gcéad Thread eile a thosaítear.",
  "store.aFew": "cúpla",
  "tasklist.inProgress": "ar siúl",
  "tasklist.toDo": "le déanamh",
  "tasklist.withNoStateGiven": "gan staid tugtha",
  "templates.opensinIsNeitherFolderNor": "ní `folder` ná `worktree` é `opensIn`",
  "templates.questionsIsNotAList": "ní liosta de {mAXQUESTIONS} ar a mhéad é `questions`",
  "templates.question": "ceist {index} {why}",
  "templates.isNotAQuestion": "ní ceist í",
  "templates.hasNoUsableName": "níl `name` inúsáidte aici",
  "templates.hasTheNameOfAn": "tá ainm ceann níos luaithe uirthi",
  "templates.hasAKindTervinDoes": "tá `kind` aici nach eol do Tervin",
  "templates.hasAChoicesCommandWhich":
    "tá `choices_command` aici, rud nach féidir a bheith ag ceist leagain amach",
  "templates.hasAThatIsNot": "tá `{key}` aici nach gnáth-théacs é",
  "templates.hasChoicesThatAreNot": "tá `choices` aici nach liosta gnáth-théacs iad",
  "templates.didNotSayWhatIt": "Ní dúirt {silent} cad a choinníonn sé.",
  "templates.aLayoutHoldsAtMost":
    "Coinníonn leagan amach {mAXLAYOUTWINDOWS} fuinneog ar a mhéad, mar sin níor sábháladh é.",
  "templates.thisLayoutsSoItWas": "{problem} sa leagan amach seo, mar sin níor sábháladh é.",
  "terminalimage.thePictureIsDamagedAnd": "Tá an pictiúr damáistithe agus ní féidir é a tharraingt.",
  "terminalimage.thisWindowCouldNotDraw": "Níorbh fhéidir leis an bhfuinneog seo an pictiúr a tharraingt.",
  "threadstate.tervinCanSeeWhatThis":
    "Feiceann Tervin a ndéanann an Thread seo ach ní féidir leis é a stopadh, mar sin is taifead é seo seachas geata.",
  "threadstate.scfsGatesDecideThisRun":
    "Cinneann geataí SCF an rith seo. Freagair ceann in SCF, nó ó Board, SCF, Faomhadh; stiúir é in SCF.",
  "threadstate.structured": "Struchtúrtha",
  "threadstate.enhancedCli": "CLI feabhsaithe",
  "threadstate.genericTerminal": "Teirminéal cineálach",
  "threadstate.answers": "Freagraí",
  "threadstate.cannotAct": "ní féidir leis gníomhú",
  "toastverbs.view": "Féach",
  "toastverbs.review": "Review",
  "toastverbs.terminal": "Teirminéal",
  "toastverbs.auditLog": "Loga iniúchta",
  "toastverbs.refusedRecordedInTheAudit": "Diúltaithe. Taifeadta san iniúchadh.",
  "toastverbs.verdictRequestedOn": "Iarradh breithiúnas ar {title}",
  "triggers.notEnabled": "gan chumasú",
  "triggers.projectDirectoryShowsWhatIs":
    "Taispeánann Comhadlann an tionscadail a bhfuil ann agus a gclúdaíonn an cumasú.",
  "triggers.enabledForFilesThatHave": "cumasaithe do chomhaid a athraíodh ó shin",
  "triggers.enabledButForOtherFiles":
    "cumasaithe, ach do chomhaid eile seachas na cinn ar léadh an truicear seo astu",
  "triggers.tervinLoadsTheEnabledOnes":
    "Lódálann Tervin na cinn chumasaithe leis féin laistigh de chúpla soicind.",
  "triggers.runACommand2": "ordú a rith",
  "triggers.runCommands": "{run} ordú a rith",
  "triggers.startAThread": "Thread a thosú",
  "triggers.startThreads": "{startThread} Thread a thosú",
  "triggers.triggerMatchedAndItComes":
    "Mheaitseáil truicear “{triggerName}”, agus tagann sé ó chomhadlann .tervin/ an tionscadail seo, atá {because}. D'iarr sé {asked}. Ní dhearna Tervin.",
  "triggers.noOtherTriggerRunsA":
    "Ní ritheann aon truicear eile ordú sa phána sin ina áit go gcríochnaíonn an t-ordú ar mheaitseáil sé ann.",
  "triggers.triggerMatchedAgainWhileIt":
    "Mheaitseáil truicear “{triggerName}” arís fad a bhí sé fós ag feitheamh le críochnú an ordaithe ar mheaitseáil sé ann, mar sin níor seoladh `{first}` faoi dhó. Ritear ordú amháin don ordú a mheaitseáil, ní ceann do gach líne de.",
  "triggers.triggerMatchedAgainWhileThe":
    "Mheaitseáil truicear “{triggerName}” arís fad a bhí an t-ordú a rith sé an uair dheireanach fós ag rith, mar sin níor ritheadh `{first}` an dara huair.",
  "triggers.triggerMatchedAgainWithinSeconds":
    "Mheaitseáil truicear “{triggerName}” arís laistigh de {round} soicind óna rith féin, mar sin níor ritheadh `{first}` arís. Is é seo a choisceann truicear ó lasadh ar aschur an ordaithe a rith sé.",
  "triggers.triggerMatchedInAPane":
    "Mheaitseáil truicear “{triggerName}” i bpána nach bhfuil oscailte a thuilleadh, mar sin níor ritheadh `{first}`.",
  "triggers.triggerMatchedAndThatPane":
    "Mheaitseáil truicear “{triggerName}”, agus tá an pána sin coinnithe do thruicear de chuid .tervin/ an tionscadail seo ar coinníodh a ordú siar, go gcríochnaíonn an t-ordú ar mheaitseáil sé ann, mar sin níor seoladh `{first}` ina áit.",
  "triggers.triggerMatchedAndTervinIs":
    "Mheaitseáil truicear “{triggerName}”, agus tá Tervin ag rith rud éigin cheana ag leid an phána sin, mar sin níor seoladh `{first}`.",
  "triggers.triggerMatchedAndThePane":
    "Mheaitseáil truicear “{triggerName}”, agus níor thuairiscigh an pána ar mheaitseáil sé ann aon teorainn ordaithe: pána taobh istigh de `ssh`, nó ceann nach bhfuil comhtháthú Tervin ag a bhlaosc. Ní féidir le Tervin a rá an bhfuil an pána sin ag leid, mar sin níor clóscríobhadh `{first}` isteach ann.",
  "triggers.triggerWaitedMinutesAndDid":
    "D'fhan truicear “{triggerName}” {round} nóiméad agus ní fhaca sé an t-ordú ar mheaitseáil sé ann ag sroicheadh leide, mar sin níor seoladh `{first}`. Ní chlóscríobhann Tervin ordú truicir ach ag leid.",
  "triggers.triggerCouldNotWatchFor":
    "Níorbh fhéidir le truicear “{triggerName}” faire a dhéanamh ar chríochnú an ordaithe ar mheaitseáil sé ann, mar sin níor seoladh `{first}`: {reason}",
  "triggers.triggerMatchedInAPane2":
    "Mheaitseáil truicear “{triggerName}” i bpána a dúnadh sular chríochnaigh an t-ordú ar mheaitseáil sé ann, mar sin níor ritheadh `{first}`.",
  "triggers.triggerWaitedForTheCommand":
    "D'fhan truicear “{triggerName}” le críochnú an ordaithe ar mheaitseáil sé ann, agus faoin am sin bhí Tervin ag rith rud éigin eile ag leid an phána sin, mar sin níor seoladh `{first}`.",
  "triggers.triggerCouldNotBeRun":
    "Níorbh fhéidir truicear “{triggerName}” a rith: {reason} Ní fios ar shroich `{first}` an pána.",
  "triggers.triggerAsksToStartA":
    "Iarrann truicear “{triggerName}” Thread a thosú agus ní iarrann sé an t-aschur a mheaitseáil sé a cheangal, mar sin níor tosaíodh rud ar bith agus níor fhág rud ar bith an meaisín seo. Ceanglaíonn an gníomh sin aschur an ordaithe ar mheaitseáil sé ann, agus ní dhéanann sé é ach do thruicear a deir amhlaidh.",
  "triggers.triggerAsksToStartA2":
    "Iarrann truicear “{triggerName}” Thread a thosú agus aschur an ordaithe mheaitseáilte ceangailte, agus níor thuairiscigh an pána ar mheaitseáil sé ann aon teorainn ordaithe: pána taobh istigh de `ssh`, nó ceann nach bhfuil comhtháthú Tervin ag a bhlaosc. Níl aon aschur stóráilte le ceangal, mar sin níor tosaíodh Thread.",
  "triggers.triggerMatchedAgainWhileIt2":
    "Mheaitseáil truicear “{triggerName}” arís fad a bhí sé ag feitheamh cheana le críochnú an ordaithe ar mheaitseáil sé ann. Tosaítear Thread amháin don ordú sin, ní ceann do gach líne a mheaitseáil.",
  "triggers.triggerStartedAThreadLess":
    "Thosaigh truicear “{triggerName}” Thread níos lú ná {round} soicind ó shin, mar sin níor thosaigh sé ceann eile don ordú seo. Is é seo a choisceann lúb d'orduithe a theipeann ó bheith ina ghníomhaire do gach ceann.",
  "triggers.triggerWaitedMinutesAndDid2":
    "D'fhan truicear “{triggerName}” {round} nóiméad agus ní fhaca sé an t-ordú ar mheaitseáil sé ann ag críochnú, mar sin níor tosaíodh Thread agus níor seoladh rud ar bith.",
  "triggers.triggerCouldNotWatchFor2":
    "Níorbh fhéidir le truicear “{triggerName}” faire a dhéanamh ar chríochnú an ordaithe ar mheaitseáil sé ann, mar sin níor tosaíodh Thread: {reason}",
  "triggers.triggerCouldNotReadThe":
    "Níorbh fhéidir le truicear “{triggerName}” aschur `{command}` a léamh, mar sin níor tosaíodh Thread: {reason}",
  "triggers.triggerStartedAThreadWith":
    "Thosaigh truicear “{triggerName}” Thread agus aschur `{command}` ceangailte.",
  "triggers.triggerCouldNotStartA":
    "Níorbh fhéidir le truicear “{triggerName}” Thread a thosú do `{command}`: {reason}",
  "triggers.triggerHasMatchedLinesThe": "Mheaitseáil truicear “{name}” {n} líne. An ceann is déanaí: {line}",
  "triggers.markTheMatchedLine": "an líne mheaitseáilte a mharcáil",
  "triggers.saySoInTheNotice2": "é sin a rá sa ráille fógraí",
  "triggers.noteTheMatchOnThe2": "an mheaitseáil a bhreacadh ar an Block",
  "triggers.runACommand3": "ordú a rith",
  "triggers.startAThread2": "Thread a thosú",
  "triggers.notPerformed": "{highlight} (gan déanamh)",
  "triggers.withTheOutputAttached": "{startThread} agus an t-aschur ceangailte",
  "triggers.notStartedNoOutputAttached": "{startThread} (gan tosú: níl aschur ceangailte)",
  "triggers.nothingThisTriggerMatchesIn": "gan rud ar bith: meaitseálann an truicear seo go ciúin",
  "triggers.whenOutputMatches": "nuair a mheaitseálann aschur /{pattern}/ · {trigger}",
  "triggers.waiting": "ag feitheamh",
  "triggers.aCommandThisTriggerAsked":
    "Tá ordú a d'iarr an truicear seo a rith ag feitheamh le cinneadh. Ní sheoltar rud ar bith go bhfreagraítear é, agus ní rud é a fhreagairt is féidir le truicear a dhéanamh dó féin.",
  "triggers.off": "múchta",
  "triggers.theCommittedFileSwitchedThis": "Mhúch an comhad tiomnaithe an truicear seo.",
  "triggers.notRunning": "gan rith",
  "triggers.inForce": "i bhfeidhm",
  "triggers.commandsItRuns":
    "{n, plural, one {# ordú} two {# ordú} few {# ordú} many {# n-ordú} other {# ordú}} a ritheann sé",
  "triggers.threadsItStarts":
    "{n, plural, one {# Thread} two {# Thread} few {# Thread} many {# Thread} other {# Thread}} a thosaíonn sé",
  "triggers.withheldThisProjectsTervinIs":
    "Coinnithe siar: {held}. Tá .tervin/ an tionscadail seo faofa, agus léadh an truicear seo ó chomhaid eile seachas na cinn fhaofa, a lódálann Tervin leis féin laistigh de chúpla soicind. Tá an patrún ag meaitseáil anois, rud nach ritheann rud ar bith.",
  "triggers.offUntilApproved":
    "Múchta go bhfaomhtar .tervin/ an tionscadail seo: {held}. Tá an patrún ag meaitseáil anois, rud nach ritheann rud ar bith.",
  "triggers.offUntilApprovedAgain":
    "Múchta go bhfaomhtar .tervin/ an tionscadail seo arís: {held}. Tá an patrún ag meaitseáil anois, rud nach ritheann rud ar bith.",
  "viewport.linesBelow":
    "{n, plural, one {# líne} two {# líne} few {# líne} many {# líne} other {# líne}} thíos",
  "dictationMark.esc": "esc",
  "sidebar.tervin": "Tervin",
  "toastHost.notices": "Fógraí",
  "toastHost.dismiss": "Ruaig",
  "agents.answerTo": "Freagra ar: {question}",
  "agents.howThisWasSettled": "Conas a socraíodh é seo",
  "agents.resolve": "Réitigh",
  "agents.nothingIsWaitingOnYou": "Níl rud ar bith ag feitheamh leat.",
  "agents.readingTheThreadsThisProject": "Ag léamh na Thread a rith an tionscadal seo.",
  "agents.theThreadsThisProjectHas":
    "Níorbh fhéidir na Thread a rith an tionscadal seo a léamh, mar sin ní comhaireamh ar bith díobh an liosta folamh seo.",
  "agents.noAgentThreadsYet": "Níl Thread gníomhaire ar bith fós.",
  "previews.previews": "Réamhamhairc",
  "previews.isDrivingThisPage": "Tá {name} ag tiomáint an leathanaigh seo",
  "previews.noAgentIsDrivingThis": "Níl gníomhaire ar bith ag tiomáint an leathanaigh seo",
  "previews.lastAction": "An gníomh deireanach: {last}",
  "previews.stopDrivingAndCloseThis": "Stop an tiomáint agus dún an réamhamharc seo",
  "previews.stop": "Stop",
  "previews.letAnAgentDrive": "Lig do ghníomhaire tiomáint",
  "agents.you": "Tusa",
  "agents.observed": "{label} · breathnaithe",
  "agents.approved": "Faofa.",
  "agents.startAgentAbove": "Tosaigh gníomhaire thuas",
  "agents.startsOne": "tosaíonn sé ceann.",
  "agents.historyUnderMoreInThe": "Stair, faoi Tuilleadh sa bharra taoibh,",
  "agents.holdsThemUnderDecisions": "coinníonn sé iad faoi Cinntí.",
  "agents.agents": "Gníomhairí",
  "phases.circuitBreaker": "{state}, circuit-breaker",
  "phases.sinceCircuitBreaker": "{state} ó {day}{at}, circuit-breaker",
  "phases.circuitBreakerSessionOpenCb": "seisiún circuit-breaker oscailte; níorbh fhéidir fiafraí de `cb`",
  "board.board": "Board",
  "board.newTask": "Task nua",
  "board.theBoardCouldNotBe": "Níorbh fhéidir an Board a léamh",
  "board.readTheBoardAgain": "Léigh an Board arís",
  "board.nothingOnTheBoardYet": "Níl rud ar bith ar an Board fós.",
  "board.openSpecs": "Oscail Specs",
  "board.aTaskIsOnePiece":
    "Is píosa amháin d'obair tharmligthe é Task: spec a scríobh duine éigin, Role, agus brainse ar a ritheann sé. Is iad na Specs na comhaid faoi .tervin/specs/ sa tionscadal seo, agus cinn spec-kit faoi specs/. Cuireann faomhadh plean nó iompórtáil tasks.md faoi Specs a Tasks isteach anseo, agus cuireann Task nua thuas ceann isteach.",
  "board.deleteThisTask": "Scrios an Task seo?",
  "board.goesWithItsTransitionsIts":
    "Imíonn {key}, lena aistrithe, a bhreithiúnais agus aon iarratas geata atá ina sheasamh air. Tá a rónna Ledger séalaithe agus fanann siad. Ní féidir rud ar bith anseo a chealú.",
  "board.goesWithItsAcceptanceCriteria":
    "Imíonn {key}, lena {criteria} critéar glactha, a aistrithe, a bhreithiúnais agus aon iarratas geata atá ina sheasamh air. Tá a rónna Ledger séalaithe agus fanann siad. Ní féidir rud ar bith anseo a chealú.",
  "board.archiveKeepsTheCardAnd":
    "Coinníonn Cartlannaigh an cárta agus gach rud a thaifead sé, agus tógann sé den Board é.",
  "board.keepIt": "Coinnigh é",
  "board.delete": "Scrios",
  "newTask.theOpenProjectHasNot":
    "Níor léadh an tionscadal oscailte fós, mar sin níl Board ann le é seo a chur air.",
  "newTask.filed": "Cuireadh {key} isteach.",
  "hostBoard.title": "Board fillteáin ar {host}",
  "hostBoard.mac": "Taispeáin Board an Mac seo",
  "hostBoard.about":
    "Baineann na Tasks seo leis an bhfillteán seo ar {host}. Coinnítear an liosta ar an Mac seo, agus ní fhiafraítear aon rud de {host} chun é a thaispeáint.",
  "hostBoard.reconnected": "Ceangailte arís le {host}. Tá a chluaisín oscailte i dTeirminéal.",
  "hostBoard.place": "Fillteán ar {host}:",
  "hostBoard.reading": "Ag léamh na Tasks…",
  "hostBoard.none": "Níl aon Task don fhillteán seo fós.",
  "hostBoard.launch": "Lainseáil ar {host}",
  "hostBoard.look": "Ag fiafraí de {host} cén tiomantas a bhfuil an fillteán seo air…",
  "hostBoard.lookAgain": "Fiafraigh arís",
  "hostBoard.close": "Dún",
  "hostBoard.review": "Bog go In review",
  "hostBoard.done": "Marcáil mar déanta",
  "hostBoard.merges":
    "Tá an obair ar bhrainse {branch} ar {host}. Ní fhaigheann Tervin í agus ní chumascann sé í.",
  "hostBoard.sendBack": "Seol {key} ar ais",
  "hostBoard.sendBack.why":
    "Fanann an Task le gníomhaire eile, a seoltar an nóta seo chuige ag an lainseáil.",
  "hostBoard.reject": "Diúltaigh {key}",
  "hostBoard.reject.why": "Coinnítear an nóta leis an Task. Ní scriostar aon rud ar {host}.",
  "newTask.there":
    "Coinnítear an Task ar an Mac seo, don fhillteán seo ar {host}. Seoltar an teideal agus na critéir chuig gníomhaire a lainseáiltear air.",
  "newTask.newTask": "Task nua",
  "newTask.anAgentLaunchedOnIt":
    "Seoltar an teideal agus na critéir chuig gníomhaire a lainseáiltear air. Faoi Spec nár fhaomh aon duine, fanann sé sa riaráiste go bhfaomhann duine éigin é.",
  "newTask.title": "Teideal",
  "newTask.spec": "Spec",
  "newTask.noSpec": "Gan Spec",
  "newTask.role": "Role",
  "newTask.noRole": "Gan Role",
  "newTask.acceptanceCriteriaOneOnEach": "Critéir ghlactha, ceann ar gach líne",
  "newTask.notesFromTheBlock": "Nótaí ón Block",
  "newTask.ranInKeptOnThe":
    "Ritheadh i {cwd}. Coinnithe ar an Task. Ní sheolann lainseáil chuig a ghníomhaire iad; cuireann Grill, rith Orbit agus dréacht an pull request san áireamh iad.",
  "newTask.cancel": "Cealaigh",
  "newTask.filing": "Á chur isteach…",
  "newTask.fileTask": "Cuir Task isteach",
  "sendBack.sendBack": "Seol {key} ar ais",
  "sendBack.itsAgentIsSentThis":
    "Seoltar an nóta seo chuig a ghníomhaire. San áit a bhfuil an gníomhaire imithe, fanann an Task le ceann eile, a seoltar chuige é ag an lainseáil.",
  "sendBack.note": "Nóta",
  "sendBack.cancel": "Cealaigh",
  "sendBack.sendBack2": "Seol ar ais",
  "lanes.lane": "Lána {lane}",
  "lanes.port": "Port {port}",
  "lanes.tervinHasNoRecordThat": "Níl taifead ag Tervin gur thosaigh a ghníomhaire.",
  "lanes.pickedByYou": "{title} roghnaithe agatsa",
  "lanes.ofLanesStillWorking": "{working} as {n} lána fós ag obair",
  "lanes.lanesNotAllObservedIn": "{n} lána, níor breathnaíodh iad ar fad san fhuinneog seo",
  "lanes.noLaneIsStillWorking": "Níl aon lána ag obair a thuilleadh. Roghnaigh ceann i Review",
  "board.backlog2": "Riaráiste",
  "board.held": "Coinnithe",
  "board.blocked": "Blocáilte",
  "board.aVerdictIsPendingAnswer":
    "Tá breithiúnas ar feitheamh. Freagair é i mbarra breithiúnais Review sula mbogann tú an cárta seo.",
  "board.portIsAlsoRecordedOn": "Tá Port {port} taifeadta freisin ar {key}",
  "board.portIsMentionedListeningIn": "Luaitear Port {port} ag éisteacht i Block {id} de {key}",
  "board.theProjectMovedWhileThat":
    "Bhog an tionscadal fad a bhí an roghchlár sin oscailte, mar sin ní dhearnadh rud ar bith leis an gcárta sin.",
  "board.theProjectMovedDuringThat":
    "Bhog an tionscadal le linn an tarraingthe sin, mar sin ní dhearnadh rud ar bith leis an gcárta sin.",
  "board.openVerdictBar": "Oscail barra an bhreithiúnais",
  "board.startAgentRun": "Tosaigh rith gníomhaire",
  "board.startArenaRun": "Tosaigh rith Arena",
  "board.moveToInProgress": "Bog go In progress",
  "board.runChecks": "Rith seiceálacha",
  "board.duplicate": "Déan cóip",
  "board.archive": "Cartlannaigh",
  "board.isArchivedEverythingItRecorded": "Tá {key} curtha sa chartlann. Coinnítear gach rud a thaifead sé.",
  "board.delete2": "Scrios",
  "board.filedACopyOf": "Cuireadh {key} isteach, cóip de {key2}.",
  "board.filedACopyOfWith":
    "Cuireadh {key} isteach, cóip de {key2} lena {n} critéar glactha, gan aon cheann acu comhlíonta.",
  "board.hasMovedOnSinceIts": "Bhog {key} ar aghaidh ó stop a sheiceálacha. Níor seoladh rud ar bith.",
  "board.isSentBack": "Seoltar {key} ar ais.",
  "board.clarifying": "Á shoiléiriú",
  "board.ofCriteriaMet": "{met} as {n} critéar comhlíonta",
  "board.openQuestionsOn":
    "{n, plural, one {# cheist oscailte} two {# cheist oscailte} few {# cheist oscailte} many {# gceist oscailte} other {# ceist oscailte}} ar {spec}",
  "board.issueOpen": "#{number} oscailte ar GitHub",
  "board.issueClosed": "#{number} dúnta ar GitHub",
  "board.port": "Port {port}",
  "board.on": "ar {alias}",
  "board.noAgentIsOnThis": "Níl gníomhaire ar bith ar an Task seo anseo; roghnaíonn cliceáil é.",
  "board.clickToOpenItsThread": "Cliceáil chun a Thread a oscailt sa Teirminéal.",
  "board.aVerdictIsPendingAnswer2":
    "Tá breithiúnas ar feitheamh. Freagair é i mbarra breithiúnais Review sula gcuireann tú an Task seo sa chartlann.",
  "board.resolveOpenQuestionsInThis": "Réitigh ceisteanna oscailte sa spec seo ar dtús",
  "board.noReasonWasRecorded": "níor taifeadadh cúis",
  "board.noDestinationColumnIsAvailable": "Níl colún ceann scríbe ar fáil faoi láthair.",
  "board.youCanDropThisCard":
    "Is féidir leat an cárta seo a scaoileadh isteach i gceann díobh seo: {availableColumns}.",
  "board.cannotDropInto": "Ní féidir scaoileadh isteach i {column}: {reason}{punctuation}",
  "board.startedWithAProblem": "tosaithe, le fadhb",
  "board.didNotStart": "níor thosaigh",
  "board.lane": "Lána {lane} {what}: {said}",
  "board.arenaLaunchedLanesOn":
    "Lainseáladh Arena: {n, plural, one {# lána} two {# lána} few {# lána} many {# lána} other {# lána}} ar {title}",
  "board.agentLaunchedOn": "Lainseáladh gníomhaire: {agent} ar {title}",
  "board.agentLaunchedOn2": "Lainseáladh gníomhaire ar {title}",
  "board.andItsCriteriaAreGone": "Tá {key} agus a chritéir imithe. Níl a rónna Ledger.",
  "debug.opensInReview": "osclaíonn sé i Review",
  "debug.noRoute": "gan bhealach",
  "debug.noPathReported": "níor tuairiscíodh conair",
  "debug.numbers": "uimhreacha",
  "debug.noLogLinesYet": "Níl línte loga ar bith fós.",
  "debug.newThreadInTheCommand": "Thread nua i bpailéad na n-orduithe",
  "debug.startsAThreadWhoseEvents": "tosaíonn sé Thread a dtaifeadtar a imeachtaí anseo.",
  "debug.noLineMatchesThisFilter": "Ní mheaitseálann aon líne an scagaire seo.",
  "debug.severityAndSourceMatchExactly":
    "Meaitseálann déine agus foinse go beacht; meaitseálann an téacs in áit ar bith sa líne.",
  "debug.all": "Gach ceann",
  "debug.noCommandInThisList": "Níor thuairiscigh aon ordú sa liosta seo earráid ná rabhadh.",
  "debug.terminalInTheCommandPalette": "Teirminéal i bpailéad na n-orduithe",
  "debug.isWhereACommandRuns": "is é an áit a ritear ordú; feictear anseo a n-ainmníonn a aschur.",
  "debug.tervinCouldNotReadThe":
    "Níorbh fhéidir le Tervin na horduithe le déanaí a léamh, mar sin ní féidir leis a rá cad a thuairiscigh aon cheann acu.",
  "debug.terminal": "Teirminéal",
  "debug.commandsInThisListReported":
    "{n, plural, one {Thuairiscigh # ordú sa liosta seo earráid nó rabhadh agus níorbh fhéidir le Tervin} two {Thuairiscigh # ordú sa liosta seo earráid nó rabhadh agus níorbh fhéidir le Tervin} few {Thuairiscigh # ordú sa liosta seo earráid nó rabhadh agus níorbh fhéidir le Tervin} many {Thuairiscigh # n-ordú sa liosta seo earráid nó rabhadh agus níorbh fhéidir le Tervin} other {Thuairiscigh # ordú sa liosta seo earráid nó rabhadh agus níorbh fhéidir le Tervin}} {n, plural, one {é} two {iad} few {iad} many {iad} other {iad}} a léamh ar ais.",
  "debug.leavingThisSurfaceAndReturning":
    "Má fhágann tú an dromchla seo agus go bhfilleann tú, fiafraítear arís.",
  "debug.theLastLinesThisWindow":
    "Na {mAXLOGLINES} líne dheireanacha a chonaic an fhuinneog seo, coinnithe sa chuimhne; tá na himeachtaí ar an diosca.",
  "debug.rawKept": "bun-shonraí coinnithe",
  "debug.time": "Am",
  "debug.event": "Imeacht",
  "debug.severity": "Déine",
  "debug.message": "Teachtaireacht",
  "debug.payload": "Ualach",
  "debug.theProgramsOwnNumberTervin": "uimhir an chláir féin; ní tharraingíonn Tervin barra uaidh",
  "debug.diagnostics": "Diagnóisic",
  "debug.path": "Conair",
  "debug.source": "Foinse",
  "debug.route": "Bealach",
  "debug.readingCommands":
    "Ag léamh {n, plural, one {# ordú} two {# ordú} few {# ordú} many {# n-ordú} other {# ordú}}…",
  "agentGraph.live": "Beo",
  "graph.graph": "Graph",
  "codemap.codexReportsChangesNotReads": "Tuairiscíonn Codex athruithe, ní léamha",
  "codemap.thread": "Thread",
  "codemap.threads": "Thread",
  "fleet.started": "tosaithe",
  "fleet.stillOpen": "fós oscailte",
  "fleet.ran": "rite",
  "fleet.noVerdictYet": "gan bhreithiúnas fós",
  "fleet.deferred": "curtha siar",
  "fleet.handoff": "aistriú",
  "fleet.spec": "SPEC {specById}",
  "history.noBlocksMatchThisFilter": "Ní mheaitseálann aon Block an scagaire seo.",
  "history.clearFilters": "Glan na scagairí",
  "history.clearTheSearchBoxAbove":
    "Glan an bosca cuardaigh thuas, nó múch na sliseanna taobh leis; d'fhéadfadh ceann ar bith díobh a bheith ag coinneáil an liosta seo folamh.",
  "history.noBlocksYet": "Níl Block ar bith ann fós.",
  "history.newTabInTheCommand": "Cluaisín nua i bpailéad na n-orduithe",
  "history.opensAShellAndEach":
    "osclaíonn sé blaosc, agus is Block é gach ordú a ritheann tú inti. Teastaíonn comhtháthú blaoisce chuige sin: taispeánann Socruithe → Comhtháthú blaoisce an líne amháin a chuireann sé leis.",
  "history.nothingToSummariseYetOnce":
    "Níl rud ar bith le hachoimriú fós. A luaithe a bheidh orduithe rite, comhairtear iad, na cinn a theip ina measc, cé mhéad aschuir a coinníodh, agus na cúig cinn is moille. Feictear sa liosta taobh leis seo iad, a deir conas an chéad cheann a fháil.",
  "promptsAbout.aboutPromptHistory": "Maidir le stair na leideanna",
  "promptsAbout.aShellRecordsWhatYou":
    "Taifeadann blaosc a chlóscríobh tú. Ní thaifeadann gníomhaire ar bith",
  "promptsAbout.asked": "a d'fhiafraigh",
  "promptsAbout.inAFormYouCan": "tú i bhfoirm ar féidir leat cuardach a dhéanamh inti.",
  "promptsAbout.everyThreadsPromptsAndReplies":
    "Coinnítear anseo leideanna agus freagraí gach Thread, agus is féidir iad a chuardach de réir a dtéacs, pé gníomhaire a rinne iad. Fágtar sleachta réasúnaíochta ar lár: tá siad fada, ag brath ar an tsamhail, agus d'adhlacfaidís a scríobh tú faoi mhachnamh na samhla faoi.",
  "promptsAbout.retention": "Coinneáil",
  "promptsAbout.commands": "Orduithe",
  "promptsAbout.andTheOutputRecordedIn":
    ", agus an t-aschur atá taifeadta ina gcuid bloc, coinnítear iad. Tá siad beag agus fanann siad úsáideach ar feadh blianta.",
  "promptsAbout.prompts": "Leideanna",
  "promptsAbout.withTheRestOfThe":
    ", leis an gcuid eile de stair na ngníomhairí, aschur sábháilte na bpánaí agus an loga iniúchta, téann siad as feidhm tar éis fuinneoige, tríocha lá de réir réamhshocraithe, mar go bhfuil trascríbhinn mór agus go stopann sí de bheith úsáideach go tapa. Tá an rialú ag bun an liosta.",
  "ledger.noRowsInTheLedger": "Níl rónna sa ledger.",
  "ledger.you": "Tusa",
  "ledger.notKnown": "Ní fios",
  "ledger.exit": "scoir {exitCode}",
  "ledger.endedNoExitStatus": "críochnaithe, gan stádas scoir",
  "ledger.failedNoExitStatus": "theip, gan stádas scoir",
  "ledger.stoppedPartway": "stoptha leath bealaigh",
  "ledger.noResultReported": "níor tuairiscíodh toradh",
  "ledger.stoppedBeforeItRan": "stoptha sular rith sé",
  "ledger.anEndingThisBuildCannot": "deireadh nach féidir leis an tógáil seo a léamh",
  "ledger.tervin": "Tervin",
  "ledger.all": "Gach ceann",
  "ledger.agents": "Gníomhairí",
  "ledger.notYou": "Ní tusa",
  "ledger.couldntStop": "Níorbh fhéidir stopadh",
  "ledger.stopped": "Stoptha",
  "ledger.failed": "Theip",
  "ledger.newTabInTheCommand": "Cluaisín nua i bpailéad na n-orduithe",
  "ledger.opensAShellCommandsAnd":
    "osclaíonn sé blaosc; feictear orduithe agus diúltaithe anseo de réir mar a chríochnaíonn siad.",
  "ledger.oneCommandOrOneAgent": "Ordú amháin nó babhta gníomhaire amháin, gach ró ag séalú an chinn roimhe.",
  "ledger.tamperEvidentNotSignedAnything":
    "Feictear má bhaintear dó, ach níl sé sínithe. Is féidir le haon rud a scríobhann chuig an mbunachar sonraí seo gach ró ann a athshéalú freisin.",
  "ledger.who": "Cé",
  "ledger.whatTheyRan": "Cad a rith siad",
  "ledger.when": "Cathain",
  "ledger.duration": "Fad",
  "ledger.whatHappened": "Cad a tharla",
  "ledger.gate": "Geata",
  "ledger.ledgerRuns": "Ritheanna Ledger",
  "ledger.itsOwnCopyOfThe": ", a chóip féin den stór",
  "ledger.in": "{intent}\ni {cwd}{run}",
  "gitViews.backToChanges": "Ar ais chuig na hathruithe",
  "gitViews.pullRequest": "Pull request",
  "gitViews.refresh": "Athnuaigh",
  "gitViews.commitGraph": "Graf na dtiomantas",
  "gitViews.blame": "Blame",
  "gitViews.stashes": "Stashes",
  "gitViews.rebase": "Rebase",
  "gitViews.commitAndPush": "Tiomnaigh agus déan push",
  "gitViews.compare": "Cuir i gcomparáid",
  "gitViews.checkpoints": "Seicphointí",
  "review.review": "Review",
  "review.commitAndPush": "Tiomnaigh agus déan push",
  "review.compare": "Cuir i gcomparáid",
  "review.pullRequest": "Pull request",
  "verdictBar.pullRequest": "Pull request",
  "verdictBar.checks": "Seiceálacha",
  "verdictBar.reviewThreads": "Snáitheanna athbhreithnithe",
  "verdictBar.draftPullRequest": "Dréacht-pull request",
  "verdictBar.createPullRequest": "Cruthaigh pull request",
  "verdictBar.mergeRunsThisAndTervin": "Ritheann Cumaisc é seo, agus ní féidir le Tervin é a chealú:",
  "verdictBar.mergePullRequest": "Cumaisc an pull request",
  "verdictBar.reading": "Ag léamh",
  "verdictBar.hide": "Folaigh",
  "verdictBar.show": "Taispeáin",
  "verdictBar.whatCommitted": "{busy} an méid a thiomnaigh {title}",
  "verdictBar.nothingIsCommittedOnThis": "Níl rud ar bith tiomanta ar an lána seo.",
  "verdictBar.notText": "Ní téacs é.",
  "verdictBar.pick": "Roghnaigh {title}",
  "verdictBar.taskVerdict": "Breithiúnas Task",
  "verdictBar.recordingTheVerdict": "Ag taifeadadh an bhreithiúnais",
  "verdictBar.readingPendingVerdicts": "Ag léamh na mbreithiúnas ar feitheamh",
  "verdictBar.refreshVerdicts": "Athnuaigh na breithiúnais",
  "verdictBar.readingPendingVerdicts2": "Ag léamh na mbreithiúnas ar feitheamh.",
  "verdictBar.noTaskIsAwaitingA":
    "Níl Task ar bith ag feitheamh le breithiúnas. Bog cárta In progress go Athbhreithniú agus faomhadh ar an Board.",
  "verdictBar.verdictNote": "Nóta breithiúnais",
  "verdictBar.requiredForSendBackAnd":
    "Riachtanach le haghaidh Seol ar ais agus Diúltaigh. Seolann Seol ar ais an nóta seo, leis na tráchtanna ar a thacar athruithe, mar an chéad leid eile.",
  "lineedit.line": "Líne {first}",
  "lineedit.linesTo": "Línte {first} go {last}",
  "branchPull.readingThisBranchAndGithub": "Ag léamh an bhrainse seo, agus GitHub trí gh.",
  "branchPull.draft": ", dréacht",
  "branchPull.thisBranchHasAPull": "Tá pull request ag an mbrainse seo: {state}{existing}, isteach i {base}.",
  "branchPull.repository": "Stór",
  "branchPull.from": "Ó",
  "branchPull.atAsThisCloneLast":
    "{from} ag {head}, mar a chonaic an clón seo é an uair dheireanach ar origin",
  "branchPull.into": "Isteach i",
  "branchPull.holds": "Coinníonn",
  "branchPull.thisCloneHasNotSeen":
    "Ní fhaca an clón seo {into} ar origin, mar sin ní féidir leis a rá cé na tiomantais.",
  "branchPull.commitsMissingThere":
    "{n, plural, one {# tiomantas} two {# thiomantas} few {# thiomantas} many {# dtiomantas} other {# tiomantas}} nach bhfuil ag {into}",
  "branchPull.olderOnesToo": "{n} cinn níos sine freisin.",
  "branchPull.commitsNotOnOrigin":
    "Níl {n, plural, one {# tiomantas} two {# thiomantas} few {# thiomantas} many {# dtiomantas} other {# tiomantas}} ar {from} anseo ar origin, mar sin níl {n, plural, one {sé} two {siad} few {siad} many {siad} other {siad}} anseo.{push}",
  "branchPull.openingThePullRequest": "Ag oscailt an pull request",
  "branchPull.createPullRequest": "Cruthaigh pull request",
  "branchPull.ghDidNotSayWhich": "Ní dúirt gh cén pull request a d'oscail sé.",
  "branchPull.opened": "Osclaíodh {url}.{made}",
  "breaker.showTheSessionOf": "Taispeáin seisiún {title}",
  "breaker.theSessionInWhichHas":
    "An seisiún i {root}, nach bhfuil rud ar bith gan tiomnú ann le hathbhreithniú.",
  "breaker.backToTheCheckoutOn": "Ar ais chuig an checkout ar an scáileán",
  "breaker.circuitBreaker": "circuit-breaker, {state}: {words}.",
  "breaker.observedInBlock": "breathnaithe i Block {seen}",
  "breaker.recordedByCircuitBreakerAs": "taifeadta ag circuit-breaker mar rud duine",
  "breaker.reportedByTheAgent": "tuairiscithe ag an ngníomhaire",
  "breaker.circuitBreakersSessionCouldNot": "níorbh fhéidir seisiún circuit-breaker a léamh: {problem}",
  "breaker.aCircuitBreakerSessionIs":
    "Tá seisiún circuit-breaker oscailte anseo agus níorbh fhéidir é a léamh: {reason}",
  "breaker.noCircuitBreakerSessionIn": "Níl seisiún circuit-breaker sa worktree seo.",
  "breaker.aStateGitCouldNot": "staid nach bhféadfadh git a ainmniú",
  "breaker.verificationAtTreeAt": "Fíorú ag {measured}, crann ag {treeNow}.",
  "breaker.noVerificationIsRecorded": "Níor taifeadadh fíorú.",
  "breaker.readAt": "Léite ag {at}.",
  "breaker.staleVerificationAtTreeAt": "As dáta: fíorú ag {measured}, crann ag {treeNow}.",
  "breaker.cbCheckStop": "cb check-stop: {words}.",
  "breaker.nothingNamed": "níor ainmníodh rud ar bith",
  "breaker.blames": "cuireann sé an locht ar {blames}",
  "breaker.cites": "luann sé {cites}",
  "breaker.undocumented": "gan doiciméadú: {what}",
  "breaker.acknowledged": "admhaithe",
  "breaker.citesNothing": "ní luann sé rud ar bith",
  "breaker.verdict": "breithiúnas {verdict}",
  "breaker.claimReportedByTheAgent":
    "éileamh tuairiscithe ag an ngníomhaire; admháil taifeadta ag circuit-breaker",
  "breaker.acknowledge": "Admhaigh {id}",
  "breaker.for": "do {hypothesis}",
  "breaker.notClassified": "gan aicmiú",
  "breaker.exit": "{id}{hypothesis}: {command}; scoir {exit}; {classification}",
  "breaker.noEvidenceGiven": "níor tugadh fianaise",
  "breaker.notRecorded": "níor taifeadadh",
  "breaker.interrupt": "Idirbhris",
  "breaker.end": "Críochnaigh",
  "breaker.endClosesThisSessionAnd":
    "Dúnann Críochnaigh an seisiún seo, agus stopann circuit-breaker de ghníomhairí anseo a choinneáil le céim.",
  "changes.noAgentReportedChangingThis":
    "Níor thuairiscigh aon ghníomhaire gur athraigh sé an comhad seo. Ní fhágann eagarthóireachtaí i gcóip ghníomhaire féin den stór, ná ó ordú blaoisce, taifead anseo. Ní thugann Tervin buille faoi thuairim faoin údar.",
  "changes.authoredByInThread": "{uncommitted}. Scríofa ag {runtimeName} i Thread {threadId}.",
  "changes.alsoChangedByInThread": "Athraithe freisin ag {runtimeName} i Thread {threadId}.",
  "changes.thisIsYourProjectDirectory":
    "Is í seo comhadlann do thionscadail, ní cóip den stór a tugadh do ghníomhaire, mar sin níor scríobh aon Thread í le seoladh chuige.",
  "changes.noThreadIsRecordedFor":
    "Níl Thread taifeadta don tacar athruithe seo, mar sin níl áit ar bith le seoladh chuige.",
  "changes.theThreadThatWroteThis":
    "Níl an Thread a scríobh an tacar athruithe seo ag rith san fhuinneog seo.",
  "changes.tervinObservesThisThreadIn":
    "Breathnaíonn Tervin an Thread seo i bpána agus ní féidir leis seoladh chuige.",
  "changes.ofWereNotSaved":
    "{n, plural, one {Níor sábháladh} two {Níor sábháladh} few {Níor sábháladh} many {Níor sábháladh} other {Níor sábháladh}} {what} de {path}. {failed}",
  "changes.theDiffCouldNotBe": "Níorbh fhéidir an diff a léamh.",
  "changes.tryAgain": "Bain triail eile as",
  "changes.readingChanges": "Ag léamh na n-athruithe.",
  "changes.yourProjectDirectory": "Comhadlann do thionscadail",
  "changes.theDiffHasNotAnswered": "níor fhreagair an diff fós",
  "changes.noUncommittedChangesInYour": "Níl athruithe gan tiomnú i gcomhadlann do thionscadail.",
  "changes.editingFilesFillsThisList":
    "líonann eagarthóireacht comhad an liosta seo; ní thiomnaíonn Tervin riamh thar do cheann",
  "changes.sendBackCarriesCommentsFrom":
    "Iompraíonn Seol ar ais {n, plural, one {# trácht} two {# thrácht} few {# thrácht} many {# dtrácht} other {# trácht}} ón tráidire thíos leis an nóta, gach ceann lena hunk.",
  "changes.copiesOfTheRepoFrom":
    "{n, plural, one {Tá # chóip den stór ó sheisiún níos luaithe fós ar an diosca, agus ní léann Tervin anseo í.} two {Tá # chóip den stór ó sheisiún níos luaithe fós ar an diosca, agus ní léann Tervin anseo iad.} few {Tá # chóip den stór ó sheisiún níos luaithe fós ar an diosca, agus ní léann Tervin anseo iad.} many {Tá # gcóip den stór ó sheisiún níos luaithe fós ar an diosca, agus ní léann Tervin anseo iad.} other {Tá # cóip den stór ó sheisiún níos luaithe fós ar an diosca, agus ní léann Tervin anseo iad.}} Bain ceann le git worktree remove.",
  "changes.changed": "· {uncommitted} athraithe",
  "changes.moreGitWorktreeListPrints": "{n} eile; clóbhuaileann git worktree list iad ar fad.",
  "changes.showingTheOpenProjectThe":
    "Ag taispeáint {project}, an tionscadal oscailte. Tá an pána faoi fhócas ag {paneCwd}, lasmuigh de. Oscail é sin mar thionscadal chun é a athbhreithniú.",
  "changes.allInYourProjectDirectory":
    "Gach ceann i gcomhadlann do thionscadail, ní i gcóip den stór atá gníomhaire ag cur in eagar.",
  "changes.allInsideTheAgentsOwn": "Gach ceann laistigh de chóip an ghníomhaire féin den stór.",
  "changes.commitGraph": "Graf na dtiomantas",
  "changes.stashes": "Stashes",
  "changes.launchpad": "Launchpad",
  "changes.rebase": "Rebase",
  "changes.checkpoints": "Seicphointí",
  "comments.sentButCouldNotBe":
    "Seolta, ach níorbh fhéidir {what} a bhaint den Task agus liostófar arís iad: {list}",
  "comments.sentCommentsToAt":
    "Seoladh {n, plural, one {# trácht} two {# thrácht} few {# thrácht} many {# dtrácht} other {# trácht}} chuig {to} ag {at}.",
  "comments.theSendFailedTheComments": "Theip ar an seoladh: {reason} Coinnítear na tráchtanna anseo.",
  "comments.theCommentWasNotKept": "Níor coinníodh an trácht: {reason}",
  "comments.theCommentWasNotRemoved": "Níor baineadh an trácht: {reason}",
  "comments.sending": "Á sheoladh",
  "comments.everyCommentHereWasWritten":
    "Scríobhadh gach trácht anseo in aghaidh diff níos luaithe. Cuir ceann san áireamh chun é a sheoladh.",
  "comments.readingTheCommentsKeptOn": "Ag léamh na dtráchtanna atá coinnithe ar an Task seo.",
  "comments.sendBackCarriesThemWith": "Iompraíonn Seol ar ais iad lena nóta.",
  "comments.commentsAreKeptOnThe": "Coinnítear tráchtanna ar an Task go seoltar iad.{threadId}",
  "comments.theCommentsKeptOnThis":
    "Níorbh fhéidir na tráchtanna atá coinnithe ar an Task seo a léamh: {unread}",
  "comments.commentsAreHeldInThis":
    "{typeof}Coinnítear na tráchtanna san fhuinneog seo go bhfágann tú Review nó go n-athraíonn tú tionscadal. Ní shábháltar ar an Task iad.",
  "comments.commentOn": "Trácht ar {draft}",
  "comments.writtenAgainstAnEarlierDiff":
    "Scríofa in aghaidh diff níos luaithe: tá an hunk a raibh sé air athraithe nó imithe. Ní sheoltar é mura gcuirtear san áireamh é.",
  "comments.sendCommentsTo":
    "{n, plural, one {Seol # trácht} two {Seol # thrácht} few {Seol # thrácht} many {Seol # dtrácht} other {Seol # trácht}} chuig {to}",
  "comments.sendComments": "Seol na tráchtanna",
  "commit.readingWhatIsStaged": "Ag léamh a bhfuil ar an stáitse.",
  "commit.nothingIsStagedAcceptA":
    "Níl rud ar bith ar an stáitse. Glac le comhad nó hunk faoi Athruithe, nó úsáid git add i bpána: ní féidir comhad nach bhfuil git ag rianú fós a chur leis ach ansin.",
  "commit.on": ", ar {branch}",
  "commit.onNoBranch": ", gan bhrainse",
  "commit.as": ", mar {author}",
  "commit.thisIsWhatTheCommit":
    "Is é seo a thógann an tiomantas{branch}{author}. Fanann athruithe nach bhfuil ar an stáitse mar atá siad.",
  "commit.noBranch": "gan bhrainse",
  "commit.committing": "Á thiomnú",
  "commit.commit": "Tiomnaigh",
  "commit.gitIsRunningWithYour":
    "Tá git ag rith, le do chrúcaí agus do shíniú féin. Stopann Tervin é tar éis 10 nóiméad.",
  "commit.committedNothingWasPushed": "Tiomnaíodh {commit}. Ní dhearnadh push ar rud ar bith.{made}",
  "commit.readingWhereThisBranchGoes": "Ag léamh cá dtéann an brainse seo.",
  "commit.isFetchedFromAnotherAddress":
    "Faightear {remote} ó sheoladh eile seachas an ceann a dtéann sé seo chuige, mar sin ní féidir leis an gclón seo a rá cad atá ansin. {n, plural, one {Níl # tiomantas anseo ar an gceann a fhaigheann sé.} two {Níl # thiomantas anseo ar an gceann a fhaigheann sé.} few {Níl # thiomantas anseo ar an gceann a fhaigheann sé.} many {Níl # dtiomantas anseo ar an gceann a fhaigheann sé.} other {Níl # tiomantas anseo ar an gceann a fhaigheann sé.}}",
  "commit.thisCloneHasNotSeen":
    "Ní fhaca an clón seo {branch} ar {remote}, mar sin cruthaíonn an push é mura bhfuil sé ann faoin am seo. {count}",
  "commit.thisAddsToLastSeen":
    "Cuireann sé seo le {to}, a chonacthas an uair dheireanach ag {known}. {count}",
  "commit.remote": "Cianstór",
  "commit.branch": "Brainse",
  "commit.at": "{branch} ag {head}",
  "commit.upstream": "Upstream",
  "commit.noneYetThePushSets": "gan cheann ar bith fós; socraíonn an push é ar {to}",
  "commit.whichThisDoesNotPush": "{upstream}, nach ndéanann sé seo push chuige",
  "commit.olderOnesGoToo": "Téann {n} cinn níos sine freisin.",
  "commit.pushing": "Ag déanamh push",
  "commit.pushTo": "Push chuig {to}",
  "commit.gitIsRunningWithYour2": "Tá git ag rith, le do chrúcaí féin. Stopann Tervin é tar éis 10 nóiméad.",
  "commit.pushedAtTo": "Rinneadh push ar {branch} ag {head} chuig {to}.{pushed}",
  "commit.chooseABranchOrType": "Roghnaigh brainse, nó clóscríobh brainse, clib nó tiomantas.",
  "commit.readingWhatChangedSince": "Ag léamh a athraíodh ó {against}.",
  "commit.noFileCommittedHereDiffers":
    "Níl aon chomhad atá tiomanta anseo difriúil ón áit ar fhág sé {against}.",
  "commit.whatWasCommittedHereSince":
    "A tiomnaíodh anseo ó d'fhág sé {against}, ag {base}. Níl obair gan tiomnú ann.",
  "conflicts.andMore": "{list} agus {n} eile",
  "conflicts.isMarkedResolved": "Tá {path} marcáilte mar réitithe.",
  "conflicts.writtenStillHasSomethingTo": "Scríofa. Tá rud éigin fós le socrú ag {path}.",
  "conflicts.ours.takeAll": "Tóg gach cuid dár gceann",
  "conflicts.ours.deleteIt": "Scrios é, mar a rinne ár gceann",
  "conflicts.ours.takesAll":
    "Déanann sé seo: tógann sé {path} ar fad ó ár gceann. Cailltear athruithe an taoibh eile air, agus aon rud a réitíodh ann go dtí seo.",
  "conflicts.theirs.takeAll": "Tóg gach cuid dá gceann",
  "conflicts.theirs.deleteIt": "Scrios é, mar a rinne a gceann",
  "conflicts.theirs.takesAll":
    "Déanann sé seo: tógann sé {path} ar fad ó a gceann. Cailltear athruithe an taoibh eile air, agus aon rud a réitíodh ann go dtí seo.",
  "conflicts.deletesFile":
    "Déanann sé seo: scriosann sé {path}. Cailltear athruithe an taoibh eile air, agus aon rud a réitíodh ann go dtí seo.",
  "conflicts.markResolvedAsItIs": "Marcáil mar réitithe mar atá sé",
  "conflicts.thisTakesAsItIs": "Tógann sé seo {path} mar atá sé ar an diosca anois.",
  "conflicts.thisFileIsNotText": "Ní téacs é an comhad seo, mar sin socraítear ina iomláine é.",
  "conflicts.blockOf": "Bloc {block} as {n}",
  "conflicts.ours": "Ár gceann",
  "conflicts.bothStartedFrom": "Thosaigh an dá cheann ó",
  "conflicts.theirs": "A gceann",
  "conflicts.takeOurs": "Tóg ár gceann",
  "conflicts.takeTheirs": "Tóg a gceann",
  "conflicts.takeBoth": "Tóg an dá cheann",
  "conflicts.edit": "Eagar",
  "conflicts.whatHoldsInPlaceOf": "A bhfuil i {path} in ionad bhloc {block}",
  "conflicts.conflict": "Coinbhleacht",
  "conflicts.in": "{label} i {checkout}",
  "conflicts.noMergeOrRebaseIs":
    "Níl cumasc ná rebase ar siúl anseo, mar sin níl rud ar bith le leanúint: a luaithe a réitítear gach comhad, tiomnaigh mar is gnách.",
  "conflicts.tervinDoesNotFinishThis":
    "Ní chríochnaíonn Tervin an ceann seo: lean leis nó cealaigh é le git i bpána.",
  "conflicts.nothingIsLeftToResolve": "Níl rud ar bith fágtha le réiteach.",
  "conflicts.inARebaseOursIs":
    "In rebase, is é ár gceann an rud a n-athimrítear na tiomantais air agus is é a gceann an tiomantas atá á athimirt.",
  "conflicts.oursIsWhatWasHere": "Is é ár gceann a raibh anseo, agus is é a gceann a tháinig isteach.",
  "conflicts.itThenRuns": "Ansin ritheann sé: {runs}",
  "conflicts.andSoIsAnythingUncommitted": ", agus cailltear aon rud gan tiomnú i {lost} freisin.",
  "conflicts.rebase.continue": "Lean leis an rebase",
  "conflicts.rebase.goesOn":
    "Leanann Git leis an rebase agus tiomnaíonn sé a bhfuil réitithe anseo, leis an teachtaireacht a d'ullmhaigh sé.",
  "conflicts.rebase.wentOn": "Lean an rebase ar aghaidh.",
  "conflicts.rebase.abort": "Cealaigh an rebase",
  "conflicts.rebase.putsBack":
    "Cuireann sé seo {checkout} ar ais mar a bhí roimh an rebase. Cailltear gach réiteach",
  "conflicts.rebase.aborted": "Cealaíodh an rebase.",
  "conflicts.merge.continue": "Lean leis an gcumasc",
  "conflicts.merge.goesOn":
    "Leanann Git leis an gcumasc agus tiomnaíonn sé a bhfuil réitithe anseo, leis an teachtaireacht a d'ullmhaigh sé.",
  "conflicts.merge.wentOn": "Lean an cumasc ar aghaidh.",
  "conflicts.merge.abort": "Cealaigh an cumasc",
  "conflicts.merge.putsBack":
    "Cuireann sé seo {checkout} ar ais mar a bhí roimh an gcumasc. Cailltear gach réiteach",
  "conflicts.merge.aborted": "Cealaíodh an cumasc.",
  "conflicts.whatYouTypedForWhich":
    "A chlóscríobh tú do {path}, a athraíodh ó shin. Cóipeáil é chun é a úsáid.",
  "conflicts.conflictsCouldNotBeRead": "Níorbh fhéidir na coinbhleachtaí a léamh: {problem}",
  "conflicts.readingConflicts": "Ag léamh na gcoinbhleachtaí.",
  "conflicts.noConflictInAnyCheckout": "Níl coinbhleacht in aon checkout ar fhéad git a léamh.",
  "conflicts.noConflictInAnyCheckout2":
    "Níl coinbhleacht in aon checkout, agus níl cumasc ná rebase ar siúl.",
  "conflicts.notRead": "Gan léamh: {checkout}. {why}",
  "findings.theDiffHasChangedSince": "D'athraigh an diff ó rinneadh an t-athbhreithniú seo.",
  "findings.on": "{at} ar {date}",
  "findings.theReviewersCouldNotBe": "Níorbh fhéidir na léirmheastóirí a léamh: {reason}",
  "findings.theFindingsKeptOnThis":
    "Níorbh fhéidir na torthaí atá coinnithe ar an Task seo a léamh: {reason}",
  "findings.itDidNotRun": "Níor rith sé: {reason}",
  "findings.theProcessEndedOnSignal": "Chríochnaigh an próiseas ar chomhartha {signal}.",
  "findings.theProcessHadAlreadyExited":
    "Bhí an próiseas tar éis scor cheana le {code}; d'fhéadfadh rud a thosaigh sé a bheith fós ag rith.",
  "findings.theProcessWasNotSeen":
    "Ní fhacthas an próiseas ag críochnú; d'fhéadfadh sé a bheith fós ag rith.",
  "findings.stoppedNothingItPrintedWas": "Stoptha. Níor léadh rud ar bith a chlóbhuail sé. {a}",
  "findings.itsOutputPassed1Mib":
    "Chuaigh a aschur thar 1 MiB, mar sin stop Tervin é agus níor léigh sé rud ar bith. {a}",
  "findings.itsOutputCouldNotBe":
    "Níorbh fhéidir a aschur a léamh, mar sin stop Tervin é agus níor léigh sé rud ar bith. {a}",
  "findings.endedBySignalNoFinding":
    "Cuireadh deireadh leis le comhartha {signal}. Ní tharraingítear aon toradh uaidh.",
  "findings.exitNoFindingIsDrawn": "scoir {code}. Ní tharraingítear aon toradh ó aschur páirteach.",
  "findings.itClosedItsInputAfter":
    "Dhún sé a ionchur tar éis {bytes} as {textEncoder} beart a scríobh chuige, mar sin ní tharraingítear aon toradh uaidh.",
  "findings.itsLastErrorOutput": "A aschur earráide deireanach: {stderrTail}",
  "findings.itsFindingsAreKeptOn":
    "Coinnítear a chuid torthaí ar an Task a raibh an tacar athruithe seo aige nuair a rith sé, rud nach bhfuil aige a thuilleadh.",
  "findings.notTheFindingsShape": "Níl cruth na dtorthaí air: {reason}",
  "findings.thatWasNotRecorded": "Níor taifeadadh é sin: {reason}",
  "findings.shortenedByTervin": "Giorraithe ag Tervin: {cut}.",
  "findings.listedUnderItsFileTervin":
    "Liostaithe faoina chomhad: níorbh fhéidir le Tervin é a chur ar athruithe an Task seo nuair a d'ainmnigh an sidecar é.",
  "findings.readItsOwnDiffSo":
    "Léigh {reviewer} a diff féin, mar sin ní chuirtear é seo ar an gceann atá tarraingthe anseo.",
  "findings.orItsHunkIsOver": ", nó tá a hunk thar 64 KiB",
  "findings.listedUnderItsFileThat":
    "Liostaithe faoina chomhad: níl an líne sin sa diff a ndearna sé athbhreithniú air{held}.",
  "findings.theHunkItIsOn": "D'athraigh an hunk a bhfuil sé air ón athbhreithniú.",
  "findings.candidateTheReviewersClaimNot": "Iarrthóir: éileamh an léirmheastóra, gan fíorú",
  "findings.verifiedObservedInBlock": "Fíoraithe: breathnaithe i Block {judgedBy},",
  "findings.anUnrecordedTime": "am nár taifeadadh",
  "findings.at": "{judgedBy} ag {judgedAt}",
  "findings.perItRead": "De réir {reviewer}, léigh sé {head}.",
  "findings.moreFindingsWereNotDrawn": "Níor tarraingíodh {n} toradh eile.",
  "findings.reviewWith": "Athbhreithnigh le {name}",
  "findings.wasNotRead": "Níor léadh {file}: {problem}",
  "findings.sendsThisDiffFilesTo":
    "Seolann sé seo an diff seo ({n, plural, one {# chomhad} two {# chomhad} few {# chomhad} many {# gcomhad} other {# comhad}}) chuig {program}. D'fhéadfadh an clár sin é a sheoladh in áit eile.",
  "findings.theProjectDirectory": "comhadlann an tionscadail",
  "findings.theChangeAgainstHeadStaged":
    "An t-athrú in aghaidh HEAD, ar an stáitse agus gan a bheith, le chéile, go beacht mar a sheolfar é:",
  "findings.itIsHandedTheseArguments":
    "Tugtar na hargóintí seo dó, an diff seo ar a ionchur caighdeánach, an chomhadlann thuas, do HOME agus PATH=/usr/bin:/bin:/usr/sbin:/sbin. Ritheann sé mar thusa, is féidir leis do chomhaid a léamh agus an líonra a shroicheadh uaidh féin, agus níl teorainn ama air. Cuireann Stop deireadh leis an bpróiseas a thosaigh Tervin, ní le ceann a thosaíonn sé sa chúlra.",
  "findings.perRun": "de réir {name}, rith {id}",
  "findings.stopping": "Á stopadh",
  "findings.runningFor": "Ag rith le {elapsed}",
  "findings.perRun2": "de réir {reviewer}, rith {id}",
  "gitHistory.noTervinRecordForThis": "níl taifead Tervin don tiomantas seo",
  "gitHistory.whoseRoleIsNow": ", a bhfuil a Role anois {roleName}",
  "gitHistory.byPerTheCommitMessage":
    "{taskKey}{role}, ag {runtimeId}, de réir theachtaireacht an tiomantais",
  "gitHistory.latestRunOf": "An Run is déanaí de {taskKey}",
  "gitHistory.theHistoryCouldNotBe": "Níorbh fhéidir an stair a léamh: {problem}",
  "gitHistory.readingTheHistory": "Ag léamh na staire.",
  "gitHistory.thereIsNoCommitHere": "Níl tiomantas ar bith anseo fós.",
  "gitHistory.theNewestCommitsGitLog": "Na {n} tiomantas is nuaí. Tá an chuid eile ag git log.",
  "gitHistory.isAtOlderThanThese": "Tá {checkout} ag {sha}, níos sine ná iad seo.",
  "gitHistory.nameAFileByIts": "Ainmnigh comhad de réir a chonaire sa stór.",
  "gitHistory.reading": "Ag léamh {path}.",
  "gitHistory.isNotText": "Ní téacs é {path}.",
  "gitHistory.isEmpty": "Tá {path} folamh.",
  "gitHistory.onlyItsFirst5000": "Ní léitear ach a chéad 5,000 líne.",
  "gitHistory.asLastCommittedHereA":
    "{path} mar a tiomnaíodh anseo é an uair dheireanach; ní mharcáiltear líne a athraíodh ó shin.{found}",
  "overlap.whoseSessionCanContinue": "ar féidir lena sheisiún leanúint",
  "overlap.notObservedRunningInThis": "níor breathnaíodh ag rith san fhuinneog seo",
  "overlap.overlapCouldNotBeRead": "Níorbh fhéidir an forluí a léamh: {problem}",
  "overlap.readingWhichFilesChanged": "Ag léamh cé na comhaid a athraíodh.",
  "overlap.noFileIsChangedIn": "Níl aon chomhad athraithe i níos mó ná checkout beo amháin.",
  "overlap.noFileIsChangedIn2":
    "Níl aon chomhad athraithe i níos mó ná ceann amháin de na checkouts ar fhéad git a léamh ag {at}.",
  "overlap.changedInMoreThanOne":
    "Athraithe i níos mó ná checkout beo amháin, de réir git ag {at}. An ceann a chumasctar sa dara háit, caithfidh sé an chéad cheann a ghlacadh isteach.",
  "overlap.notRead": "Gan léamh: {checkout}. {why}",
  "overlap.andBy": "; agus ag",
  "overlap.changedBy": "Athraithe ag {changedIn}.",
  "overlap.open": "Oscail {taskKey}",
  "pullRequest.githubMergedPullRequestThe":
    "{key}: chumaisc GitHub pull request #{number}. Coinnítear an worktree agus an brainse.",
  "pullRequest.sendsToGithubCom": "Seolann sé chuig github.com {repo}.",
  "pullRequest.originIsAPathOn": "Is conair ar an meaisín seo é origin, {path}, ní óstach.",
  "pullRequest.originIsWhichIsNot": "Is é origin ná {url}, nach github.com é.",
  "pullRequest.thisRepositoryHasNoOrigin": "Níl cianstór origin ag an stór seo.",
  "pullRequest.took": ", thóg sé {ms}",
  "pullRequest.startedBeforeThisRead": ", tosaíodh {ms} roimh an léamh seo",
  "pullRequest.aDeletedAccount": "cuntas scriosta",
  "pullRequest.opened": "Osclaíodh {url}.",
  "pullRequest.githubTookTheMergeAnd":
    "Ghlac GitHub leis an gcumasc agus ní thuairiscíonn sé cumaiscthe fós é. Léann Athnuaigh arís é.",
  "pullRequest.noThreadIsRecordedFor":
    "Níl Thread taifeadta don Task seo, mar sin níl áit ar bith le seoladh chuige.",
  "pullRequest.thisTasksThreadIsNot": "Níl Thread an Task seo ag rith san fhuinneog seo.",
  "pullRequest.tervinObservesThisThreadIn":
    "Breathnaíonn Tervin an Thread seo i bpána agus ní féidir leis seoladh chuige.",
  "pullRequest.sending": "Á sheoladh",
  "pullRequest.anotherActionIsRunning": "Tá gníomh eile ag rith",
  "pullRequest.tickAFailedCheckOr":
    "Cuir tic le seiceáil ar theip uirthi nó snáithe athbhreithnithe chun é a sheoladh",
  "pullRequest.readingTheLog": "Ag léamh an loga",
  "pullRequest.sentItemsToTheAgent":
    "Seoladh {n, plural, one {# mhír} two {# mhír} few {# mhír} many {# mír} other {# mír}} chuig an ngníomhaire ag {at}.",
  "pullRequest.openingThePullRequest": "Ag oscailt an pull request",
  "pullRequest.merging": "Á chumasc",
  "pullRequest.recordingTheVerdict": "Ag taifeadadh an bhreithiúnais",
  "pullRequest.readingThePullRequest": "Ag léamh an pull request",
  "pullRequest.originWasAtWhenThis":
    "Bhí origin/{branch} ag {pushedHead} nuair a chonaic an clón seo é an uair dheireanach, agus tá an brainse anseo ag {localHead}.",
  "pullRequest.thisCloneHasNotSeen": "Ní fhaca an clón seo {branch} ar origin.",
  "pullRequest.pushItUnderCommitAnd":
    "{view} Déan push air faoi Tiomnaigh agus push, i gcóip an Task seo den stór, nó le git push -u origin {branch}.",
  "pullRequest.thePullRequestCouldNot": "Níorbh fhéidir an pull request a léamh",
  "pullRequest.theBranchIsOnOrigin":
    "Tá an brainse ar origin, agus níorbh fhéidir a léamh an bhfuil pull request oscailte aige",
  "pullRequest.theTasksBranchCouldNot": "Níorbh fhéidir brainse an Task a léamh",
  "pullRequest.theBranchThePullRequest":
    "Níorbh fhéidir an brainse a gcumascann an pull request isteach ann a léamh",
  "pullRequest.pullRequestIsOpenApprove":
    "Tá pull request #{number} oscailte. Taifeadann Faomh an breithiúnas ar thiomantas {short} agus ní bhaineann sé don bhrainse; tá Cumaisc thíos, a luaithe a fhaomhtar an tiomantas sin.",
  "pullRequest.uncommittedChangesInTheWorktree":
    "Níl athruithe gan tiomnú sa worktree mar chuid den tiomantas sin. Fágann Diúltaigh agus Seol ar ais an pull request oscailte ar GitHub.",
  "pullRequest.githubMergedPullRequestApprove":
    "Chumaisc GitHub pull request #{number}. Marcálann Faomh an Task mar Done agus ní chumascann sé rud ar bith anseo; coinnítear an worktree agus an brainse.",
  "pullRequest.theBranchHereIsAt":
    "Tá an brainse anseo ag {localHead}, nach é {head} é, an tiomantas a chumaisc GitHub.",
  "pullRequest.refreshPullRequest": "Athnuaigh an pull request",
  "pullRequest.readThroughGhAt": "Léite trí gh ag {at}.",
  "pullRequest.whenItLastAnsweredPull":
    "Nuair a d'fhreagair sé an uair dheireanach, bhí pull request #{number} {state}: {url}",
  "pullRequest.draft": ", dréacht",
  "pullRequest.intoAt": "{state}{draft}, isteach i {base}, ag {head}. {url}",
  "pullRequest.githubReportsNoChecks": "Ní thuairiscíonn GitHub aon seiceáil.",
  "pullRequest.send": "Seol {check}",
  "pullRequest.readingTheLog2": "Ag léamh an loga.",
  "pullRequest.itsNameAndLinkAre": "{missing} Seoltar a ainm agus a nasc.",
  "pullRequest.moreReviewThreadsWereNot": "Níor léadh {threadsUnread} snáithe athbhreithnithe eile.",
  "pullRequest.githubReportsNoReviewThreads": "Ní thuairiscíonn GitHub aon snáithe athbhreithnithe.",
  "pullRequest.noAuthor": "Gan údar",
  "pullRequest.on": "{said} ar {t}, {t2}",
  "pullRequest.thread.resolved": "réitithe",
  "pullRequest.thread.unresolved": "gan réiteach",
  "pullRequest.thread.outdated": "{state}, as dáta",
  "pullRequest.moreCommentsWereNotRead": "Níor léadh {commentsUnread} trácht eile.",
  "pullRequest.sendTheThreadOn": "Seol an snáithe ar {t}",
  "pullRequest.sendTickedToTheAgent": "Seol na cinn a bhfuil tic leo chuig an ngníomhaire",
  "pullRequest.composingTheDraft": "Ag cumadh an dréachta",
  "pullRequest.runsThisWithTheTitle": "Ritheann sé seo, leis an teideal agus an téacs thuas:",
  "pullRequest.draftThePullRequestTo": "Déan dréacht den pull request chun é a léamh sula gcruthaíonn tú é.",
  "pullRequest.mergeIsNotOffered": "Ní thairgtear cumasc. {reason}",
  "reach.anUnnamedCommit": "tiomantas gan ainm",
  "reach.dependentsAreNeitherChangedNor":
    "{n, plural, one {Níl # spleáchán athraithe ná tástáilte,} two {Níl # spleáchán athraithe ná tástáilte,} few {Níl # spleáchán athraithe ná tástáilte,} many {Níl # spleáchán athraithe ná tástáilte,} other {Níl # spleáchán athraithe ná tástáilte,}} as {total} atá ag {m, plural, one {an # siombail athraithe} two {an # shiombail athraithe} few {na # shiombail athraithe} many {na # siombail athraithe} other {na # siombail athraithe}}, de réir Proofmesh ag snapshot {snapshot} ({commit}).",
  "reach.unnamed": "gan ainm",
  "reach.askingProofmesh": "Ag fiafraí de Proofmesh…",
  "reach.checkWhatThisChangeReaches": "Seiceáil cad a shroicheann an t-athrú seo (Proofmesh)",
  "reach.proofmeshCouldNotAnswer": "Níorbh fhéidir le Proofmesh freagra a thabhairt: {problem}",
  "reach.commits": "Tiomantais {base}..{head}.",
  "reach.uncommittedWorkHereIsNot":
    "Níl obair gan tiomnú anseo clúdaithe: léann Proofmesh tiomantais, mar sin seiceáiltear í a luaithe a thiomnaíonn an gníomhaire.",
  "reach.whichChangedNeitherChangedNor":
    "{name} {relation} {onName} ({onPath}:{onLine}), a athraíodh; níor athraíodh agus níor tástáladh é. Bunús: {basis}.",
  "reach.moreNotListed": "{n} eile gan liostú.",
  "reach.proofmeshFoundNoTestThat": "Ní bhfuair Proofmesh tástáil ar bith a shroicheann an t-athrú seo.",
  "reach.testsThatReachThisChange": "Tástálacha a shroicheann an t-athrú seo, de réir Proofmesh: {tests}.",
  "reach.theListMayMissTests": "D'fhéadfadh tástálacha a bheith ar iarraidh ón liosta: {testsIncomplete}",
  "reviewVoice.noSheetAndNothingWas": "Níl bileog ann, agus níor seoladh rud ar bith: {reason}",
  "reviewVoice.itDidNotRun": "Níor rith sé: {reason}",
  "reviewVoice.tervinHasNoAnswerAbout":
    "Níl freagra ag Tervin faoin athbhreithniú seo, agus d'fhéadfadh gur rith sé: {reason}",
  "reviewVoice.stopDidNotReachThe": "Níor shroich Stop an t-athbhreithniú.",
  "reviewVoice.inReviewVoicesStore": "{stdout} I stór review-voice.",
  "reviewVoice.reviewVoiceGaveNoAccount": "Níor thug review-voice cuntas ar bith ar rith {runId}. {out}",
  "reviewVoice.readingTheCommits": "Ag léamh na dtiomantas…",
  "reviewVoice.reviewCommitsWithReviewVoice": "Athbhreithnigh tiomantais le Review Voice",
  "reviewVoice.reviewAgainstWithReviewVoice":
    "Athbhreithnigh {head} in aghaidh {base} le review-voice {version}",
  "reviewVoice.withTheConfigurationIn": "leis an gcumraíocht i {claudeConfigDir}",
  "reviewVoice.sendsTheDiffOfThe":
    "Seolann sé diff na dtiomantas ó {mergeBase} go {head} ({length}) chuig Claude, trí Claude Code ag {claude}{sheet}. Gearrtar é ar cibé cuntas atá an clár sin sínithe isteach ann, rud nár sheiceáil Tervin.",
  "reviewVoice.itsAgentsMayReadAny":
    "Is féidir lena ghníomhairí aon chomhad den tiomantas sin a léamh agus gach rud a chuireann review-voice i bhfillteán an athbhreithnithe: na comhaid athraithe mar a bhí siad roimhe, na deich dtiomantas dheireanacha ar gach ceann, cé a scríobh na tiomantais, a thuairiscí ar an athrú, agus a chumraíocht ag an mbun-tiomantas, ainmneacha agus orduithe na léirmheastóirí san áireamh. Téann a léann siad chuig Claude freisin.",
  "reviewVoice.excerptsOfPastReviewsFrom":
    "D'fhéadfadh sleachta ó athbhreithnithe roimhe seo ó {store} dul leis: do chuidse, agus aon chinn de chuid daoine eile nó i stórtha eile a shioncronaigh review-voice ann. Taifeadtar an t-athbhreithniú ansin, faoi {repository}.",
  "reviewVoice.uncommittedChangesAreNotReviewed":
    "Ní dhéantar athbhreithniú ar athruithe gan tiomnú. Ní phostáiltear rud ar bith chuig GitHub, agus ní ritear orduithe an stóir féin. Ritheann a ghníomhairí faoi theorainneacha review-voice, ní faoi Tervin Rules.",
  "reviewVoice.reviewVoiceLeftOutA": "D'fhág review-voice doiciméad gnáis amach: {line}",
  "reviewVoice.reviewingAgainst": "Ag athbhreithniú {head} in aghaidh {base}, {floor}:{seconds}",
  "reviewVoice.reviewVoiceOnAgainst": "review-voice {version} ar {short} in aghaidh {base}",
  "reviewVoice.reviewVoiceLeftNoDiff":
    "Níor fhág review-voice diff ar bith le cur i gcomparáid le diff na bileoige.",
  "reviewVoice.theDiffReviewVoiceTook":
    "Ní hé an diff a ghlac review-voice an ceann a thaispeáin an bhileog.",
  "reviewVoice.heldBack": "Coinnithe siar, {verdict}: {reason}",
  "reviewVoice.runInReviewVoicesStore": "Rith {runId} i stór review-voice.",
  "reviewVoice.thereIsNoReportTo": "Níl tuarascáil ar bith le tarraingt. {out}",
  "reviewVoice.stoppedAfterSSoThese":
    "Stopadh é tar éis {stoppedAfterSecs} s, mar sin ní athbhreithniú iomlán iad seo.",
  "reviewVoice.onASignal": "ar chomhartha",
  "reviewVoice.reviewVoiceExitedSoThis":
    "Scoir review-voice {exit}, mar sin ní athbhreithniú críochnaithe é seo. {stderr}",
  "reviewVoice.reviewVoiceRaisedNoFinding": "Níor ardaigh review-voice toradh ar bith",
  "reviewVoice.raised": "{n} ardaithe",
  "reviewVoice.heldBack2": ", {n} coinnithe siar",
  "rewrite.yourProjectDirectory": "Comhadlann do thionscadail",
  "rewrite.readingTheStashes": "Ag léamh na stashes.",
  "rewrite.thereIsNoStashIn": "Níl stash ar bith sa stór seo.",
  "rewrite.stashesBelongToTheWhole":
    "Is leis an stór ar fad na stashes, is cuma cén checkout ina ndearnadh iad.",
  "rewrite.apply": "Cuir i bhfeidhm",
  "rewrite.appliedToAndKept": "Cuireadh i bhfeidhm ar {where}, agus coinníodh é.",
  "rewrite.pop": "Pop",
  "rewrite.appliedToAndTakenOff":
    "Cuireadh i bhfeidhm ar {where}, agus baineadh den liosta é. Cuireann git stash store {sha} ar ais é.",
  "rewrite.drop": "Caith amach",
  "rewrite.thisTakesOffTheList": "Baineann sé seo “{subject}” den liosta gan é a chur i bhfeidhm.",
  "rewrite.droppedUntilGitCleansUp":
    "Caite amach. Go nglanann git suas, cuireann git stash store {sha} ar ais é.",
  "rewrite.pick": "Roghnaigh",
  "rewrite.squash": "Brúigh le chéile (squash)",
  "rewrite.reword": "Athraigh an teachtaireacht",
  "rewrite.drop2": "Caith amach",
  "rewrite.chooseWhoseCopyOfThe":
    "Roghnaigh cé leis an chóip den stór ar a ndéanfar rebase ar chomhadlann do thionscadail.",
  "rewrite.readingTheCommits": "Ag léamh na dtiomantas.",
  "rewrite.commitsOfOldestFirstOnto":
    "{n, plural, one {# tiomantas} two {# thiomantas} few {# thiomantas} many {# dtiomantas} other {# tiomantas}} de {branch}, an ceann is sine ar dtús, ar {target}, áit a bhfuil comhadlann do thionscadail.",
  "rewrite.thisCopyOfTheRepo":
    "Bhog an chóip seo den stór, nó comhadlann do thionscadail, ó léadh na tiomantais seo. Athnuaigh chun iad a léamh arís.",
  "rewrite.runTheRebase": "Rith an rebase",
  "rewrite.andLeavesOut": "agus fágann sé {dropped} amach",
  "rewrite.tervinStoresEachNewMessage":
    "Stórálann Tervin gach teachtaireacht nua i git ar dtús; ainmníonn an t-ordú í de réir a id.",
  "rewrite.thisRewritesRunItWhen":
    "Athscríobhann sé seo {branch}{dropped}. Rith é nuair nach bhfuil aon ghníomhaire ag obair sa chóip seo den stór. Tugann git branch <name> {headSha} ar ais an rud a chuir sé ina áit.{steps}",
  "rewrite.theRebaseStoppedPartwaySettle":
    "Stop an rebase leath bealaigh. Socraigh é faoi Choinbhleachtaí. {stopped}",
  "rewrite.theRebaseStoppedPartway": "Stop an rebase leath bealaigh.",
  "rewrite.rebasedGitBranchNameBrings":
    "Rinneadh rebase. Tugann git branch <name> {before} ar ais an rud a chuir sé ina áit.",
  "rewrite.chooseWhoseCopyOfThe2": "Roghnaigh cé leis an chóip den stór a bhfeicfidh tú a seicphointí.",
  "rewrite.readingTheCheckpoints": "Ag léamh na seicphointí.",
  "rewrite.noCheckpointYetOneIs":
    "Níl seicphointe ar bith fós. Tógtar ceann sula dtéann gach leid chuig an ngníomhaire, agus tar éis gach ordú a chríochnaíonn anseo.",
  "rewrite.takenBeforeEachPromptWent":
    "Tógtha sula ndeachaigh gach leid chuig an ngníomhaire agus tar éis gach ordú a chríochnaigh anseo, na cinn is nuaí ar dtús. Níl comhaid a ndéanann git neamhaird díobh, ná stórtha atá clónáilte laistigh den cheann seo, iontu, agus ní bhaineann aischur leo. Stop an gníomhaire sula ndéanann tú aischur.",
  "rewrite.restore": "Aischuir",
  "rewrite.thisPutsTheFilesIn":
    "Cuireann sé seo na comhaid sa chóip seo den stór ar ais mar a bhí siad anseo. Fanann na tiomantais mar atá. Tógann Tervin seicphointe de na comhaid mar atá siad anois ar dtús, mar sin ní chailltear rud ar bith.",
  "rewrite.restoredCheckpointHoldsTheFiles":
    "Aischurtha. Coinníonn seicphointe {before} na comhaid mar a bhí siad, agus cuireann a aischur ar ais iad.",
  "verdict.currentRole": "{roleName} (Role reatha)",
  "verdict.noRole": "Gan Role",
  "verdict.runtimeNotRecorded": "níor taifeadadh runtime",
  "verdict.runtimeLastRecorded": "{runtimeName} (an runtime a taifeadadh an uair dheireanach)",
  "verdict.testsReportedInTheOutput":
    ", tástálacha a tuairiscíodh in aschur {testsCommand}: d'éirigh le {passed}, theip ar {failed}",
  "verdict.noTestRunObserved": ", níor breathnaíodh rith tástála",
  "verdict.on": "{role} ar {runtime}{tests}",
  "verdict.itsChangeCouldNotBe": "Níorbh fhéidir a athrú a léamh",
  "verdict.filesChanged":
    "{n, plural, one {# chomhad} two {# chomhad} few {# chomhad} many {# gcomhad} other {# comhad}} athraithe ón mbun",
  "verdict.filesOutside":
    "{n, plural, one {# chomhad} two {# chomhad} few {# chomhad} many {# gcomhad} other {# comhad}} lasmuigh de chomhadlann an tionscadail seo, a chumascann faomhadh freisin",
  "verdict.filesNotCommitted":
    "{n, plural, one {# chomhad} two {# chomhad} few {# chomhad} many {# gcomhad} other {# comhad}} gan tiomnú, nach gcumascann faomhadh",
  "verdict.testsReportedInTheOutput2":
    "Tástálacha a tuairiscíodh in aschur {testsCommand}: d'éirigh le {passed}, theip ar {failed}",
  "verdict.noTestRunObserved2": "Níor breathnaíodh rith tástála",
  "verdict.pendingVerdictsCouldNotBe":
    "{failure} Níorbh fhéidir na breithiúnais ar feitheamh a athnuachan: {reason}",
  "verdict.approve": "Faomh",
  "verdict.approveAndMerge": "Faomh agus cumaisc",
  "verdict.pickedOnTheVerdictIs": "{title} roghnaithe ar {key}. Baineann an breithiúnas lena obair.",
  "verdict.recordingTheVerdict": "Ag taifeadadh an bhreithiúnais",
  "verdict.waitingForGithub": "Ag feitheamh le GitHub",
  "verdict.readingPendingVerdicts": "Ag léamh na mbreithiúnas ar feitheamh",
  "verdict.chooseTheTaskThisVerdict": "Roghnaigh an Task a mbaineann an breithiúnas seo leis",
  "verdict.pickALaneFirst": "Roghnaigh lána ar dtús",
  "verdict.thePickedLanesBranchCould": "Níorbh fhéidir brainse an lána roghnaithe a léamh",
  "verdict.reconcileTheIncompleteLaunchBefore": "Réitigh an lainseáil neamhiomlán roimh Faomh agus cumaisc",
  "verdict.writeANoteBeforeSend": "Scríobh nóta roimh Seol ar ais nó Diúltaigh",
  "verdict.writeTheReasonForApproving": "Scríobh an chúis le faomhadh in ainneoin Unknot sa nóta",
  "verdict.approvedAtNothingIsMerged": "{key}: Faofa ag {head}. Ní chumasctar rud ar bith.",
  "verdict.approvedGithubHadAlreadyMerged":
    "Faofa. Bhí sé cumaiscthe ag GitHub cheana; coinnítear an worktree agus an brainse.",
  "verdict.approvedAndSquashMergedThe":
    "Faofa agus cumaiscthe le squash; scriosadh an worktree agus an brainse.",
  "verdict.approvedNoWorktreeToDelete": "Faofa. Níl worktree le scriosadh agus ní dhearnadh cumasc.",
  "verdict.rejectedAndCancelledAnyWorktree":
    "Diúltaithe agus curtha ar ceal; coinnítear aon worktree go gcartlannaítear é.",
  "verdict.sentBackToInProgress": "Seolta ar ais go In progress leis an nóta mar an chéad leid eile.",
  "verdict.sentBackToReadyFor":
    "Seolta ar ais go Ready for agent agus an nóta ceangailte leis. Níl Thread le leid a thabhairt dó san fhuinneog seo.",
  "verdict.itsCardSaysWhatBecame": "Deir a chárta cad a tharla do na lánaí eile.",
  "verdict.pickTheLaneThisVerdict":
    "Roghnaigh an lána a mbaineann an breithiúnas seo leis. Is obair an Task a chuid oibre agus ní dhéantar an rogha ach uair amháin.",
  "verdict.rejectNeedsNoPickIt":
    "Ní theastaíonn rogha ó Diúltaigh: stopann sé gach lána agus coinníonn sé a worktrees go gcartlannaítear an Task.",
  "verdict.anyVerdictStopsTheOther":
    "Stopann aon bhreithiúnas na lánaí eile. Baineann Faomh a worktrees ansin san áit nach bhfuil rud ar bith gan tiomnú, agus coinníonn sé a mbrainsí. Imíonn comhaid a ndéanann git neamhaird díobh le worktree.",
  "verdict.reconcileTheIncompleteLaunchBefore2":
    "Réitigh an lainseáil neamhiomlán roimh Faomh agus cumaisc; tá a taifead brainse nó worktree ar iarraidh.",
  "verdict.worktreeRejectKeepsItUntil":
    "Worktree: {worktree}. Coinníonn Diúltaigh é go gcartlannaítear é; scriosann Faomh agus cumaisc é féin agus a bhrainse tar éis don chumasc tuirlingt.",
  "verdict.worktreeAt": "Worktree: {worktree}.",
  "verdict.worktreeNone": "Worktree: gan aon cheann.",
  "verdict.noWorktreeToDeleteApprove":
    "Níl worktree le scriosadh. Taifeadann Faomh an breithiúnas gan cumasc a dhéanamh.",
  "verdict.or": "{approveLabel} nó",
  "verdict.aRunningThreadWasObserved":
    "Breathnaíodh Thread ag rith san fhuinneog seo ag an athnuachan dheireanach. Seiceálann Seol ar ais arís sula seolann sé an nóta seo; {github}Iarrann Diúltaigh air stopadh.",
  "verdict.noThreadToPromptWas":
    "Níor breathnaíodh Thread le leid a thabhairt dó san fhuinneog seo ag an athnuachan dheireanach. Seiceálann Seol ar ais arís agus ceanglaíonn sé an nóta le Ready for agent mura bhfuil ceann ar bith ag rith.",
  "verdict.threadLivenessCoversThisWindow":
    "Ní chlúdaíonn beocht na Thread ach an fhuinneog seo; ní bhreathnaítear anseo Thread faoi dheamhan nár thosaigh an fhuinneog seo riamh.",
  "verdict.squashIntoAsReviewLast": "Squash isteach i {landsOn}, mar a léigh Review é an uair dheireanach",
  "verdict.squashIntoTheProjectsBranch":
    "Squash isteach i mbrainse an tionscadail, a ainmnítear anseo a luaithe a léitear athrú an Task",
  "verdict.perProjectSquashMergeOr":
    "{landsOn}. Níl socruithe squash, cumaisc nó rebase in aghaidh an tionscadail tógtha fós.",
  "verdict.theCommitMessageUsesThe":
    "Úsáideann an teachtaireacht thiomantais eochair an Task, an teideal agus an sannadh atá ar fáil; níl eagarthóireacht air anseo tógtha fós.",
  "verdict.theLanesConvergedEveryOne":
    "Tháinig na lánaí le chéile: thiomnaigh gach ceann a rith an t-ábhar céanna",
  "verdict.taskAwaitingVerdict": "Task ag feitheamh le breithiúnas",
  "verdict.chooseATask": "Roghnaigh Task",
  "verdict.tasksInReview": "Tasks i Review",
  "verdict.noGateWasRecordedFor": "Níor taifeadadh geata don Task seo",
  "verdict.sendBack": "Seol ar ais",
  "verdict.reject": "Diúltaigh",
  "runs.theRunsCouldNotBe": "Níorbh fhéidir na ritheanna a léamh",
  "runs.readRunsAgain": "Léigh na ritheanna arís",
  "runs.noRunsMatchThisPage": "Ní mheaitseálann aon rith an leathanach seo",
  "runs.showNewestRuns": "Taispeáin na ritheanna is nuaí",
  "runs.newTabInTheCommand": "Cluaisín nua i bpailéad na n-orduithe",
  "runs.opensAShellItsFinished": "osclaíonn sé blaosc; feictear a horduithe críochnaithe anseo.",
  "runs.theTraceCouldNotBe": "Níorbh fhéidir an rian a léamh",
  "runs.readTraceAgain": "Léigh an rian arís",
  "runCheckpoints.passed": "d'éirigh le {passed}",
  "runCheckpoints.failed": "theip ar {failed}",
  "runCheckpoints.theSameFilesAsThe": "Na comhaid chéanna leis an tiomantas atá seiceáilte amach",
  "runCheckpoints.unchangedSinceTheCheckpointBefore": "Gan athrú ón seicphointe roimhe",
  "runCheckpoints.sinceTheCheckpointBefore": "{changed} ón seicphointe roimhe",
  "runCheckpoints.checkpointsOnRun": "Seicphointí ar run_{thread}",
  "runCheckpoints.readingTheCheckpoints": "Ag léamh na seicphointí.",
  "runCheckpoints.noCheckpointsYetOneIs":
    "Níl seicphointí ar bith fós. Tógtar ceann tar éis gach ordú a chríochnaíonn i gcóip an Thread seo den stór.",
  "runCheckpoints.tervinHoldsNoCheckpointOf":
    "Níl aon seicphointe d'orduithe an Thread seo ag Tervin. Ní thógtar iad ach do ghníomhaire a bhfuil cóip dá chuid féin den stór aige, agus imíonn siad nuair a bhaintear an chóip sin.",
  "runs.you": "Tusa",
  "runs.sidecarTervinStarted": "{name} (sidecar a thosaigh Tervin)",
  "runs.extensionsProgram": "{id} (clár an bhreiseáin)",
  "runs.notKnown": "ní fios",
  "runs.anActorThisBuildCannot": "aisteoir nach féidir leis an tógáil seo a léamh",
  "runs.notObserved": "níor breathnaíodh",
  "runs.rowsCheckedEverySealAgreed": "Seiceáladh {checked} ró; d'aontaigh gach séala.",
  "runs.firstBrokenSealRowRun":
    "An chéad séala briste: ró {atSeq}, Run {runId}; seiceáladh {checked} ró. {detail}",
  "runs.cannotReadRowRunRows": "Ní féidir ró {atSeq}, Run {runId} a léamh; seiceáladh {checked} ró. {detail}",
  "runs.theEndDoesNotMatch": "Níl an deireadh ag teacht leis: {detail}; seiceáladh {checked} ró.",
  "runs.sealCannotDecideAtRow":
    "Ní féidir leis an séala cinneadh a dhéanamh ag ró {atSeq}, Run {runId}; seiceáladh {checked} ró. {detail}",
  "runs.theTraceCouldNotBe2": "Níorbh fhéidir an rian a chóipeáil: {reason}",
  "runs.theChainCouldNotBe": "Níorbh fhéidir an slabhra a sheiceáil: {reason}",
  "runs.runsRecordWhatHappenedThread":
    "Taifeadann Runs cad a tharla; taispeánann imeachtaí Thread cad a breathnaíodh.",
  "runs.thisPageReachedItsLimit":
    "; shroich an leathanach seo a theorainn, mar sin d'fhéadfadh tuilleadh a bheith fágtha",
  "runs.rowsReadNewestFirst": "Léadh {n} ró, na cinn is nuaí ar dtús{runs}.",
  "runs.traceCopiedAsMarkdown": "Cóipeáladh an rian mar Markdown.",
  "runs.theClipboardRefusedTheTrace": "Dhiúltaigh an ghearrthaisce don rian.",
  "runs.copiedAsAnUnsignedIn":
    "Cóipeáladh é mar ráiteas in-toto gan síniú. Ní síniú é seo: is féidir le haon duine ar féidir leis an comhad ar fad a athscríobh an slabhra a athscríobh leis.",
  "runs.theClipboardRefusedTheStatement": "Dhiúltaigh an ghearrthaisce don ráiteas.",
  "settings.typeACommandLineTo": "Clóscríobh líne ordaithe le triail a bhaint aisti ar dtús.",
  "about.theAgentNativeTerminalWorkspace": "An spás oibre teirminéil atá dírithe ar ghníomhairí.",
  "about.version": "Leagan {version}",
  "about.workspaceDatabaseBlocksEventsAnd":
    "Stóráiltear bunachar sonraí an spáis oibre, na Blocks, na himeachtaí agus an loga iniúchta go háitiúil.",
  "about.noTelemetryNoCloudSync": "Gan teiliméadracht. Gan sioncronú néil. Gan chuntas.",
  "about.tervinItselfReachesTheNetwork":
    "Ní shroicheann Tervin féin an líonra ach sna háiteanna a liostaíonn SECURITY.md, gach ceann lena n-iompraíonn sé. Is clár ar leith é gníomhaire a ritheann tú agus ceanglaíonn sé lena sholáthraí féin. I gcás gach freastalaí HTTP MCP a chumasaíonn tú, tugann Tervin an URL agus na ceanntásca do ghníomhaire ACP comhoiriúnach, aon chomhartha iompróra san áireamh. Ceanglaíonn an gníomhaire leis an bhfreastalaí.",
  "agents.tervinDidNotFindThe": "Ní bhfuair Tervin {displayName}. Deir an nóta thíos conas é a shuiteáil.",
  "agents.tervinFoundReadyToStart":
    "Fuair Tervin {displayName} réidh le tosú. Ní ritheann an fionnachtain aon bhabhta, mar sin ní cruthúnas é sin go n-oibríonn sé.",
  "agents.tervinFoundAndItIs": "Fuair Tervin {displayName}, agus níl sé réidh. Deir an nóta thíos cén fáth.",
  "agents.duplicateId": "id dúblach: {shadowedProfileNote}",
  "agents.sharedAccount": "cuntas comhroinnte",
  "agents.aVariableShownAs": "Athróg a thaispeántar mar",
  "agents.isReadFromTheEnvironment":
    "léitear í ón timpeallacht inar lainseáladh Tervin; ní stórálann Tervin a luach. Mura bhfuil sí socraithe ansin, ní thosaíonn an Thread agus deir sé cé acu atá ar iarraidh.",
  "agents.profilesLiveIn": "Tá próifílí i",
  "agents.theTervinConfigDirectory": "gcomhadlann chumraíochta Tervin",
  "agents.andAnEditThatDoes":
    ", agus tuairiscítear eagarthóireacht nach bparsálann, agus na próifílí luchtaithe fágtha in úsáid.",
  "agents.mcpServersForAcpAgents": "Tá freastalaithe MCP do ghníomhairí ACP i",
  "agents.readByEachSessionAs": ", a léann gach seisiún nuair a thosaíonn sé.",
  "agents.addProfile": "Cuir próifíl leis",
  "agents.lookingForInstalledAgents": "Ag lorg gníomhairí suiteáilte…",
  "agents.tervinGates": "Tervin ag cur geata",
  "agents.observed2": "Breathnaithe",
  "agents.theListsBelowAreThings":
    "Is rudaí a tharla iad na liostaí thíos, agus runtime nach bhfuil ceachtar acu aige, níl sé ann seachas a bheith á thaispeáint mar náid.",
  "agents.supportedWhereARuntimeSupports":
    "Tacaítear leis san áit a dtacaíonn runtime leis, agus ní theastaíonn sé áit ar bith: ní thaistealaíonn geata cead, imeachtaí plean agus uirlisí Tervin féin thar MCP.",
  "agents.channelRelay": "Athsheachadadh cainéil {level}: {channelRelay}",
  "agents.n1ToolInTheSession": "1 uirlis sa seisiún",
  "agents.toolsInTheSession": "{tools} uirlis sa seisiún",
  "agents.mcpServersForAcpAgents2": "Cumraítear freastalaithe MCP do ghníomhairí ACP i",
  "agents.whichEachSessionReadsAs":
    ", a léann gach seisiún agus é ag tosú; feictear freastalaí thuas a luaithe a thuairiscíonn seisiún é.",
  "agents.notSupported": "gan tacaíocht",
  "agents.askingTheHostWhetherThe": "Ag fiafraí den óstach an bhfuil an freastalaí MCP ar siúl…",
  "agents.add": "Cuir leis",
  "agents.asAnMcpServerIn":
    "mar fhreastalaí MCP i gcumraíocht do ghníomhaire. Ní éisteann rud ar bith go dtosaíonn gníomhaire é: gan soicéad agus gan phort, ach stdin agus stdout an phróisis sin.",
  "agents.askingTheHostWhetherProject": "Ag fiafraí den óstach an bhfreastalaítear ar nótaí tionscadail…",
  "agents.askingTheHostWhetherPassages":
    "Ag fiafraí den óstach an bhfreastalaítear ar shleachta de chomhaid tionscadail…",
  "agents.askingTheHostWhetherExternal": "Ag fiafraí den óstach an bhfuil rialú seachtrach ar siúl…",
  "agents.noSocketIsBoundSo":
    "Níl soicéad ceangailte, mar sin níl rud ar bith ag tervin ctl le ceangal leis. Freagraíonn an dá bhriathar AppleScript fós na cláir a ligeann an rogha thíos isteach. Múch é seo chun iad a dhúnadh, nó múch agus cuir ar siúl arís chun an soicéad a thriail arís.",
  "agents.mostRecent": "An ceann is déanaí, {row}",
  "agents.hideMessage": "Folaigh an teachtaireacht",
  "agents.showMessage": "Taispeáin an teachtaireacht",
  "agents.noMessageBodyWasKept": "Níor coinníodh corp teachtaireachta ar bith",
  "agents.partsOfThisMessageWere":
    "Baineadh codanna den teachtaireacht seo sular stóráladh í. Ní hé a leanann an rud a sheol an runtime, ina iomláine.",
  "agents.reading": "Ag léamh…",
  "agents.nothingIsStoredUnderThis":
    "Níl rud ar bith stóráilte faoi phointeoir an imeachta seo. Níor choinnigh an oiriúnaitheoir corp leis, nó tá sé bainte cheana ag an gcoinneáil.",
  "agents.checking": "Ag seiceáil…",
  "agents.add2": "Cuir leis",
  "agents.theEndpointIsBeingChecked": "Tá an críochphointe á sheiceáil.",
  "agents.aNameAndAnAddress": "Teastaíonn ainm agus seoladh.",
  "agents.theNameAndAddressAre": "Scríobhtar an t-ainm agus an seoladh chuig agents.toml, agus",
  "agents.addedIfYouLeaveIt":
    "curtha leis má fhágann tú amach é, mar sin maireann an críochphointe thar atosú. Is é an tríú réimse ainm athróige timpeallachta, ní eochair: léitear a luach ón timpeallacht inar lainseáladh Tervin agus ní scríobhtar chuig diosca riamh é. Mura bhfuil sí socraithe, deir an ró Áitiúil faoi Soláthraithe samhlacha amhlaidh agus ainmníonn sé í.",
  "agents.added": "Cuireadh {displayName}{discovery} leis.",
  "agents.adding": "Á chur leis…",
  "agents.theAgentIsBeingAdded": "Tá an gníomhaire á chur leis.",
  "agents.aNameAndACommand": "Teastaíonn ainm agus ordú.",
  "appearance.block": "Bloc",
  "appearance.underline": "Líne faoi",
  "appearance.bar": "Barra",
  "appearance.full16ColourTerminalPalettes":
    "Seoltar {n} pailéad teirminéil 16 dath iomlán, móide aon cheann a scríobhann tú. Ní athraíonn an téama thuas iad.",
  "appearance.weakest1": "an ceann is laige {ratio}:1",
  "appearance.newPalette": "Pailéad nua",
  "appearance.edit": "Cuir {name} in eagar",
  "appearance.toChangeAPaletteYou": "Chun pailéad a scríobh tú a athrú, cuir i bhfeidhm ar dtús é.",
  "appearance.startsFromTheAppliedPalette":
    "Tosaíonn ón bpailéad atá i bhfeidhm; iompórtáil comhad pailéid ón taobh istigh den eagarthóir.{appliedIsCustom}",
  "appearance.ifTheFourGlyphsAfter":
    "Má fheictear na ceithre ghlif tar éis na saigheada mar bhoscaí, ní cló Nerd Font an cló roghnaithe.",
  "appearance.sizePx": "Méid · {fontSize}px",
  "appearance.lineHeight": "Airde líne · {lineHeight}",
  "appearance.dimInactivePanes": "Maolaigh pánaí neamhghníomhacha · {inactivePaneDim}",
  "appearance.dimInactivePanesOff": "Maolaigh pánaí neamhghníomhacha · múchta",
  "appearance.panesWithoutTheKeyboardFade":
    "Téann pánaí gan an méarchlár i léig i dtreo chúlra an teirminéil, ag stopadh ag {round}% ionas go bhfanann marc cloigín ar an imlíne le feiceáil.",
  "appearance.scrollbackLines": "Scrollback · {scrollback} líne",
  "appearance.rowsEachPaneKeepsIn":
    "Na rónna a choinníonn gach pána sa chuimhne ar feadh a ré. Léann Aimsigh agus Cuardaigh gach áit iad ar fad.",
  "appearance.measuredByGraphemeCluster": "Tomhaiste de réir braisle grafaim",
  "appearance.measuredOneCharacterAtA": "Tomhaiste carachtar amháin ag an am",
  "appearance.drawsAFlagASkin":
    "Tarraingíonn sé bratach, ton craicinn nó teaghlach ZWJ mar charachtar amháin dhá chill.",
  "appearance.commandColours": "Dathanna orduithe",
  "appearance.colourTheCommandAsYou": "Dathaigh an t-ordú de réir mar a chlóscríobhann tú é",
  "appearance.inZshAndBashUnless":
    "In zsh agus bash, mura ndathaíonn do bhlaosc an líne cheana. In zsh faigheann clár nach bhfuil ann líne phoncaithe faoi; áit nach féidir le Tervin a rá, ní tharraingítear rud ar bith. Ní sheoltar rud ar bith chuig an mblaosc.",
  "appearance.onForInterfaceText": "Ar siúl do théacs an chomhéadain",
  "appearance.off": "Múchta",
  "appearance.onInTheTerminalGrid": "Ar siúl i ngreille an teirminéil",
  "appearance.offInTheTerminalGrid": "Múchta i ngreille an teirminéil",
  "appearance.joinsAndTheLikeIn":
    "Ceanglaíonn sé => != agus a leithéid i bpánaí, san áit a dtarraingíonn an cló iad mar ghlif amháin.",
  "appearance.reopeningTheLastSession": "Ag athoscailt an tseisiúin dheireanaigh",
  "appearance.startingWithOneEmptyPane": "Ag tosú le pána folamh amháin",
  "appearance.inMemoryOnlyNeverOn":
    "Sa chuimhne amháin, riamh ar an diosca, teoranta do {pASTEHISTORYCAP} iontráil agus folmhaithe an nóiméad a mhúchann tú é. Ní hé stair ghearrthaisce an chórais é: ní féidir le Tervin í sin a léamh.",
  "appearance.keepingTheLast": "Ag coinneáil na {pASTEHISTORYCAP} deireanacha",
  "appearance.keepingNothing": "Gan rud ar bith á choinneáil",
  "appearance.motionFollowsSystemSettingsAccessibility":
    "Leanann gluaiseacht Socruithe an Chórais → Inrochtaineacht → Taispeáint → Laghdaigh gluaiseacht. Ní bhaintear do bheochan cláir sa teirminéal: ní chuireann Tervin a aschur in eagar.",
  "appearance.tabs": "Cluaisíní",
  "appearance.newTerminal": "Teirminéal nua",
  "appearance.newTab": "Cluaisín nua",
  "appearance.newPane": "Pána nua",
  "appearance.newWindow": "Fuinneog nua",
  "appearance.fileExplorer": "Taiscéalaí comhad",
  "appearance.left": "ar chlé",
  "appearance.right": "ar dheis",
  "appearance.clickingAFileOpensIt": "Osclaíonn cliceáil ar chomhad é i bpainéal.",
  "appearance.copyPath": "Cóipeáil an chonair",
  "appearance.besideTheNameTypesThe":
    "taobh leis an ainm, clóscríobhann sé an chonair le comharthaí athfhriotail blaoisce ag leid an phána faoi fhócas gan Return.",
  "appearance.theFallbackRecordHasBeen":
    "Glanadh taifead an chúltaca, ach tá an rindreálaí pionnáilte fós le {renderer}. Roghnaigh Uathoibríoch thíos chun ligean do Tervin triail eile a bhaint as WebGL.",
  "appearance.tryTheFastRendererAgain": "Bain triail eile as an rindreálaí tapa",
  "appearance.use": "Úsáid",
  "appearance.untilTheyHaveBeenOut": "go mbeidh siad as radharc ar feadh nóiméid",
  "appearance.rendererPinnedToPanesOpened":
    "Rindreálaí pionnáilte le {renderer}. Úsáideann pánaí a osclaítear as seo amach é; coinníonn na cinn atá oscailte cheana an rindreálaí a cheangail siad{mode}.",
  "boardrules.tervinCouldNotReadThis":
    "Níorbh fhéidir le Tervin rialacha Board an tionscadail seo a léamh, mar sin níl aon cheann liostaithe. {unread}",
  "boardrules.noBoardRulesInThis": "Níl rialacha Board sa tionscadal seo",
  "boardrules.addRule": "Cuir riail leis",
  "boardrules.chooseTheTwoStatusesBelow":
    "Roghnaigh an dá stádas thíos; sábhálann Cuir riail leis an péire sin, curtha ar siúl.",
  "boardrules.board": "Board",
  "boardrules.whenATaskMovesInto": "Nuair a bhogann Task isteach i",
  "boardrules.moveItTo": "bog é go",
  "boardrules.moveItTo2": "Bog é go",
  "checks.checkName": "Seiceáil {n}, ainm",
  "checks.checkCommand": "Seiceáil {n}, ordú",
  "checks.runCheckEarlier": "Rith seiceáil {n} níos luaithe",
  "checks.runEarlier": "Rith níos luaithe",
  "checks.removeCheck": "Bain seiceáil {n}",
  "checks.remove": "Bain",
  "checks.addCheck": "Cuir seiceáil leis",
  "checks.saveChecks": "Sábháil na seiceálacha",
  "fromotherterminals.on": "{name} ar {keys}",
  "hostdisconnect.wait": "Fan",
  "hostdisconnect.pauseTheRun": "Cuir an rith ar sos",
  "hostdisconnect.whileNoOneIsAttached": "Fad nach bhfuil aon duine ceangailte le rith ar {alias}",
  "hostdisconnect.stopsTheAgentWithSigstop":
    "Stopann sé an gníomhaire le SIGSTOP nuair a dhícheanglaíonn an cliant deireanach agus leanann sé leis nuair a cheanglaítear; d'fhéadfaí iarratas atá ar an mbealach a chailleadh. Ní chomhairtear clúdach dúnta go dtugann an t-óstach faoi deara é: uaireanta an chloig, b'fhéidir.",
  "hostdisconnect.tervinSetsNothingThereWhere":
    "Ní shocraíonn Tervin rud ar bith ansin: áit a bhfiafraíonn CLI an ghníomhaire, fanann a leid ina phána go gceanglaíonn tú arís. Is féidir lena shocruithe féin ar an óstach, nach léann Tervin, ligean dó gníomhú gan fiafraí.",
  "hostdisconnect.aStandingDenyOnlyPolicy":
    "Níl polasaí seasta diúltaithe amháin ar an óstach tógtha: teastaíonn dearadh athbhreithnithe. Bheadh sé ina dhara meastóir rialacha ar mheaisín nach bhfuil faoi smacht Tervin.",
  "integrations.gaveNoAnswer": "níor thug sé freagra",
  "isolation.worktree": "Worktree",
  "isolation.container": "Coimeádán",
  "isolation.savingTheImagesIdIs": "Ag sábháil: léitear id na híomhá ó docker.",
  "isolation.checkingShortContainersStartAnd":
    "Ag seiceáil: tosaíonn coimeádáin ghearra agus baintear iad, laistigh de 75 soicind.",
  "isolation.noTerminalPaneIsOpen":
    "Níl pána teirminéil ar bith oscailte le go gclóscríobhfaí an líne thógála isteach ann.",
  "isolation.theFocusedPaneIsOn":
    "Tá an pána faoi fhócas ar mheaisín eile, agus níl comhad an tionscadail seo ansin.",
  "isolation.thisProjectsPathHoldsA":
    "Tá comhartha athfhriotail nó cúlslais i gconair an tionscadail seo, a chuireann blaoscanna comharthaí athfhriotail orthu ar bhealaí difriúla, mar sin ní chlóscríobhtar líne ar bith.",
  "isolation.theFocusedPaneHasNo": "Níl blaosc sa phána faoi fhócas le clóscríobh isteach inti.",
  "isolation.readingDockerNoContainerIs": "Ag léamh docker. Ní thosaítear coimeádán ar bith.",
  "isolation.defaultTier": "Sraith réamhshocraithe",
  "isolation.containerImage": "Íomhá coimeádáin",
  "isolation.imageTag": "Clib íomhá",
  "isolation.mounts": "Gléasadh",
  "isolation.dockerAndRunsc": "docker agus runsc",
  "isolation.save": "Sábháil",
  "isolation.savedForThisProjectIn": "Sábháilte don tionscadal seo in isolation.toml.",
  "isolation.theOpenProjectIsNot":
    "Ní fios fós cé acu an tionscadal oscailte, mar sin níl áit ar bith le sábháil.",
  "isolation.checkTheImage": "Seiceáil an íomhá",
  "isolation.runsTheChosenProfilesAgent":
    "Ritheann sé gníomhaire na próifíle roghnaithe le --version, ansin coimeádán breathnaithe amháin, gach ceann faoi bhratacha na lainseála féin. Ní tharraingítear rud ar bith anuas.",
  "isolation.profileToCheck": "Próifíl le seiceáil",
  "isolation.selectAProfile": "Roghnaigh próifíl",
  "isolation.profiles": "Próifílí",
  "isolation.selectAProfileToCheck": "Roghnaigh próifíl chun a gníomhaire a sheiceáil san íomhá.",
  "isolation.check": "Seiceáil",
  "isolation.saveRecordsYourConsentTo":
    "Taifeadann Sábháil do thoiliú leis an téacs thíos go beacht, SHA-256 {digest}, agus pionnálann sé an íomhá {tag}.",
  "isolation.thisProjectsOwnFileSha":
    "Comhad féin an tionscadail seo, SHA-256 {digest}. Léigh é, tóg é, ansin úsáid é. Clóscríobhann Tóg íomhá an líne docker isteach i do theirminéal agus ní bhrúnn sé Return.",
  "isolation.buildImage": "Tóg íomhá",
  "isolation.useThisFile": "Úsáid an comhad seo",
  "isolation.theTextOfTervinDockerfile": "Téacs .tervin/Dockerfile",
  "keyboard.commandsYouStoppedTervinSuggesting": "Orduithe ar stop tú Tervin á moladh, i ngach tionscadal.",
  "keyboard.commandsNotSuggested": "Orduithe nach moltar",
  "keyboard.suggestAgain": "Mol {command} arís",
  "keyboard.suggestAgain2": "Mol arís",
  "keyboard.eitherOptionKeySendsMeta":
    "Seolann ceachtar den dá eochair Option Meta, mar sin bogann ⌥B focal ar ais sa bhlaosc.",
  "keyboard.leftOptionSendsMetaRight":
    "Seolann Option ar chlé Meta; clóscríobhann Option ar dheis an carachtar a chuireann do leagan amach ansin.",
  "keyboard.rightOptionSendsMetaLeft":
    "Seolann Option ar dheis Meta; clóscríobhann Option ar chlé an carachtar a chuireann do leagan amach ansin.",
  "keyboard.optionTypesTheCharacterYour":
    "Clóscríobhann Option an carachtar a chuireann do leagan amach ansin; ní sheolann eochair ar bith Meta.",
  "keyboard.pressTheChordForThe": "Brúigh an teaglaim don eochair uilíoch. Cealaíonn Escape.",
  "keyboard.pressTheChordForThe2": "Brúigh an teaglaim don teirminéal tapa. Cealaíonn Escape.",
  "keyboard.isAlsoHereAChord":
    "Is é {chord} {shadowed} anseo freisin. Seachadtar teaglaim atá ag an gcóras oibriúcháin chuig Tervin mar an eochair the cibé áit a mbrúitear í, mar sin stopann an ceangal sin de bheith á fhreagairt.",
  "keyboard.theHostCouldNotBe": "Níorbh fhéidir fiafraí den óstach: {unreadable}",
  "keyboard.readingTheSetting": "Ag léamh an tsocraithe…",
  "keyboard.notSet": "Gan socrú",
  "keyboard.isStoredAndThisBuild":
    "Tá {accelerator} stóráilte agus ní féidir leis an tógáil seo é a léamh. Glan é, nó taifead teaglaim eile.",
  "keyboard.registeredWithTheSystem": "cláraithe leis an gcóras",
  "keyboard.notRegistered": "gan chlárú",
  "keyboard.cancel": "Cealaigh",
  "keyboard.record": "Taifead",
  "keyboard.clear": "Glan",
  "keyboard.registeredMeansTheSystemTook":
    "Ciallaíonn Cláraithe gur ghlac an córas an clárú; ní cruthúnas é go sroicheann an teaglaim. Brúigh í ó fheidhmchlár eile uair amháin chun a fháil amach.",
  "keyboard.collidesWithALoneChord":
    "Tá {keys} ag teacht salach ar {rivals}: freagraíonn teaglaim aonair sular féidir le seicheamh a thosaíonn léi tosú, mar sin ní lasfadh ceann den dá cheann choíche. Níor stóráladh rud ar bith. Taifead eochracha difriúla, nó athcheangail an gníomh eile ar dtús.",
  "keyboard.isAlreadyTwoBindingsOn":
    "Is é {keys} {rivals} cheana. Réitíonn dhá cheangal ar na heochracha céanna sa raon céanna de réir ord an liosta, rud nach bhfeiceann tú, mar sin níor stóráladh rud ar bith. Taifead eochracha difriúla, nó athcheangail an gníomh sin ar dtús.",
  "keyboard.fallsThroughToTheProgram":
    "Ligtear tríd chuig an gclár nuair nach bhfuil rud ar bith le déanamh aige.",
  "keyboard.isNotAnActionThis":
    "Ní gníomh é {action} a sheolann an tógáil seo, mar sin ní dhéanann na heochracha seo rud ar bith. Ní athraíonn baint an ró ach a bhfuil stóráilte.",
  "keyboard.remove": "Bain",
  "keyboard.takesAnArgument": "Glacann argóint",
  "keyboard.stockActions": "Gníomhartha stoic",
  "keyboard.scope": "Raon",
  "keyboard.twoChordSequence": "Seicheamh dhá theaglaim",
  "keyboard.fallThroughWhenThereIs": "Lig tríd nuair nach bhfuil rud ar bith le déanamh",
  "keyboard.recordSequence": "Taifead seicheamh",
  "keyboard.recordChord": "Taifead teaglaim",
  "keyboard.addBinding": "Cuir ceangal leis",
  "keyboard.pendingPressTheSecondChord":
    "{firstChord} ar feitheamh. Brúigh an dara teaglaim: féadfaidh sí a bheith ina heochair lom, nach léitear ach fad a choinnítear an chéad cheann. Cealaíonn Escape.",
  "keyboard.optionAsMeta": "Option mar Meta",
  "keyboard.both": "An dá cheann",
  "keyboard.left": "Ar chlé",
  "keyboard.right": "Ar dheis",
  "keyboard.neither": "Gan cheachtar acu",
  "keyboard.completions": "Comhlánuithe",
  "keyboard.showCompletions": "Taispeáin comhlánuithe",
  "keyboard.eOnly": "⌘E amháin",
  "keyboard.onTab": "Ar Tab",
  "keyboard.whileTyping": "Agus tú ag clóscríobh",
  "keyboard.inlineSuggestions": "Moltaí inlíne",
  "keyboard.suggestFromThisProjectsHistory": "Mol ó stair an tionscadail seo",
  "keyboard.drawsTheRestOfA":
    "Tarraingíonn sé an chuid eile d'ordú a ritheadh sa tionscadal seo, go lag i ndiaidh an chúrsóra ag leid a mharcáil an bhlaosc. Ní chlóscríobhtar rud ar bith go mbrúnn tú an eochair ghlactha, agus ní thairgtear rud ar bith ó thionscadal eile.",
  "keyboard.acceptASuggestionWith": "Glac le moladh le",
  "keyboard.end": "End",
  "keyboard.theKeyTypesTheSuggestion":
    "Ní chlóscríobhann an eochair an moladh ach fad atá ceann á tharraingt; ar shlí eile sroicheann sí an bhlaosc mar is gnách. Tá na teaglamaí a ghlacann focal amháin agus a stopann moladh faoi I bpána teirminéil, thíos.",
  "keyboard.askYourShellWhenHistory": "Fiafraigh de do bhlaosc nuair nach bhfuil rud ar bith sa stair",
  "keyboard.atAPauseTervinAsks":
    "Ag sos, fiafraíonn Tervin de bhlaosc a thosaíonn sé san fhillteán seo cad a chomhlánaíonn an focal, gan líonra. Ritheann do scripteanna comhlánaithe gan brú eochrach, agus is féidir leo cláir a rith ansin. Riamh do mheaisín eile.",
  "keyboard.needsTheSuggestionsAboveTo": "Teastaíonn na moltaí thuas a bheith ar siúl.",
  "keyboard.notBound": "Gan cheangal",
  "keyboard.noDefault": "Gan réamhshocrú",
  "keyboard.default": "Réamhshocrú {keys}",
  "keyboard.pressTheChordForEscape": "Brúigh an teaglaim do {label}. Cealaíonn Escape.",
  "keyboard.isTwoActionsOnOne":
    "Is é {keys} {rivals}. Réitíonn dhá ghníomh ar theaglaim amháin sa raon céanna de réir ord an liosta, rud nach bhfeiceann tú, mar sin ní stóráiltear é seo go bhfreagraíonn tú.",
  "keyboard.recordADifferentChord": "Taifead teaglaim eile",
  "keyboard.areNowUnbound":
    "Tá {names} {n, plural, one {gan cheangal} two {gan cheangal} few {gan cheangal} many {gan cheangal} other {gan cheangal}} anois.",
  "keyboard.takeIt": "Glac é",
  "keyboard.reset": "Athshocraigh",
  "keyboard.onlyTheRowsYouChange":
    "Ní stóráiltear ach na rónna a athraíonn tú; leanann an chuid eile réamhshocruithe Tervin. Sroicheann teaglaim nach bhfreagraíonn Tervin an clár sa phána gan athrú.",
  "keyboard.resetEverything": "Athshocraigh gach rud",
  "keyboard.keepThem": "Coinnigh iad",
  "keyboard.resetAllKeybindings": "Athshocraigh gach ceangal eochrach",
  "macos.built": "Tógtha",
  "macos.partly": "Go páirteach",
  "macos.absent": "Ar iarraidh",
  "macos.tervinCouldNotReadWhat":
    "Níorbh fhéidir le Tervin a léamh cad é a chomhtháthú macOS, mar sin níl rud ar bith liostaithe anseo. Ní deir sé seo rud ar bith faoi cé na codanna a oibríonn. {unread}",
  "macos.readingWhatThisBuildDoes": "Ag léamh cad a dhéanann an tógáil seo ar macOS…",
  "macos.openAppearance": "Oscail Cuma",
  "macos.requireAFingerprint": "Éiligh méarlorg",
  "macos.thisMacReportsItCannot": "tuairiscíonn an Mac seo nach féidir leis méarlorg a iarraidh",
  "macos.notifyMe": "Cuir in iúl dom",
  "macos.thisIsOnAndThis":
    "Tá sé seo ar siúl agus ní féidir leis an Mac seo fiafraí, mar sin diúltaítear do gach faomhadh Ard agus Criticiúil, ní dheimhnítear é. Níor ritheadh rud ar bith agus níor cailleadh iarratas. Múch é seo chun iad a fhreagairt sa bhileog faofa arís.",
  "quickterminal.windowOfTheWidth": "Fuinneog an teirminéil tapa · {round}% de leithead an scáileáin",
  "quickterminal.windowOfTheHeight": "Fuinneog an teirminéil tapa · {round}% d'airde an scáileáin",
  "quickterminal.inForceAtTheNext":
    "I bhfeidhm ag an gcéad bhrú eile ar a eochair. Ní chlúdaíonn sí an barra roghchláir ná an Dock.",
  "quickterminal.edgeOfTheScreenThe": "Imeall an scáileáin ag a n-osclaíonn an teirminéal tapa",
  "quickterminal.top": "Barr",
  "quickterminal.bottom": "Bun",
  "quickterminal.left": "Ar chlé",
  "quickterminal.right": "Ar dheis",
  "quickterminal.screenTheQuickTerminalOpens": "An scáileán a n-osclaíonn an teirminéal tapa air",
  "quickterminal.screenWithThePointer": "An scáileán leis an bpointeoir",
  "quickterminal.mainScreen": "Príomhscáileán",
  "quickterminal.quickTerminalSize": "Méid an teirminéil tapa",
  "quickterminal.hideWhenYouGoTo": "Folaigh nuair a théann tú go fuinneog eile",
  "quickterminal.itStaysWhileAQuestion": "Fanann sé fad atá ceist dá chuid féin oscailte.",
  "quickterminal.keepAboveOtherWindows": "Coinnigh os cionn fuinneoga eile",
  "reviewers.readFromTervinNeverWrites":
    "Léite ó {file}. Ní scríobhann Tervin an comhad seo choíche; cuir in eagar é tú féin.",
  "reviewers.itNamesNoReviewer": "Ní ainmníonn sé léirmheastóir ar bith.",
  "reviewers.anMcpToolCalledBy": "uirlis MCP, a ghlaonn Thread Claude Code",
  "reviewvoice.savingThePath": "Ag sábháil na conaire",
  "reviewvoice.savedNothingWasRun": "Sábháilte. Níor ritheadh rud ar bith.",
  "reviewvoice.bundle": "Beart",
  "reviewvoice.thePathToReviewVoice":
    "An chonair go review-voice.mjs. Má fhágtar folamh í, ritheann Tervin an breiseán review-voice a liostaíonn óstach mar chumasaithe.",
  "reviewvoice.pathToReviewVoiceMjs": "Conair go review-voice.mjs",
  "reviewvoice.save": "Sábháil",
  "reviewvoice.readingTheStore": "Ag léamh an stóir",
  "reviewvoice.readReviewVoicesStore": "Léigh stór review-voice",
  "reviewvoice.proposingRules": "Ag moladh rialacha",
  "reviewvoice.proposeRules": "Mol rialacha",
  "reviewvoice.storedAsPendingV": "{scope}: stóráilte mar v{version} ar feitheamh",
  "reviewvoice.notStored": "{scope}: níor stóráladh {ruleId}:",
  "reviewvoice.reviewVoiceGaveNoReason": "níor thug review-voice cúis",
  "reviewvoice.reviewVoiceAt": "review-voice {version} ag {path}",
  "reviewvoice.store": ", stór {store}",
  "reviewvoice.reviewVoiceHasStoredNo": "Níor stóráil review-voice polasaí ar bith.",
  "reviewvoice.approvedEarlierNotActive": "faofa roimhe seo, gan a bheith gníomhach",
  "reviewvoice.active": "gníomhach",
  "reviewvoice.pending": "ar feitheamh",
  "reviewvoice.anotherRowReadsTheSame":
    "Léann ró eile mar an gcéanna, mar sin faomh é le /review-voice:policy, de réir a id {policyId}.",
  "reviewvoice.approveV": "Faomh {p} v{version}",
  "reviewvoice.approving": "Á fhaomhadh",
  "reviewvoice.approve": "Faomh",
  "reviewvoice.reviewVoiceRecordedNoRules": "Níor thaifead review-voice rialacha don leagan seo.",
  "reviewvoice.fromYouAgainstConfidenceEvents":
    "{ownerSignals} uait, {contradictingSignals} ina aghaidh, muinín {confidence}, imeachtaí {eventIds}",
  "reviewvoice.whatReviewVoiceAppliesA":
    "A chuireann review-voice i bhfeidhm. Coinníonn brú faoi chois siar gach toradh a bhfuil a id riala air faoina ghlob, is cuma cén déine:",
  "roles.planner": "Pleanálaí",
  "roles.coder": "Códóir",
  "roles.tester": "Tástálaí",
  "roles.reviewer": "Léirmheastóir",
  "roles.custom": "Saincheaptha",
  "roles.singleAgent": "Gníomhaire aonair",
  "roles.supervised": "Faoi mhaoirseacht",
  "roles.skills": "Scileanna",
  "roles.notFound": "níor aimsíodh",
  "roles.remove": "Bain {name}",
  "roles.remove2": "Bain",
  "roles.addASkill": "Cuir scil leis",
  "roles.tervinCouldNotReadThis":
    "Níorbh fhéidir le Tervin Roles an tionscadail seo a léamh, mar sin níl aon cheann liostaithe. Ní deir sé seo rud ar bith faoi cé na Roles atá ann: tá siad i mbunachar sonraí an Board. {unread}",
  "roles.noRolesAreDefinedIn": "Níl Roles sainithe sa tionscadal seo",
  "roles.newRole": "Role nua",
  "roles.aLaunchRecordsTheRole":
    "Taifeadann lainseáil an Role a roghnaíonn tú ar an Task, agus is leis an tionscadal seo gach Role.",
  "roles.noTile": "gan tíl",
  "roles.edit": "Eagar",
  "roles.delete": "Scrios",
  "roles.delete2": "Scrios {name}",
  "roles.cancel": "Cealaigh",
  "roles.readingThisProjectsRoles": "Ag léamh Roles an tionscadail seo…",
  "roles.keptInTheBoardsDatabase":
    "Coinnithe i mbunachar sonraí an Board, in aghaidh an tionscadail. Tairgtear Role a scríobhadh sular chuir Tervin scóip orthu gach áit go sábháiltear é ó thionscadal amháin.",
  "roles.thisRole": "an Role seo",
  "roles.editing": "{form} á chur in eagar",
  "roles.name": "Ainm",
  "roles.tile": "Tíl",
  "roles.noTile2": "Gan tíl",
  "roles.thisRoleWasWrittenBefore":
    "Scríobhadh an Role seo sular choinnigh Tervin cruth, agus leanann sé de bheith gan cheann mura roghnaíonn tú ceann. Is é Saincheaptha an cruth do Role nach ndéanann na ceithre cinn eile cur síos air.",
  "roles.theShapeIsTheDesigns":
    "Is é an cruth cruth an dearaidh. Is é an dath béime thíos an dath ina dtarraingítear é.",
  "roles.whatABlockHeaderAnd": "A tharraingeoidh ceanntásc Block agus cárta Thread.",
  "roles.accentAHexColour": "Dath béime · dath heics, {eXAMPLEHEX}",
  "roles.theColourTheTileIs":
    "An dath ina dtarraingítear an tíl, agus swatch áit nach bhfuil tíl ann. Heics, mar go socraíonn an líníocht an luach go díreach agus ní bheadh ceann nach féidir léi a léamh ann. Diúltaíonn an t-óstach dóibh sin seachas ceann a stóráil.",
  "roles.defaultMode": "Mód réamhshocraithe",
  "roles.whatThisRoleSuggestsA":
    "Cad a mholann an Role seo. Úsáideann lainseáil mód an Task féin, agus tá geata plean os comhair il-ghníomhaire faoi mhaoirseacht.",
  "roles.permissionLevel": "Leibhéal ceada",
  "roles.fixedForAThreadWhen": "{rOLELEVELS} Socraithe do Thread nuair a lainseáiltear é.",
  "roles.tools": "Uirlisí",
  "roles.instructions": "Treoracha",
  "roles.handoffRulesOnePerLine": "Rialacha aistrithe · ceann ar gach líne",
  "roles.rulesNotUnderstood":
    "{n, plural, one {Níor tuigeadh # riail} two {Níor tuigeadh # riail} few {Níor tuigeadh # riail} many {Níor tuigeadh # riail} other {Níor tuigeadh # riail}}: {list}",
  "roles.keptAndNotEnforcedThe":
    "Coinnithe agus gan chur i bhfeidhm: léann réamhamharc na lainseála iad chun a rá cén patrún faoina ritheann lainseáil, agus ní mholann ná ní lainseálann rud ar bith sa tógáil seo aistriú.",
  "roles.subagentPolicy": "Polasaí fo-ghníomhaire",
  "roles.none": "gan aon cheann",
  "roles.saveRole": "Sábháil an Role",
  "routines.noRoutinesInThisProject": "Níl gnáthaimh sa tionscadal seo",
  "routines.addRoutine": "Cuir gnáthamh leis",
  "routines.fillInTheFormBelow": "Líon isteach an fhoirm thíos; sábhálann Cuir gnáthamh leis é múchta.",
  "routines.schedule": "sceideal",
  "routines.saveChange": "Sábháil an t-athrú",
  "rules.answeredIn": "freagartha i {answeredIn}",
  "rules.askEachTime": "Fiafraigh gach uair",
  "rules.denyAndSaySo": "Diúltaigh, agus abair é",
  "rules.noHostIsAllowedWithout": "Ní cheadaítear óstach ar bith gan fiafraí. Má chuireann tú tic le",
  "rules.alwaysAllow": "Ceadaigh i gcónaí",
  "rules.onARequestAddsOne": "ar iarratas, cuirtear ceann leis anseo.",
  "rules.writesWithoutAsking": "scríobhann gan fiafraí",
  "rules.forget": "Déan dearmad",
  "rules.noOtherHostMayAsk": "Ní fhéadfaidh aon óstach eile fiafraí. Tairgeann iarratas diúltaithe",
  "rules.letThatHostAsk": "Lig don óstach sin fiafraí",
  "rules.whichAddsOneHere": ", a chuireann ceann leis anseo.",
  "rules.tervinCouldNotReadIts":
    "Níorbh fhéidir le Tervin a rialacha polasaí a léamh, mar sin níl aon cheann liostaithe. Ní deir sé seo rud ar bith faoi cé na rialacha atá i bhfeidhm: tá a chóip féin ag an inneall. {rules}",
  "rules.tervinCouldNotSaveThese":
    "Níorbh fhéidir le Tervin iad seo a shábháil sa loga iniúchta, agus imíonn an liosta seo nuair a scoireann Tervin. Sheas aon fhaomhadh a thug duine fós; diúltaíodh ina ionad do cheadú a ngníomhódh Tervin air leis féin. {set}",
  "rules.tervinCouldNotReadThe":
    "Níorbh fhéidir le Tervin an loga iniúchta a léamh, mar sin ní thaispeánann sé seo aon chuid de. Scríobhann inneall na Rules na hiontrálacha agus ní chailltear iad mar gheall ar léamh a theip. {audit}",
  "rules.readingTheAuditLog": "Ag léamh an loga iniúchta…",
  "rules.noAuditEntryOneIs":
    "Níl iontráil iniúchta ann. Scríobhtar ceann nuair a iarrann Thread rud éigin a rith agus nuair a chinneann riail faoi, agus scriostar é a luaithe atá sé níos sine ná do shocrú staire.",
  "sidecars.stop2": "Stop {name}",
  "sidecars.start2": "Tosaigh {name}",
  "sidecars.logOf": "Loga {name}",
  "skills.noSkillFoundTervinLooked":
    "Ní bhfuarthas scil ar bith. D'fhéach Tervin sna comhadlanna thíos, is iad sin na cinn atá doiciméadaithe go léann gach óstach.",
  "stack.partial": "Páirteach",
  "terminal.theHookIsBeingWritten": "tá an crúca á scríobh",
  "terminal.notInstalled": "gan suiteáil",
  "terminal.tervinWritesThisFileNothing":
    "Scríobhann Tervin an comhad seo. Ní chuirtear rud ar bith de do chuid in eagar: {proposedLine}",
  "terminal.removing": "Á bhaint…",
  "terminal.remove": "Bain",
  "terminal.installing": "Á shuiteáil…",
  "terminal.install": "Suiteáil",
  "terminal.aDaemonHoldsThesePanes": "tá na pánaí seo ag deamhan",
  "terminal.theDaemonIsUnreachable": "ní féidir an deamhan a shroichint",
  "terminal.thisWindowHoldsThePanes": "tá na pánaí ag an bhfuinneog seo",
  "terminal.daemon": "Deamhan",
  "terminal.thisWindow": "An fhuinneog seo",
  "terminal.unreachable": "{socket}, ní féidir a shroichint: {lost}",
  "terminal.aliasesFunctions": "{object} ailias · {env} feidhm",
  "terminal.theLoginShellIsAnswering": "tá an bhlaosc logála isteach ag freagairt",
  "terminal.readingYourShell": "Ag léamh do bhlaoisce…",
  "terminal.reloadFromShell": "Athlódáil ón mblaosc",
  "terminal.tervinCouldNotReadYour":
    "Níorbh fhéidir le Tervin do chuid ailiasanna a léamh, mar sin níor tairgeadh cuntais ghníomhaire ar bith a shainítear le ceann acu. Ní hionann é seo agus gan ceann ar bith a bheith agat.",
  "terminal.yourShellReportedNoAliases": "Níor thuairiscigh do bhlaosc ailiasanna ar bith.",
  "terminal.whenItIsOnOnly":
    "Nuair atá sé ar siúl: an chéad fhocal den líne amháin, le --help amháin agus gan argóint eile, ach amháin nuair nach raibh rud ar bith le tairiscint ag do bhlaosc, riamh do chonair amhail ./configure. Faigheann sé soicind amháin agus 128 KB an ceann ó stdout agus stderr, ansin stopann sé. Deir freagra ó chlár amhlaidh, agus ainmníonn sé é. Léann roghchlár ⌘E an freagra céanna maidir le cad a dhéanann gach rogha ar an líne.",
  "terminal.alreadyUsesTheIdWhich":
    "Úsáideann “{name}” an id `{id}` cheana, is é sin a dtagraíonn pána agus seisiún sábháilte do phróifíl leis. Tabhair ainm difriúil don cheann seo.",
  "terminal.readingTerminalsToml": "Ag léamh terminals.toml…",
  "terminal.noDefaultNewPanesOpen": "Gan réamhshocrú: osclaíonn pánaí nua do bhlaosc logála isteach.",
  "terminal.useForNewPanes": "Úsáid {name} do phánaí nua",
  "terminal.open": "Oscail",
  "terminal.edit": "Eagar",
  "terminal.delete": "Scrios",
  "terminal.theme": "téama {themeId}",
  "terminal.palette": "Pailéad",
  "terminal.isNotInstalledHereSo":
    "níl sé suiteáilte anseo, mar sin úsáideann pánaí ón bpróifíl seo pailéad an spáis oibre.",
  "terminal.newProfile": "Próifíl nua",
  "terminal.keptIn": "Coinnithe i",
  "terminal.editsToThatFileAre":
    ". Tógtar eagarthóireachtaí ar an gcomhad sin suas fad atá Tervin ag rith; tuairiscítear ceann nach bparsálann agus fanann na próifílí luchtaithe cheana in úsáid.",
  "terminal.editing": "{draft} á chur in eagar",
  "terminal.newTerminalProfile": "Próifíl teirminéil nua",
  "terminal.name": "Ainm",
  "terminal.program": "Clár",
  "terminal.argumentsOnePerLineSo":
    "Argóintí · ceann ar gach líne, mar sin ní thagann comharthaí athfhriotail isteach ann riamh",
  "terminal.directoryWhereThePaneStarts":
    "Comhadlann · an áit a dtosaíonn an pána, mura osclaíodh as áit éigin é",
  "terminal.environmentNameValuePerLine":
    "Timpeallacht · AINM=luach ar gach líne, curtha leis an méid a fuair Tervin le hoidhreacht. Ní bhaineann rud ar bith anseo athróg, agus socraíonn luach folamh ceann folamh.",
  "terminal.terminalPalette": "Pailéad an teirminéil",
  "terminal.palette2": "Pailéad",
  "terminal.drawnFor": "tarraingthe le haghaidh {drawnFor}",
  "terminal.font": "Cló",
  "terminal.size": "Méid",
  "terminal.notSaved": "Gan sábháil.",
  "terminal.saveProfile": "Sábháil an phróifíl",
  "terminal.cancel": "Cealaigh",
  "terminal.theWalkIsRunning": "tá an siúl ar bun",
  "terminalimage.chooseAPicture": "Roghnaigh pictiúr",
  "terminalimage.removeTheCopy": "Bain an chóip",
  "terminallook.extraLight200": "Éadrom breise · 200",
  "terminallook.extraBold800": "Trom breise · 800",
  "terminallook.boldText": "téacs trom",
  "terminallook.letterSpacingScreenPx": "Spásáil litreacha · {letterSpacing} px scáileáin",
  "terminallook.smallestContrast": "Codarsnacht is lú · {minimumContrast}",
  "terminallook.smallestContrastOff": "Codarsnacht is lú · múchta",
  "terminallook.spaceBesideTextPx": "Spás taobh leis an téacs · {terminalPaddingX} px",
  "terminallook.spaceAboveAndBelowText": "Spás os cionn agus faoi bhun an téacs · {terminalPaddingY} px",
  "terminallook.off": "Múchta",
  "terminallook.middleClick": "Cliceáil láir",
  "terminallook.rightClick": "Deaschliceáil",
  "settings.terminalProfiles": "Próifílí teirminéil",
  "settings.triggers": "Truicir",
  "settings.agents": "Gníomhairí",
  "settings.bridge": "Droichead",
  "settings.roles": "Roles",
  "settings.boardRules": "Rialacha Board",
  "settings.routines": "Gnáthaimh",
  "settings.checks": "Seiceálacha",
  "settings.reviewers": "Léirmheastóirí",
  "settings.reviewVoice": "Review Voice",
  "settings.keyboard": "Méarchlár",
  "settings.shellIntegration": "Comhtháthú blaoisce",
  "settings.hosts": "Óstaigh",
  "settings.sidecars": "Sidecars",
  "settings.extensions": "Breiseáin",
  "settings.ledger": "Ledger",
  "settings.about": "Maidir le",
  "settings.anyUse": "{text} (úsáid ar bith)",
  "settings.overTheControlSocket": "{text} (thar an soicéad rialaithe)",
  "settings.theSystemSettingHasNot": "Níor léadh socrú an chórais fós.",
  "settings.systemIsLight": "Tá an córas geal faoi láthair.",
  "settings.systemIsUnreadable": "Ní féidir téama an chórais a léamh faoi láthair.",
  "settings.systemIsDark": "Tá an córas dorcha faoi láthair.",
  "settings.drawingWith": "Ag tarraingt le {renderer}.",
  "settings.panesAreDrawingWithA":
    "Tá pánaí ag tarraingt le {inUse}. Titeann pána go dtí an rindreálaí DOM leis féin nuair a chailltear a chomhthéacs WebGL.",
  "settings.aPreviousRunStoppedResponding":
    "Stop rith roimhe seo de bheith ag freagairt agus é ag úsáid {renderer}, mar sin chéimnigh Tervin síos go {renderer2} agus d'fhan sé ansin ó shin.",
  "settings.aPreviousRunStoppedResponding2":
    "Stop rith roimhe seo de bheith ag freagairt, mar sin chéimnigh Tervin síos go {renderer} agus d'fhan sé ansin ó shin. Níor taifeadadh cén rindreálaí ar chéimnigh sé síos uaidh.",
  "settings.asTheRulesSay": "Mar a deir na Rules",
  "settings.yourRulesDecideAsThey": "Cinneann do chuid rialacha, mar a dhéanann do Thread gan Role.",
  "settings.ask": "Fiafraigh",
  "settings.youAreAskedEachTime":
    "Fiafraítear díot gach uair faoi aon rud nach léamh é. An rud a dhiúltaíonn do rialacha, fanann sé diúltaithe.",
  "settings.planOnly": "Plean amháin",
  "settings.everyChangeIsDeniedSo":
    "Diúltaítear gach athrú, mar sin is féidir leis an ngníomhaire léamh agus moladh. Fiafraítear díot sula bhfaigheann sé rud ar bith.",
  "settings.checkedWhereTheAgentAsks":
    "Seiceáiltear san áit a bhfiafraíonn an gníomhaire de Tervin sula ngníomhaíonn sé: diúltaítear do ghlao lasmuigh díobh seo sula léitear Tervin Rules. Ní sheiceáiltear a ndéanann gníomhaire gan fiafraí, agus tá difríocht idir gníomhairí maidir leis sin: deir réamhamharc na lainseála conas a choinníonn a ghníomhaire iad. Le cineál ar bith múchta, diúltaítear freisin do ghlao nach féidir le Tervin a chur i gceann acu seo, TodoWrite agus ExitPlanMode de chuid Claude Code san áireamh.",
  "settings.backlog": "Riaráiste",
  "settings.ready": "Réidh",
  "settings.readyForAgent": "Ready for agent",
  "settings.inProgress": "In progress",
  "settings.inReview": "In review",
  "settings.blocked": "Blocáilte",
  "settings.done": "Done",
  "settings.cancelled": "Curtha ar ceal",
  "settings.whenATaskMovesInto": "Nuair a bhogann Task isteach i {rule}, bog é go {rule2}.",
  "settings.mon": "Luan",
  "settings.tue": "Máirt",
  "settings.wed": "Céad",
  "settings.thu": "Déar",
  "settings.fri": "Aoine",
  "settings.sat": "Sath",
  "settings.sun": "Domh",
  "settings.alwaysOnAcpAgentsAnd":
    "Ar siúl i gcónaí. Léann gníomhairí ACP agus Codex comhaid gan fiafraí de Tervin, mar sin ní fhéadfaí léamh a mhúchadh.",
  "settings.keptAsYouWroteIt":
    "Coinnithe mar a scríobh tú é agus gan léamh ag rud ar bith. Is é an lasc fo-ghníomhaire faoi Uirlisí a chinneann an bhféadfaidh Thread an Role seo ceann a thosú, san áit a bhfiafraíonn an gníomhaire de Tervin ar dtús.",
  "settings.aRoleNeedsAName": "Teastaíonn ainm ó Role. Is é a thairgeann roghnóir na lainseála.",
  "settings.pickATileARole":
    "Roghnaigh tíl. Is é Role gan cheann an bealach a thaifeadann an tógáil seo ceann a scríobhadh sular choinnigh sí cruth, agus is é Saincheaptha an rogha do Role nach ndéanann na ceithre cinn eile cur síos air.",
  "settings.isNotAnEnvironmentVariable": "Ní athróg timpeallachta é `{text}`. Is é AINM=luach gach líne.",
  "settings.in": "i {cwd}",
  "settings.worktree": "Worktree",
  "settings.container": "Coimeádán",
  "settings.through": ", trí {socket}",
  "settings.dockerFound": "fuarthas docker: {value}{probe}.",
  "settings.nothingSavedForThisProject":
    "Níl rud ar bith sábháilte don tionscadal seo: glacann lainseáil sraith a Task féin.",
  "settings.savedTier": "Sábháilte: {tier}.",
  "settings.containerProbe": "Coimeádán: {note}",
  "settings.couldNotBeReadUntil":
    "Níorbh fhéidir {path} a léamh: {reason}. Go ndeisítear nó go mbaintear é, teastaíonn sraith atá roghnaithe sa mhódúlach ó lainseáil.",
  "settings.noId": "gan id",
  "settings.image": ", íomhá {image} ({imageId})",
  "settings.worktreeTheOnlyTierA":
    "Worktree, an t-aon sraith is féidir le lainseáil a úsáid go bhfreagraíonn docker. {saved}",
  "settings.noImageSetTervinShips": "Níl íomhá socraithe. Ní sheolann Tervin ceann ar bith.",
  "settings.pinnedToWhenItWas":
    "{image}, pionnáilte le {imageId} nuair a roghnaíodh í. Ní tharraingíonn Tervin íomhá anuas choíche.",
  "settings.couldNotReadWhetherIt": "Níorbh fhéidir a léamh an bhfuil lipéad uirthi",
  "settings.labelled": "Lipéadaithe",
  "settings.notLabelled": "Gan lipéad",
  "settings.withTheDigestOfThe": "{pinned} {word} le hachoimre an .tervin/Dockerfile ar thoiligh tú leis.",
  "settings.willMountTheWorktreeRead":
    "Gléasfar: an worktree, léamh agus scríobh. Níorbh fhéidir na pointí gléasta sábháilte a léamh.",
  "settings.theWorktreeReadWrite": "an worktree, léamh agus scríobh",
  "settings.willMount": "Gléasfar: {worktree}.",
  "settings.nothingElseIsMountedThe": "Ní ghléastar aon rud eile, comhadlann git an stóir san áireamh.",
  "settings.nothingElseIsMounted": "Ní ghléastar aon rud eile.",
  "settings.networkBridgeEgressOpen": "Líonra: droichead, sreabhadh amach oscailte.",
  "settings.at": "{host} ag {guest}",
  "settings.theContainerLaunchAtMounted": "Ghléas lainseáil an choimeádáin ag {at}: {mounts}.",
  "settings.everyCheckHeldAWrite":
    "sheas gach seiceáil (scríobh laistigh den ghléasadh, gan cheann lasmuigh, gan chumais)",
  "settings.inObservedAt": "{tier}, {agent} i {imageId}, breathnaithe ag {at}: {saw}",
  "issuesSheet.filedIssues": "Cláraíodh {n} ceist",
  "issuesSheet.on": "{filed} ar {repo}.",
  "issuesSheet.fileAsGithubIssues": "Cláraigh mar cheisteanna GitHub",
  "issuesSheet.readingGithubThroughGh": "Ag léamh GitHub trí gh.",
  "issuesSheet.nothingHereCanBeSent": "Ní féidir rud ar bith anseo a sheoladh.",
  "issuesSheet.eachIssueBelowIsSent":
    "Seoltar gach ceist thíos chuig github.com/{repo} trí do gh, mar atá scríofa anseo.",
  "issuesSheet.alreadyFiledOfIssuesRead": "{n} cláraithe cheana, as {issuesRead} ceist a léadh ar GitHub.",
  "issuesSheet.notLabelsOnSoLeft": "Ní lipéid iad ar {repo}, mar sin fágtha ar lár: {labelsLeftOff}.",
  "issuesSheet.cancel": "Cealaigh",
  "issuesSheet.sending": "Á sheoladh…",
  "issuesSheet.createIssuesOn":
    "Cruthaigh {n, plural, one {# cheist} two {# cheist} few {# cheist} many {# gceist} other {# ceist}} ar {repo}",
  "issuesSheet.labels": "Lipéid: {labels}",
  "specFiles.specFiles": "comhaid spec",
  "specFiles.theSpecFilesCouldNot": "Níorbh fhéidir na comhaid spec a léamh: {problem}",
  "specFiles.thisDirectoryHoldsMoreSpec":
    "Tá níos mó comhad spec sa chomhadlann seo ná mar a liostaíonn Tervin, mar sin is cuid de atá thuas.",
  "specFiles.noSpecsInThisProject": "Níl Specs sa tionscadal seo fós.",
  "specFiles.aSpecIsACommitted":
    "is comhad tiomanta é Spec, mar sin scríobhtar é san áit a scríobhtar an chuid eile den stór agus tagann sé anseo leis an gcéad léamh eile",
  "specFiles.aSpecIsAMarkdown":
    "Is comhad markdown é Spec le frontmatter os cionn cúig alt: Riachtanais, Critéir ghlactha, Ceisteanna oscailte, Srianta agus Cinntí.",
  "specFiles.specsInThisProject": "Specs sa tionscadal seo",
  "specFiles.ofCriteriaMet": "{criteriaMet} as {criteriaTotal} critéar comhlíonta",
  "specFiles.n1OpenQuestion": "1 cheist oscailte",
  "specFiles.openQuestions": "{openQuestions} ceist oscailte",
  "specFiles.noPlanYet": "gan phlean fós",
  "specFiles.noTasksYet": "gan Tasks fós",
  "specFiles.n1LineShownRaw": "1 líne taispeánta lom",
  "specFiles.linesShownRaw": "{unparsedLines} líne taispeánta lom",
  "specFiles.traceability": "Inrianaitheacht",
  "specFiles.questions": "ceisteanna",
  "specFiles.addsEachAnswerUnderClarifications":
    "Cuireann sé gach freagra leis faoi Clarifications i spec.md, agus ní athraíonn sé aon rud eile ann.",
  "specFiles.save1AnswerToSpec": "Sábháil 1 fhreagra i spec.md",
  "specFiles.saveAnswersToSpecMd": "Sábháil {unsaved} freagra i spec.md",
  "specFiles.theFileAsItIs": "an comhad mar atá sé ar an diosca",
  "specFiles.checkTheFileAgain": "Seiceáil an comhad arís",
  "specFiles.tasksOnTheBoard":
    "{n, plural, one {# tasc} two {# thasc} few {# thasc} many {# dtasc} other {# tasc}}, {imported} ar an Board.",
  "specFiles.linesNotImported":
    "Níor iompórtáladh {n, plural, one {# líne: tosaíonn sí cosúil le tasc agus níorbh fhéidir í} two {# líne: tosaíonn siad cosúil le tasc agus níorbh fhéidir iad} few {# líne: tosaíonn siad cosúil le tasc agus níorbh fhéidir iad} many {# líne: tosaíonn siad cosúil le tasc agus níorbh fhéidir iad} other {# líne: tosaíonn siad cosúil le tasc agus níorbh fhéidir iad}} a léamh.",
  "specFiles.filesATaskForEach":
    "Cláraíonn sé Task do gach líne nach bhfuil ceann ag an Board di. Ní chláraíonn líne a bhfuil tic uirthi rud ar bith, agus ní thosaítear rud ar bith.",
  "specFiles.importTasksMd": "Iompórtáil tasks.md",
  "specFiles.writesXOnTheLines":
    "Scríobhann sé [x] ar línte tasks.md a bhfuil a Tasks Done ar an Board, agus ní athraíonn sé aon rud eile ann.",
  "specFiles.tickWhatIsDoneIn": "Cuir tic leis an méid atá déanta i tasks.md",
  "specFiles.readsGithubThroughYourGh":
    "Léann sé GitHub trí do gh agus taispeánann sé gach ceist a chláródh sé sula seoltar rud ar bith.",
  "specFiles.fileAsGithubIssues": "Cláraigh mar cheisteanna GitHub…",
  "specFiles.validation": "bailíochtú",
  "specFiles.stopsApproval": "stopann sé faomhadh",
  "specFiles.worthKnowing": "fiú fios a bheith agat air",
  "specFiles.openQuestions2": "ceisteanna oscailte",
  "specFiles.shownRaw": "taispeánta lom",
  "specFiles.tervinCouldNotSayWhich":
    "Níorbh fhéidir le Tervin a rá cén chuid den Spec iad na línte seo, mar sin tá sé á dtaispeáint mar atá siad scríofa seachas iad a fhágáil ar lár.",
  "specFiles.theFileAsItStands": "an comhad mar atá sé anseo",
  "specFiles.nothingHasBeenChangedSo":
    "Níor athraíodh rud ar bith, mar sin tá a bhfuil thuas sa chomhad cheana.",
  "specFiles.writes": "Scríobhann {path}",
  "specFiles.saveToTheFile": "Sábháil sa chomhad",
  "specFiles.saving": "Ag sábháil",
  "specFiles.approvesTheTextAboveBy":
    "Faomhann sé an téacs thuas, de réir a achoimre, agus ardaíonn sé gach Task atá cláraithe faoi cheana",
  "specFiles.approving": "Á fhaomhadh",
  "specFiles.approveThisSpec": "Faomh an Spec seo",
  "specFiles.readsTheFileAgainAnd":
    "Léann sé an comhad arís agus tuairiscíonn sé a aimsíonn an bailíochtú anois. Ní dhéanann Tervin faire air, mar sin ní thugtar faoi deara eagarthóireacht a dhéantar lasmuigh den fhuinneog seo go mbrúnn tú é seo.",
  "specFiles.tasks2": "tasks {n}",
  "specFiles.thisSpecWasApprovedAnd":
    "Faomhadh an Spec seo, agus athraíodh an comhad ó shin. Ní hé an téacs atá thuas an ceann a d'fhaomh aon duine.",
  "specFiles.proposedTasks": "tasks molta",
  "specFiles.noCriteriaYet": "{name} · gan chritéir fós",
  "specFiles.roleIsSetOnThe": "socraítear an Role ar an gcárta · gan chritéir fós",
  "specFiles.roleFor": "Role do \"{title}\"",
  "specFiles.noRole": "Gan Role",
  "specFiles.roles": "Roles",
  "specFiles.thisPlanHasAlreadyBeen":
    "Cláraíodh an plean seo cheana. Tá a Tasks ar an Board, agus ní chláródh faomhadh arís rud ar bith.",
  "specFiles.filesEveryStepOfThe": "Cláraíonn sé gach céim den phlean thíos mar Task faoin Spec seo",
  "specFiles.planFiled": "Plean cláraithe",
  "specFiles.filing": "Á chlárú",
  "specFiles.approveTaskList": "Faomh liosta na Task",
  "specFiles.theCardsThemselvesAreOn": "Tá na cártaí féin ar an Board.",
  "specFiles.noTasksAreFiledUnder":
    "Níl Tasks cláraithe faoin Spec seo. Cláraíonn faomhadh an phlean thíos iad: réidh do ghníomhaire faoi Spec faofa, sa Riaráiste faoi cheann nár fhaomh aon duine.",
  "specFiles.noTasksAreFiledUnder2":
    "Níl Tasks cláraithe faoin Spec seo. Is é faomhadh plean molta a chláraíonn iad, agus níor mhol aon Thread ar an scáileán ceann.",
  "specFiles.decidedOn": "cinneadh déanta ar {slug}",
  "specFiles.answeredHereAtStillOpen":
    "Freagartha anseo ag {at}: {answer}. Fós oscailte; scríobhann Sábháil i Clarifications i spec.md é.",
  "specFiles.resolved": "Réitithe: {resolution}",
  "specFiles.thisQuestionIsInThe":
    "Tá an cheist seo sa chomhad níos mó ná uair amháin. Athraigh focail cheann amháin sa chomhad, ansin freagair í.",
  "specFiles.resolutionFor": "Réiteach do: {text}",
  "specFiles.howThisWasSettled": "Conas a socraíodh é seo",
  "specFiles.aResolutionCannotBeBlank":
    "Ní féidir le réiteach a bheith bán. Fág an cheist oscailte seachas í a fhreagairt le neamhní.",
  "specFiles.somethingElseOnThisSpec": "Tá rud éigin eile ar an Spec seo fós ag rith.",
  "specFiles.recordsTheAnswerInThe":
    "Taifeadann sé an freagra ar an Board. Ní scríobhtar an comhad ach le Sábháil.",
  "specFiles.resolve": "Réitigh",
  "specs.theRolesToolsRefusedIt": "dhiúltaigh uirlisí an ról {role} dó",
  "specs.tervinRulesStoppedIt": "stop Tervin Rules é",
  "specs.refusalNotConfirmed":
    "Chuir Tervin diúltú ar aghaidh; ní dheimhníonn rud ar bith gur stop sé aon rud",
  "specs.aStandingTervinRuleStopped": "stop riail sheasta de chuid Tervin é, gan aon duine a fhiafraí",
  "specs.theRuntimeStoppedItTervin": "stop an runtime é; ní dhearna Tervin ach breathnú",
  "specs.whoStoppedItWasNot": "níor taifeadadh cé a stop é",
  "specs.planFile": "Comhad plean: {path}",
  "specs.specs": "specs",
  "specs.noThreadSelected": "Níl Thread roghnaithe.",
  "specs.theSurfaceSwitcherAbove": "Athraitheoir na ndromchlaí thuas",
  "specs.opensAgentsWhereAThread":
    "osclaíonn sé Gníomhairí, áit a dtosaíonn Thread agus a bhfeictear a phlean anseo.",
  "specs.thisThreadHasNotProposed": "Níor mhol an Thread seo plean.",
  "specs.thisRuntimeSupportsPlanMode":
    "Tacaíonn an runtime seo leis an mód plean, ach ní mholann plean ach Thread",
  "specs.started": "a thosaítear",
  "specs.inItProposesAPlan": "ann.",
  "specs.newThreadOnTheAgents": "Thread nua ar dhromchla na nGníomhairí",
  "specs.startsOneSet": "tosaíonn sé ceann; socraigh",
  "specs.startMode": "Mód tosaithe: {label}",
  "specs.inTheComposerBeforeSending": "sa bhosca teachtaireachta sula seolann tú é.",
  "specs.startsAThreadThatCan": "tosaíonn sé Thread ar féidir leis ceann a mholadh go díreach; socraigh",
  "specs.thisRuntimeDoesNotReport": "Ní thuairiscíonn an runtime seo pleananna",
  "specs.refused": "diúltaithe",
  "specs.aRefusalTravelsInThe":
    "Taistealaíonn diúltú sa mhionteagasc má bhogtar an obair seo go runtime eile.",
  "specs.theAgentWasToldAnd":
    "Cuireadh an gníomhaire ar an eolas, agus taistealaíonn diúltú sa mhionteagasc má bhogtar an obair seo go runtime eile.",
  "specs.specsAreTheFilesUnder":
    "Is iad na Specs na comhaid faoi .tervin/specs sa tionscadal seo, agus cinn spec-kit faoi specs",
  "specs.tervinReadsThemAndWrites":
    "Léann Tervin iad agus ní scríobhann sé ceann ach amháin nuair a bhrúnn tú Sábháil",
  "specs.itsOwnCopyOfThe": "{branch} · a chóip féin den stór; níl d'obair gan tiomnú ann",
  "specs.itEditsTheFilesThere": "{path}; cuireann sé na comhaid ansin in eagar go díreach",
  "specs.whereItsEditsLandWas": "níor taifeadadh cá dtuirlingíonn a chuid eagarthóireachtaí don Thread seo",
  "specs.specs2": "Specs",
  "specs.noRequirementInThisFile":
    "Níl id ag aon riachtanas sa chomhad seo. Scríobh `R1:` roimh riachtanas agus `(for: R1)` ar an gcritéar a chruthaíonn é.",
  "specs.noTestNamed":
    "Ní ainmníonn aon chritéar anseo tástáil. Scríobh `(test: <filePath>::<name>)` ar cheann acu, agus is féidir le Warden freagra a thabhairt air.",
  "specs.noCriterion": "gan chritéar",
  "specs.task": "Task {taskKeys}",
  "specs.noTask": "gan Task",
  "specs.notWritten": "gan scríobh",
  "specs.open": "Oscail",
  "specs.saved": "Sábháladh {path}",
  "specs.noSpecIsSelected": "Níl Spec roghnaithe.",
  "specs.theBoxHoldsAnEdit":
    "Tá eagarthóireacht sa bhosca nár shábháil aon duine. Ainmníonn Faomh an téacs ar an diosca, mar sin sábháil ar dtús í nó cuir an bosca ar ais.",
  "specs.thisSpecsFileCouldNot":
    "Níorbh fhéidir comhad an Spec seo a léamh, mar sin níl téacs ar bith le faomhadh.",
  "specs.approvedOneTaskUnderThis": "Faofa. Tá Task amháin faoin Spec seo réidh do ghníomhaire anois.",
  "specs.approvedTasksUnderThisSpec": "Faofa. Tá {promoted} Task faoin Spec seo réidh do ghníomhaire anois.",
  "specs.readyForAnAgent": "réidh do ghníomhaire",
  "specs.inBacklogUntilThisSpec": "sa Riaráiste go bhfaomhtar an Spec seo",
  "specs.thisPlanWasAlreadyFiled":
    "Cláraíodh an plean seo cheana. Tá a Tasks ar an Board. Níor cuireadh i bhfeidhm na Roles a roghnaíodh ar na rónna seo; athraigh na Roles ar an Board.",
  "specs.thisPlanWasAlreadyFiled2": "Cláraíodh an plean seo cheana. Tá a Tasks ar an Board.",
  "specs.oneTaskFiledUnderThis": "Cláraíodh Task amháin faoin Spec seo, {where}.",
  "specs.tasksFiledUnderThisSpec": "Cláraíodh {n} Task faoin Spec seo, {where}.",
  "specs.filedTasks": "Cláraíodh {created} Task.",
  "specs.alreadyOnTheBoard": "{already} ar an Board cheana.",
  "specs.ofThemChangedInThe":
    "D'athraigh {changed} díobh sa chomhad ó shin, agus fágadh mar a iompórtáladh iad.",
  "specs.alreadyTickedInTheFile": "{doneInFile} le tic cheana sa chomhad.",
  "specs.linesNotImported":
    "Níor iompórtáladh {n, plural, one {# líne} two {# líne} few {# líne} many {# líne} other {# líne}}.",
  "specs.linesTicked":
    "Cuireadh tic le {n, plural, one {# líne} two {# líne} few {# líne} many {# líne} other {# líne}} i tasks.md.",
  "specs.answersSaved":
    "Sábháladh {n, plural, one {# fhreagra} two {# fhreagra} few {# fhreagra} many {# bhfreagra} other {# freagra}} isteach i spec.md.",
  "specs.answeredHereAndOpenUntil": "Freagartha anseo, agus oscailte go scríobhann Sábháil i spec.md é.",
  "specs.questionResolved": "Ceist réitithe.",
  "specs.noReasonWasGiven": "níor tugadh cúis",
  "specs.theSpecCouldNotBe": "{did} Níorbh fhéidir an Spec a léamh arís: {why}",
  "specs.nothingIsOpen": "{did} Níl rud ar bith oscailte.",
  "specs.stillOpen": "{did} {open} fós oscailte.",
  "specs.decidedHereAt": "Cinneadh anseo ag {at}: {answer}",
  "specs.askedByTheAgent": "curtha ag an ngníomhaire agus é ag obair",
  "specs.recordedByOrbitAs": "taifeadta ag orbit mar {foreignId}",
  "specs.on": "ar {taskKey}",
  "specs.unblocks": "díbhlocálann sé {unblocks}",
  "specs.theFileNoLongerAsks": "ní fhiafraíonn an comhad a thuilleadh é",
  "composer.turnInFlight": "babhta ar bun",
  "defaultAgentChip.sensitiveProfile": "próifíl íogair",
  "defaultAgentChip.ordinaryProfile": "gnáthphróifíl",
  "defaultAgentChip.defaultAgentAndModelFor": "Gníomhaire agus samhail réamhshocraithe do lainseáil nua",
  "defaultAgentChip.noModelIsDrawnBy":
    "{title}\nNí tharraingítear samhail, de réir dhearbhú an oiriúnaitheora: {refused}",
  "defaultAgentChip.noAgentProfile": "Gan phróifíl ghníomhaire",
  "defaultAgentChip.duplicateId": "id dúblach",
  "defaultAgentChip.selected": "roghnaithe",
  "defaultAgentChip.manage": "Bainistigh",
  "dock.noAgentsRunning": "Níl gníomhairí ag rith.",
  "dock.newThreadInTheCommand": "Thread nua i bpailéad na n-orduithe",
  "dock.startsOne": "tosaíonn sé ceann.",
  "readouts.theModelThisSessionReports": "An tsamhail a thuairiscíonn an seisiún seo a úsáid: {model}",
  "readouts.reportedByThisSession": "Tuairiscithe ag an seisiún seo:\n{breakdown}",
  "readouts.tokens": "{tokens} token",
  "readouts.backgroundTasks": "{n} tasc cúlra",
  "readouts.notInstalled": "{name} gan suiteáil",
  "readouts.versionUnknown": "leagan {name} anaithnid",
  "readouts.tervinsInterfaceDoesNotRecognise":
    "Ní aithníonn comhéadan Tervin an méid a dúirt an t-óstach faoi `{name}`, mar sin ní féidir leis leagan a thuairisciú. Sheol an t-óstach: {jSON}",
  "readouts.tervinCouldNotAskThis":
    "Níorbh fhéidir le Tervin a fhiafraí den mheaisín seo cé na leaganacha atá suiteáilte: {reason}",
  "readouts.tervinCouldNotAskThis2":
    "Níorbh fhéidir le Tervin an t-ualach a fhiafraí den mheaisín seo: {reason}",
  "readouts.atLeast": "ar a laghad",
  "readouts.tervinOf": "{label} {machine}, Tervin {share}{mine} de {machine2}",
  "readouts.ofThisMachinesProcessorsAre": "Tá {machine} de phróiseálaithe an mheaisín seo in úsáid.",
  "readouts.ofThisMachinesMemoryIs":
    "Tá {machine} de chuimhne an mheaisín seo in úsáid: gníomhach, sreangaithe agus comhbhrúite.",
  "readouts.shareOfProcessors":
    "Is é {mine} den {machine} sin {n, plural, one {an # phróiseas} two {an # phróiseas} few {na # phróiseas} many {na # bpróiseas} other {na # próiseas}} a thosaigh Tervin: pánaí na fuinneoige seo agus cibé rud atá ag rith iontu. Níl fuinneog Tervin féin ina measc.",
  "readouts.shareOfMemory":
    "Is é {mine} den {machine} sin an chuimhne chónaithe atá ag {n, plural, one {an # phróiseas} two {an # phróiseas} few {na # phróiseas} many {na # bpróiseas} other {na # próiseas}} a thosaigh Tervin. Comhaireann cuimhne chónaithe leathanach i ngach próiseas a bhfuil sé mapáilte aige, mar sin comhairtear níos mó ná uair amháin a roinneann na próisis sin.",
  "readouts.nothingTervinStartedIsRunning":
    "Níl rud ar bith a thosaigh Tervin ag rith, mar sin ní le Tervin aon chuid den fhigiúr seo.",
  "readouts.theContextInspector": "An t-iniúchóir comhthéacs",
  "readouts.hideInspector": "folaigh an t-iniúchóir",
  "readouts.showInspector": "taispeáin an t-iniúchóir",
  "terminal.noPanesOpen": "Níl pánaí oscailte.",
  "terminal.newTabInTheCommand": "Cluaisín nua i bpailéad na n-orduithe",
  "terminal.opensOne": "osclaíonn sé ceann.",
  "threadsColumn.clear": "Glan",
  "threadsColumn.readingTheThreadsThisProject": "Ag léamh na Thread a rith an tionscadal seo.",
  "threadsColumn.theThreadsThisProjectHas":
    "Níorbh fhéidir na Thread a rith an tionscadal seo a léamh, mar sin ní comhaireamh ar bith díobh an liosta folamh seo.",
  "threadsColumn.noAgentThreadsYet": "Níl Thread gníomhaire ar bith fós.",
  "threadsColumn.noThreadMatches": "Ní mheaitseálann aon Thread {noMatchQuery}.",
  "threadsColumn.providerGated": "geataithe ag an soláthraí",
  "panefacts.projectDirectory": "Comhadlann an tionscadail",
  "panefacts.theModeThisSessionReports": "An mód a thuairiscíonn an seisiún seo.",
  "panefacts.detachedHead": "HEAD scoite.",
  "panefacts.noBranch": "gan bhrainse",
  "panefacts.onBranch": "Ar bhrainse {branch}.",
  "panefacts.aheadOfTheUpstream": "{ahead} chun tosaigh ar an upstream.",
  "panefacts.behindIt": "{behind} taobh thiar de.",
  "panefacts.aIsInProgress": "Tá {operationInProgress} ar siúl.",
  "panefacts.noDirectory": "Gan chomhadlann",
  "panefacts.theProjectRoot": "{where}\nFréamh an tionscadail.",
  "panefacts.outsideTheProjectRoot": "{where}\nLasmuigh d'fhréamh an tionscadail {root}.",
  "panefacts.insideTheProjectRoot": "{where}\nLaistigh d'fhréamh an tionscadail {root}.",
  "composer.typesThisAtTheFocused":
    "Clóscríobhann sé seo ag leid an phána faoi fhócas. Ní sheoltar aon Return leis; tá feidhm ag ceangail eochracha do bhlaoisce.",
  "terminal.hideThreads": "Folaigh na Thread",
  "terminal.showThreads": "Taispeáin na Thread",
  "terminal.hideTheDock": "Folaigh an duga",
  "terminal.showTheDock": "Taispeáin an duga",
  "threads.tokensReportedPerTurnPlotted":
    "Token a tuairiscíodh in aghaidh an bhabhta, breactha in aghaidh an ama a tháinig gach tuairisc. Tuairiscíonn runtime uair amháin in aghaidh an bhabhta, mar sin is iad seo gach léamh atá ann seachas sampla.",
  "threads.tokensReportedPerTurnOne":
    "Token a tuairiscíodh in aghaidh an bhabhta, pointe amháin in aghaidh an léimh. Níorbh fhéidir na hamanna a tháinig siad a léamh, mar sin is iad na léamha an spásáil seachas an clog.",
  "threads.observed": "{label} · breathnaithe",
  "threads.newThreadInTheCommand": "Thread nua i bpailéad na n-orduithe",
  "threads.startsOne": "tosaíonn sé ceann.",
  "threads.threadsInThisProject":
    "{n, plural, one {# Thread} two {# Thread} few {# Thread} many {# Thread} other {# Thread}} sa tionscadal seo",
  "threads.newThread": "Thread nua",
  "threads.clearsTheComposersSelectionSo":
    "Glanann sé roghnú an bhosca teachtaireachta ionas go dtosaíonn an chéad leid eile Thread.",
  "usage.usage": "Úsáid",
  "usage.noAgentInThisWindow": "Níor thuairiscigh aon ghníomhaire san fhuinneog seo token ná costas",
  "usage.newThreadInTheCommand": "Thread nua i bpailéad na n-orduithe",
  "usage.startsAThread": "tosaíonn sé Thread.",
  "usage.aRuntimeReportsUsageWhen":
    "Tuairiscíonn runtime úsáid nuair a chríochnaíonn babhta, agus ní dhéanann cuid acu é choíche.",
  "usage.theLedgerCouldNotBe": "Níorbh fhéidir an ledger a léamh",
  "usage.readTheLedgerAgain": "Léigh an ledger arís",
  "usage.noRunsAreRecordedIn": "Níl ritheanna taifeadta i ledger an mheaisín seo",
  "usage.newPaneInTheCommand": "Pána nua i bpailéad na n-orduithe",
  "usage.opensAShellItsFinished": "osclaíonn sé blaosc; is ritheanna iad a horduithe críochnaithe.",
  "blockHeader.beganBeforeTheScrollback": "thosaigh sé roimh an scrollback",
  "blockHeader.beganBeforeTheScrollbackThe": "thosaigh sé roimh an scrollback; tá an ró deireanach anseo",
  "blockHeader.beganBeforeTheScrollbackThe2":
    "thosaigh sé roimh an scrollback; tá na {rows} ró deireanacha anseo",
  "blockHeader.rowFillDroppedAtThe": "líonadh na rónna scortha ag teorainn na fuinneoige",
  "blockHeader.rowFillStopsAtOf": "stopann líonadh na rónna ag {filled} as {rows} ró",
  "blockcards.tervinReceivedThisLineAt":
    "Fuair Tervin an líne seo ag {text}. Is é sin an t-am a shroich sí an fhuinneog seo, ní an t-am a scríobh an clár í.",
  "palette.kind.Waiting": "Ag feitheamh",
  "palette.kind.Surface": "Dromchla",
  "palette.kind.Tab": "Cluaisín",
  "palette.kind.Layout": "Leagan amach",
  "palette.kind.Arrangement": "Socrú",
  "palette.kind.Show": "Taispeáin",
  "palette.kind.Help": "Cabhair",
  "palette.kind.Task": "Task",
  "palette.kind.Workflow": "Sreabhadh oibre",
  "palette.kind.Notebook": "Leabhar nótaí",
  "palette.kind.Text": "Téacs",
  "palette.kind.Workspace": "Spás oibre",
  "palette.kind.Agents": "Gníomhairí",
  "palette.kind.Terminal profiles": "Próifílí teirminéil",
  "palette.kind.Panes": "Pánaí",
  "palette.kind.History": "Stair",
  "palette.kind.Alias": "Ailias",
  "palette.kind.Branch": "Brainse",
  "palette.kind.Commit": "Tiomantas",
  "palette.kind.Connection": "Nasc",
  "palette.kind.SSH host": "Óstach SSH",
  "palette.kind.Keyboard": "Méarchlár",
  "palette.kind.Folder": "Fillteán",
  "palette.kind.File": "Comhad",
  "providers.pill.Not tested": "Gan tástáil",
  "providers.pill.Connected": "Ceangailte",
  "providers.pill.Signed in": "Sínithe isteach",
  "providers.pill.Not reached": "Gan sroichint",
  "providers.pill.No key": "Gan eochair",
  "providers.pill.Partial": "Páirteach",
  "providers.pill.Nothing answering": "Níl rud ar bith ag freagairt",
  "board.itsSpec": "a Spec",
  "branchPull.pushThere": "Déan push ón gcóip den stór atá air.",
  "comments.failed":
    "{n, plural, one {trácht amháin} two {# thrácht} few {# thrácht} many {# dtrácht} other {# trácht}}",
  "settings.language": "Teanga",
  "settings.language.system.now": "Mar an gcéanna leis an Mac seo, anois {name}",
  "settings.language.why":
    "Athraíonn láithreach; coinníonn a ndúradh cheana a theanga. An rud a deir clár nó gníomhaire, fanann sé mar a dúirt siad é. Fanann i mBéarla earráidí agus fógraí a thagann ó inneall Tervin féin, fógraí macOS agus an barra roghchláir.",
  "settings.language.failed":
    "Níorbh fhéidir an teanga a lódáil, mar sin choinnigh an comhéadan an ceann a bhí aige. {reason}",
  "originals.unread": "Aistriúchán meaisín, gan léamh ag cainteoir fós.",
  "originals.show": "Taispeáin an Béarla",
  "originals.hide": "Folaigh an Béarla",
  "originals.label": "An Béarla ar a ndeirtear anseo",
  "app.replaceWith": "Cuir “{name}” in ionad “{title}”?",
  "app.closeTitle": "Dún “{title}”?",
  "app.finishedStatus": "Críochnaithe ({status}): {command}",
  "app.aProgramOwnsTheGrid": "tá an ghreille ag clár: gan taifeadadh",
  "app.unsavedMark": "gan sábháil",
  "files.readingTervin": "Ag léamh .tervin/…",
  "notebook.prose": "Prós · markdown",
  "blocks.progress.error": "earráid",
  "blocks.progress.paused": "ar sos",
  "blocks.progress.working": "ag obair",
  "palette.hint.split": "scoilt",
  "palette.hint.current": "reatha",
  "searchOverlay.match": "meaitseáil{inPart}",
  "searchOverlay.in1Command": "i 1 ordú",
  "keymap.sendText": "Seol “{text}”",
  "runrecord.succeeded": "D'éirigh leis · {took}",
  "runrecord.denied": "Diúltaithe{where} · {took}",
  "runrecord.failed": "Theip{where} · {took}",
  "runrecord.interrupted": "Idirbhriste{where} · {took}",
  "runrecord.cancelled": "Curtha ar ceal{where} · {took}",
  "runrecord.undecided": "Gan chinneadh{where} · {took}",
  "layouts.isAbsolute": "is conair iomlán í, mar sin osclaíonn an pána seo ag {place},",
  "store.keptIn":
    "Coinníonn {n, plural, one {Thread} two {Thread} few {Thread} many {Thread} other {Thread}} atá ag rith cheana i {where} an chomhadlann sin",
  "store.keptStartedIn":
    "{n, plural, one {Coinníonn Thread atá ag rith cheana an chomhadlann inar thosaigh sé} two {Coinníonn Thread atá ag rith cheana na comhadlanna inar thosaigh siad} few {Coinníonn Thread atá ag rith cheana na comhadlanna inar thosaigh siad} many {Coinníonn Thread atá ag rith cheana na comhadlanna inar thosaigh siad} other {Coinníonn Thread atá ag rith cheana na comhadlanna inar thosaigh siad}}",
  "tmuxtabs.notReportedYet":
    "Ní ghabhtar orduithe anseo mar Blocks: tagann bearta an phána seo trí mhód rialaithe tmux, agus níor thuairiscigh blaosc ar bith ann do Tervin fós.",
  "tmuxtabs.notBracketed":
    "Ní ghabhtar orduithe anseo mar Blocks: tagann bearta an phána seo trí mhód rialaithe tmux, nach gcuireann Tervin lúibíní air.",
  "triggers.named": "Truicear “{name}”",
  "triggers.matched": "Mheaitseáil truicear “{name}”: {line}",
  "templates.worktreeTab": "Cluaisín nua i worktree Git",
  "terminal.filterDidNotStart": "níor thosaigh snáithe an chuardaigh",
  "board.offBoard":
    "{n, plural, one {Tá stádas ag cárta amháin} two {Tá stádas ag # chárta} few {Tá stádas ag # chárta} many {Tá stádas ag # gcárta} other {Tá stádas ag # cárta}} nach eol don Board seo ({statuses}) agus {n, plural, one {ní tharraingítear é} two {ní tharraingítear iad} few {ní tharraingítear iad} many {ní tharraingítear iad} other {ní tharraingítear iad}} i gcolún ar bith.",
  "commit.goes":
    "{n, plural, one {Téann # tiomantas} two {Téann # thiomantas} few {Téann # thiomantas} many {Téann # dtiomantas} other {Téann # tiomantas}}.",
  "findings.verifiedByYou": "Fíoraithe agatsa",
  "findings.verifiedBy": "Fíoraithe ag {name}",
  "agents.fromEnvironment": "ón timpeallacht",
  "agents.addedNote": "Curtha leis. {note}",
  "keyboard.removeAllStored":
    "Bain gach ceann de na {n} {n, plural, one {athrú} two {athrú} few {athrú} many {n-athrú} other {athrú}} stóráilte agus téigh ar ais go réamhshocruithe Tervin? Ní chuireann rud ar bith ar ais iad ar fad in éineacht; cuireann Stair na n-athruithe, faoi Casta, ar ais ceann ar cheann iad.",
  "keyboard.nStored":
    "{n, plural, one {# athrú stóráilte} two {# athrú stóráilte} few {# athrú stóráilte} many {# n-athrú stóráilte} other {# athrú stóráilte}}.",
  "issuesSheet.filed1": "Cláraíodh 1 cheist",
  "pullRequest.state.open": "oscailte",
  "pullRequest.state.closed": "dúnta",
  "pullRequest.state.merged": "cumaiscthe",
  "specs.filed1": "Cláraíodh 1 Task.",
  "settings.tabBar.top": "barr",
  "settings.tabBar.bottom": "bun",
  "settings.tabBar.left": "ar chlé",
  "settings.tabBar.right": "ar dheis",
};

export const READ: LanguageFile["READ"] = {};
