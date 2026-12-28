// Written by scripts/languages.mjs. The words may be edited by hand; ui/src/lib/languages/README.md says how.
import type { LanguageFile } from "../language";

export const LINES: LanguageFile["LINES"] = {
  "app.rail.label": "Κατάσταση του χώρου εργασίας",
  "app.resize.label": "Αλλαγή πλάτους στηλών",
  "app.profile.label": "Προφίλ agent",
  "app.profile.default": "Τα νέα Thread χρησιμοποιούν αυτό το προφίλ",
  "app.tabClose.label": "Επιβεβαίωση κλεισίματος καρτέλας",
  "app.tabClose.running":
    "{n, plural, one {Μία εντολή ξεκίνησε σε αυτήν την καρτέλα και δεν έχει τελειώσει:} other {# εντολές ξεκίνησαν σε αυτήν την καρτέλα και δεν έχουν τελειώσει:}}",
  "app.tabClose.conversation":
    "{n, plural, one {Ένα πλαίσιο εδώ δείχνει μια συζήτηση.} other {# πλαίσια εδώ δείχνουν μια συζήτηση.}} Το κλείσιμο ενός δεν σταματά κανέναν agent και δεν αφαιρεί κανένα Thread.",
  "app.tabClose.endsInTmux":
    "Το tmux τερματίζει ό,τι εκτελείται μέσα του. Για να μείνει σε εκτέλεση, αποσυνδέστε αντ’ αυτού τη συνεδρία στις Συνδέσεις.",
  "tmux.new": "Νέα συνεδρία",
  "tmux.new.name": "Όνομα νέας συνεδρίας tmux",
  "tmux.new.placeholder": "Όνομα, ή αφήστε το κενό",
  "tmux.new.why":
    "Ξεκινά μια συνεδρία tmux σε αυτόν τον Mac, στον φάκελο του πλαισίου που χρησιμοποιείται, και την ανοίγει ως καρτέλες. Συνεχίζει να εκτελείται όταν κλείσει το Tervin.",
  "tmux.host": "Συνεδρίες tmux στο {host}",
  "tmux.host.button": "tmux",
  "tmux.host.button.why": "Λίστα των συνεδριών tmux σε αυτόν τον host, για να ανοίξετε μία ως καρτέλες.",
  "tmux.host.why":
    "Εκτελεί το tmux list-sessions στο {host} μέσω ssh, μία φορά σε κάθε πάτημα. Δεν ξεκινά τίποτα εκεί. Σε μια συνεδρία που ανοίγετε, εκείνο το tmux κρατά για λίγο ό,τι πληκτρολογείτε στο αρχείο καταγραφής μηνυμάτων του, ακόμη και έναν κωδικό πρόσβασης.",
  "tmux.host.ask": "Ερώτηση στο {host}",
  "tmux.host.asking": "Ερώτηση…",
  "tmux.host.none": "Το tmux στο {host} δεν έχει συνεδρίες.",
  "tmux.host.windows": "παράθυρα: {n}",
  "tmux.host.attached": "προσαρτημένη",
  "tmux.host.ours": "Τη διατηρεί το Tervin: ανοίξτε την από την κάρτα του Task ή από τη γραμμή του shell",
  "tmux.host.live": "{session} στο {host}, άνοιγμα ως καρτέλες",
  "tmux.host.lost": "Προσαρτήστε ξανά από τις Συνδέσεις, με το κουμπί tmux δίπλα στον host.",
  "tmux.notTyped":
    "Το Tervin δεν μπορεί να επιβεβαιώσει ότι έφτασε αυτό που πληκτρολογήσατε σε κρυφή ερώτηση στο {session}: {reason}. Δεν στάλθηκε ξανά, και ό,τι πληκτρολογήσατε αμέσως μετά δεν στάλθηκε. Πατήστε Control-U για να καθαρίσετε τη γραμμή και πληκτρολογήστε το ξανά.",
  "tmux.ended":
    "Το Tervin δεν τερμάτισε τίποτα στη συνεδρία. Αν το tmux την εκτελεί ακόμη, προσαρτήστε ξανά από τις Συνδέσεις.",
  "place.tab": "καρτέλα {tab}, πλαίσιο {pane}",
  "place.tabAlone": "καρτέλα {tab}",
  "place.float": "αιωρούμενο πλαίσιο {pane} πάνω από την καρτέλα {tab}",
  "place.dock.left": "πλαίσιο {pane} αγκυρωμένο αριστερά",
  "place.dock.right": "πλαίσιο {pane} αγκυρωμένο δεξιά",
  "place.dock.bottom": "πλαίσιο {pane} αγκυρωμένο κάτω",
  "place.inSpace": "{place}, στον χώρο «{space}»",
  "space.strip": "Χώροι",
  "space.named": "Χώρος {n}",
  "space.rename": "Όνομα αυτού του χώρου",
  "space.waiting": "{n} σε αναμονή",
  "space.help":
    "Διπλό κλικ για μετονομασία. Αφήστε εδώ μια καρτέλα για να τη μετακινήσετε σε αυτόν τον χώρο.",
  "innerTabs.label": "Καρτέλες σε αυτόν τον διαχωρισμό",
  "innerTabs.columns": "Στήλες",
  "innerTabs.new": "Νέα καρτέλα σε αυτόν τον διαχωρισμό",
  "innerTabs.toWaiting": "Μετάβαση σε πλαίσιο εδώ που σας περιμένει",
  "innerTabs.none": "Αυτό το πλαίσιο δεν έχει καρτέλες δίπλα του στον διαχωρισμό του.",
  "innerTabs.noNeighbour": "Δεν υπάρχει άλλος διαχωρισμός σε αυτήν την καρτέλα για να ενωθεί.",
  "space.none": "Υπάρχει ένας χώρος. Ο «Νέος χώρος» δημιουργεί κι άλλον.",
  "space.taken": "Υπάρχει ήδη χώρος με το όνομα «{name}».",
  "space.tmux":
    "Το tmux διατάσσει αυτήν την καρτέλα, οπότε ένα πλαίσιο δεν μπορεί να φύγει από αυτήν. Μετακινήστε όλη την καρτέλα στον χώρο.",
  "aside.float": "Αιωρούμενα",
  "aside.dock": "Αγκυρωμένα",
  "aside.bar":
    "Σύρετε για να το μετακινήσετε. Στην αριστερή, δεξιά ή κάτω άκρη αγκυρώνεται. Πάνω στο όνομα μιας καρτέλας μπαίνει στην καρτέλα.",
  "aside.toFloat": "Αιώρηση",
  "aside.toDock": "Αγκύρωση δεξιά",
  "aside.back": "Επιστροφή στην καρτέλα",
  "aside.resize": "Αλλαγή μεγέθους αυτού του πλαισίου",
  "aside.onlyPane":
    "Αυτό είναι το μόνο πλαίσιο της καρτέλας του, οπότε δεν θα έμενε τίποτα από κάτω. Διαχωρίστε πρώτα την καρτέλα, ή αγκυρώστε το πλαίσιο.",
  "aside.onlyTab":
    "Αυτή είναι η μόνη καρτέλα εδώ, οπότε δεν θα έμενε τίποτα δίπλα στο αγκυρωμένο πλαίσιο. Ανοίξτε άλλη καρτέλα ή διαχωρίστε πρώτα αυτήν.",
  "aside.noOther": "Κανένα πλαίσιο δεν αιωρείται ούτε είναι αγκυρωμένο εδώ.",
  "app.notice.ctlSpaceRefused":
    "{actor} ζήτησε {verb}, που θα άλλαζε τον χώρο που κοιτάτε. Δεν άλλαξε τίποτα.",
  "palette.space.go": "Μετάβαση στον χώρο: {name}",
  "palette.space.move": "Μετακίνηση καρτέλας στον χώρο: {name}",
  "palette.space.moveNew": "Μετακίνηση καρτέλας σε νέο χώρο",
  "palette.space.rename": "Μετονομασία αυτού του χώρου",
  "palette.space.prompt":
    "Ο χώρος παίρνει αυτό το όνομα. Το Return τον μετονομάζει, το Escape κλείνει χωρίς μετονομασία.",
  "palette.space.placeholder": "Νέο όνομα για αυτόν τον χώρο",
  "layout.nothingToUndo": "Δεν απομένει διαχωρισμός, μετακίνηση, αλλαγή μεγέθους ή κλείσιμο για αναίρεση.",
  "layout.nothingToRedo": "Δεν υπάρχει αλλαγή διάταξης για επανάληψη.",
  "layout.changedSince":
    "Τα πλαίσια άλλαξαν στο μεταξύ, οπότε δεν γίνεται μετάβαση σε εκείνη την αλλαγή διάταξης και απορρίφθηκε.",
  "layout.closeIsGone":
    "Αυτό το κλείσιμο δεν αναιρείται. Η διεργασία του έχει τερματιστεί, και ό,τι έδειχνε ένα κλειστό πλαίσιο διατηρείται για ένα λεπτό, για το τελευταίο που έκλεισε.",
  "tmux.arranges":
    "Το tmux διατάσσει αυτήν την καρτέλα, και το Tervin δεν έχει τρόπο να του το ζητήσει. Εδώ λειτουργούν ο διαχωρισμός, η εναλλαγή, το ζουμ, η αλλαγή μεγέθους, το κλείσιμο και η μετακίνηση σε άλλη καρτέλα της συνεδρίας.",
  "tmux.held": "{size}, το όρισε το tmux",
  "tmux.held.why":
    "Το tmux κρατά αυτό το παράθυρο στο {size}, επειδή το δείχνει άλλος client ή το λέει η επιλογή window-size. Το Tervin το σχεδιάζει σε αυτό το μέγεθος και δεν το μικραίνει για κανέναν άλλον. Γεμίζει ξανά την καρτέλα μόλις το επιτρέψει το tmux.",
  "tmux.held.divider":
    "Δεν άλλαξε κανένα μέγεθος. Το tmux κρατά αυτό το παράθυρο στο {size}, επειδή το δείχνει άλλος client ή το λέει η επιλογή window-size.",
  "tmux.shared": "κοινό μέγεθος",
  "tmux.shared.why":
    "Αυτό το παράθυρο το δείχνει και άλλος client, και το tmux δεν το μεγαλώνει εκεί περισσότερο από όσο σχεδιάζεται εδώ. Αποσυνδέστε τη συνεδρία εδώ για να το αφήσετε.",
  "tmux.unobserved":
    "Το tmux εκτελεί αυτό το πλαίσιο, και ό,τι άλλο είναι προσαρτημένο σε αυτό μπορεί να ξεκινήσει εκεί μια εντολή.",
  "app.tabClose.ends":
    "Το κλείσιμο της καρτέλας τερματίζει τα shell της. Ένα shell που κρατά το tmux δεν τερματίζεται έτσι.",
  "app.tabRename.help":
    "Return για μετονομασία, Escape για ακύρωση. Με κενό όνομα ακολουθεί ξανά τον τίτλο του ίδιου του πλαισίου.",
  "app.tabGroup.help":
    "Return για να μπει η καρτέλα σε αυτήν την ομάδα, Escape για ακύρωση. Με κενό όνομα βγαίνει από την ομάδα της.",
  "app.tabTitle.typed":
    "Αυτό το όνομα πληκτρολογήθηκε, οπότε κανένα πρόγραμμα στην καρτέλα δεν μπορεί να το αλλάξει.",
  "app.tabPicked": "Επιλεγμένη",
  "app.tabPinned": "Καρφιτσωμένη",
  "app.tabMuted": "σε σίγαση",
  "app.tabMuted.some": "μερική σίγαση",
  "app.tabMuted.tab":
    "Αυτή η καρτέλα είναι σε σίγαση: χωρίς banner του macOS, ήχο ή αναπήδηση εικονιδίου. Ό,τι σας περιμένει εξακολουθεί να εμφανίζεται.",
  "app.tabMuted.project":
    "Το έργο της είναι σε σίγαση: χωρίς banner του macOS, ήχο ή αναπήδηση εικονιδίου. Ό,τι σας περιμένει εξακολουθεί να εμφανίζεται.",
  "app.tabMuted.some.why":
    "Ένα πλαίσιο εδώ ανήκει σε έργο σε σίγαση: χωρίς banner του macOS, ήχο ή αναπήδηση εικονιδίου από αυτό.",
  "app.folderColour": "Χρώμα φακέλου: {colour} ({folder})",
  "app.notice.tabPulls": "Ο διακόπτης δεν αποθηκεύτηκε, οπότε μένει όπως ήταν: {reason}",
  "app.notice.folderColour": "Το χρώμα του φακέλου δεν αποθηκεύτηκε, οπότε δεν άλλαξε τίποτα: {reason}",
  "app.tabClose.confirm": "{n, plural, one {Κλείσιμο καρτέλας} other {Κλείσιμο # καρτελών}}",
  "app.tabClose.unobserved":
    "Δεν παρατηρήθηκε αν κάτι εκτελείται ακόμη σε {n, plural, one {αυτήν την καρτέλα} other {αυτές τις καρτέλες}}.",
  "sideTab.search": "Αναζήτηση καρτελών",
  "sideTab.shown": "{shown} από {n} καρτέλες",
  "sideTab.hiddenWaiting":
    "{n, plural, one {# καρτέλα που δεν φαίνεται σας θέλει} other {# καρτέλες που δεν φαίνονται σας θέλουν}}",
  "sideTab.old": "παλιό",
  "sideTab.old.why": "Διαβάστηκε στις {time}, και όχι από τότε: {reason}",
  "sideTab.readAt": "Διαβάστηκε στις {time}.",
  "sideTab.unread": "το git δεν διαβάστηκε",
  "sideTab.detached": "detached",
  "sideTab.noBranch": "χωρίς branch",
  "sideTab.clean": "χωρίς αλλαγές",
  "sideTab.files": "{n, plural, one {# αρχείο άλλαξε} other {# αρχεία άλλαξαν}}",
  "sideTab.lines": "{added} γραμμές προστέθηκαν, {removed} αφαιρέθηκαν",
  "sideTab.linesNotCounted": "Οι γραμμές δεν μετρήθηκαν.",
  "sideTab.moreAgents": "+{n} ακόμη",
  "sideTab.pull.open": "ανοιχτό",
  "sideTab.pull.draft": "πρόχειρο",
  "sideTab.pull.closed": "κλειστό",
  "sideTab.pull.merged": "συγχωνευμένο",
  "sideTab.pull.unread": "το pull request δεν διαβάστηκε",
  "sideTab.pull.old": "Δεν διαβάστηκε ξανά: {reason}",
  "settings.label.sideTabs": "Πλαϊνές καρτέλες",
  "settings.sideTab.folder": "Φάκελος",
  "settings.sideTab.branch": "Branch",
  "settings.sideTab.changes": "Γραμμές που άλλαξαν",
  "settings.sideTab.agent": "Agent",
  "settings.sideTab.pull": "Pull request",
  "settings.sideTab.pull.hint":
    "Αυτά εμφανίζονται όταν οι Καρτέλες είναι αριστερά ή δεξιά. Το Pull request ρωτά το github.com μέσω του δικού σας gh, με τα ονόματα του repository και του branch. Είναι ανενεργό μέχρι να το ενεργοποιήσετε.",
  "settings.changes.name.sideTabFolder": "Φάκελος στις πλαϊνές καρτέλες",
  "settings.changes.name.sideTabBranch": "Branch στις πλαϊνές καρτέλες",
  "settings.changes.name.sideTabChanges": "Γραμμές που άλλαξαν στις πλαϊνές καρτέλες",
  "settings.changes.name.sideTabAgent": "Agent στις πλαϊνές καρτέλες",
  "tabMenu.pin": "Καρφίτσωμα καρτέλας",
  "tabMenu.unpin": "Ξεκαρφίτσωμα καρτέλας",
  "tabMenu.pinSeveral": "Καρφίτσωμα {n} καρτελών",
  "tabMenu.unpinSeveral": "Ξεκαρφίτσωμα {n} καρτελών",
  "tabMenu.mute": "Σίγαση καρτέλας",
  "tabMenu.unmute": "Άρση σίγασης καρτέλας",
  "tabMenu.muteSeveral": "Σίγαση {n} καρτελών",
  "tabMenu.unmuteSeveral": "Άρση σίγασης {n} καρτελών",
  "tabMenu.groupSeveral": "Ομαδοποίηση {n} καρτελών…",
  "tabMenu.closeSeveral": "Κλείσιμο {n} καρτελών",
  "tabMenu.closeOthers": "Κλείσιμο των άλλων καρτελών",
  "tabMenu.folder": "Χρώμα για {folder}…",
  "tabMenu.folderColour": "{folder}: {colour}",
  "tabMenu.folderNone": "{folder}: χωρίς χρώμα",
  "settings.label.tabStripHidden": "Απόκρυψη της γραμμής καρτελών",
  "settings.tabStripHidden.hint":
    "Η πλαϊνή γραμμή λέει τότε πόσες καρτέλες υπάρχουν και ποιες σας θέλουν, και το μενού της τις εμφανίζει και επαναφέρει τη γραμμή καρτελών.",
  "settings.label.tabCloseSide": "Κουμπί κλεισίματος",
  "settings.tabCloseSide.left": "Αριστερά από το όνομα",
  "settings.tabCloseSide.right": "Δεξιά από το όνομα",
  "hiddenTabs.count": "{n, plural, one {# καρτέλα} other {# καρτέλες}}",
  "hiddenTabs.waiting": "{n} σας περιμένουν",
  "hiddenTabs.ended": "{n} ολοκληρώθηκαν ή τερματίστηκαν",
  "hiddenTabs.broadcast": "Η μετάδοση είναι ενεργή",
  "hiddenTabs.tab.waiting": "σας περιμένει",
  "hiddenTabs.tab.running": "εκτελείται μια εντολή",
  "hiddenTabs.tab.finished": "μια εντολή τελείωσε ({status})",
  "hiddenTabs.tab.ended": "ένα πλαίσιο τερματίστηκε",
  "hiddenTabs.tab.broadcast": "η μετάδοση φτάνει σε {panes}",
  "hiddenTabs.new": "Νέο terminal",
  "hiddenTabs.show": "Εμφάνιση της γραμμής καρτελών",
  "app.tabBroadcast": "μετάδοση",
  "app.tabBroadcast.why": "Ό,τι πληκτρολογείτε σε οποιοδήποτε πλαίσιο της μετάδοσης πηγαίνει και σε {panes}",
  "broadcast.addPane": "Μετάδοση και σε {pane} στο {at}, «{tab}»",
  "broadcast.addTab": "Μετάδοση και σε {at}, «{tab}»: {panes}",
  "broadcast.added.one":
    "{names} προστέθηκε στη μετάδοση: ό,τι πληκτρολογείτε σε οποιοδήποτε μέλος φτάνει και σε αυτό.",
  "broadcast.added.many":
    "{names} προστέθηκαν στη μετάδοση: ό,τι πληκτρολογείτε σε οποιοδήποτε μέλος φτάνει και σε αυτά.",
  "broadcast.leftOut.files":
    "{n, plural, one {1 πλαίσιο που δείχνει αρχείο έμεινε εκτός} other {# πλαίσια που δείχνουν αρχείο έμειναν εκτός}}: {names}.",
  "broadcast.leftOut.talks":
    "{n, plural, one {1 πλαίσιο που δείχνει συζήτηση έμεινε εκτός} other {# πλαίσια που δείχνουν συζήτηση έμειναν εκτός}}: {names}.",
  "broadcast.leftOut.pages":
    "{n, plural, one {1 πλαίσιο που δείχνει ιστοσελίδα έμεινε εκτός} other {# πλαίσια που δείχνουν ιστοσελίδα έμειναν εκτός}}: {names}.",
  "broadcast.leftOut.unseen":
    "{n, plural, one {1 πλαίσιο εκτός θέας έμεινε εκτός} other {# πλαίσια εκτός θέας έμειναν εκτός}}: {names}.",
  "broadcast.otherTabs": "Για ένα πλαίσιο σε άλλη καρτέλα, αναζητήστε στην παλέτα το «Μετάδοση και σε».",
  "settings.label.tabCycle": "Ctrl+Tab",
  "settings.tabCycle.recent": "Τελευταία χρήση",
  "settings.tabCycle.position": "Θέση",
  "settings.tabCycle.recent.why":
    "Πηγαίνει στην καρτέλα όπου ήσασταν πριν από αυτήν. Κρατήστε πατημένο το Ctrl για να πάτε πιο πίσω. Το Shift αντιστρέφει τη φορά.",
  "settings.tabCycle.position.why":
    "Πηγαίνει στην επόμενη καρτέλα της γραμμής. Το Shift αντιστρέφει τη φορά.",
  "app.tabBell": "Ένα πλαίσιο σε αυτήν την καρτέλα χτύπησε το καμπανάκι ή έστειλε ειδοποίηση",
  "app.tabThreadWaiting": "Ένα Thread σε αυτήν την καρτέλα σας περιμένει",
  "app.tabBellAndThread":
    "Ένα πλαίσιο σε αυτήν την καρτέλα χτύπησε το καμπανάκι ή έστειλε ειδοποίηση, και ένα Thread της σας περιμένει",
  "pane.waiting": "σας περιμένει",
  "app.tabProgramBlocked": "Ένα πρόγραμμα σε αυτήν την καρτέλα λέει ότι περιμένει είσοδο",
  "app.tabPassword": "Μια εντολή σε αυτήν την καρτέλα ζητά κωδικό πρόσβασης",
  "app.notice.passwordAsked": "Μια εντολή στο {at} ζητά κωδικό πρόσβασης.",
  "pane.programWaiting": "ένα πρόγραμμα εδώ λέει ότι περιμένει είσοδο",
  "pane.head.externalStatus": "αναφέρθηκε από {actor}: {text}",
  "farshell.offer": "Εμφάνιση των εντολών του ως καρτών",
  "farshell.title": "Εμφάνιση όσων εκτελεί το shell εδώ μέσα ως καρτών",
  "farshell.sends":
    "Το Tervin πληκτρολογεί αυτήν τη γραμμή, ολόκληρη όπως τη βλέπετε, και ένα Return στο εσωτερικό shell",
  "farshell.changes":
    "Αλλάζει εκείνο το shell μέχρι να τερματιστεί, και δεν δημιουργεί αρχείο εκεί. Λειτουργεί σε bash 5.1 ή νεότερο και σε zsh. Το δεύτερο μισό δεσμεύει εκεί ένα πλήκτρο, το οποίο το Tervin πατά μόνο όταν ανοίγετε συμπληρώσεις.",
  "farshell.history.bash": "Το bash λαμβάνει εντολή να βγάλει τη γραμμή από το ιστορικό του.",
  "farshell.history.zsh":
    "Το zsh κρατά τη γραμμή στο ιστορικό του, που μπορεί να την αποθηκεύσει στο αρχείο ιστορικού εκεί, εκτός αν έχει οριστεί το HIST_IGNORE_SPACE.",
  "farshell.history.unknown":
    "Το bash λαμβάνει εντολή να βγάλει τη γραμμή από το ιστορικό του. Το zsh την κρατά, και μπορεί να την αποθηκεύσει στο αρχείο ιστορικού εκεί, εκτός αν έχει οριστεί το HIST_IGNORE_SPACE.",
  "farshell.word":
    "Οι κάρτες δείχνουν τότε ό,τι αναφέρει εκείνο το shell. Το Tervin δεν μπορεί να το ελέγξει, και δεν εκτελεί βήματα εκεί.",
  "farshell.send": "Αποστολή αυτής της γραμμής",
  "farshell.again": "Δοκιμή ξανά",
  "farshell.close": "Κλείσιμο",
  "farshell.waiting": "Στάλθηκε. Αναμονή έως {n} δευτερόλεπτα για να απαντήσει το shell.",
  "farshell.seeing": "κάρτες από το εσωτερικό shell",
  "farshell.asking": "Ερώτηση στο shell μέσα στο `{command}`…",
  "farshell.completes":
    "Το shell μέσα στο `{command}` πρότεινε αυτά, στο μηχάνημά του. Το Tervin δεν μπορεί να τα ελέγξει. Η ερώτηση του έστειλε ένα πλήκτρο και δεν πληκτρολόγησε τίποτα.",
  "farshell.none": "Το shell μέσα στο `{command}` δεν πρότεινε τίποτα για αυτήν τη γραμμή.",
  "farshell.cut": "Υπάρχουν περισσότερα από όσα διαβάζει το Tervin, οπότε λείπουν ορισμένα.",
  "farshell.left":
    "{n, plural, one {# όνομα χρειάζεται εισαγωγικά και} other {# ονόματα χρειάζονται εισαγωγικά και}} δεν εμφανίζονται. Το Tab εκείνου του shell μπορεί να τα πληκτρολογήσει.",
  "farshell.reports":
    "Οι κάρτες σε αυτό το πλαίσιο είναι όσα αναφέρει το shell μέσα στο `{command}`. Το Tervin δεν μπορεί να το ελέγξει.",
  "pane.zoomed": "σε ζουμ, {n, plural, one {# άλλο πλαίσιο κρυμμένο} other {# άλλα πλαίσια κρυμμένα}}",
  "program.status.idle": "αδρανές",
  "program.status.working": "εργάζεται",
  "program.status.done": "έτοιμο",
  "program.status.blocked": "μπλοκαρισμένο",
  "program.status.error": "σφάλμα",
  "program.reportedBy": "αναφέρθηκε από το πρόγραμμα",
  "pane.agentPaused": "[=] σε παύση από το Tervin",
  "pane.agentPaused.title":
    "Κανείς δεν χρησιμοποίησε αυτόν τον agent για αρκετή ώρα, οπότε το Tervin τον έθεσε σε παύση. Συνεχίζει όταν κάνετε κλικ εδώ ή πληκτρολογήσετε.",
  "app.keyHints.hide": "Απόκρυψη των υποδείξεων πληκτρολογίου. Οι Ρυθμίσεις, στην Εμφάνιση, τις επαναφέρουν.",
  "board.view.tasks": "Task",
  "board.view.specs": "Spec",
  "board.view.label": "Τι δείχνει το Board",
  "board.handoff.tests": "Έτοιμη παράδοση: προς {role}, επειδή τα τεστ πέρασαν στο Block {block} στις {time}",
  "board.handoff.ended":
    "Έτοιμη παράδοση: προς {role}, επειδή ο τελευταίος γύρος του Thread του τελείωσε στις {time}",
  "board.handoff.launch": "Εκκίνηση παράδοσης",
  "launch.runsOn": "Εκτελείται σε {runtime} {version} στο {path}",
  "launch.handoff.title": "Παράδοση αυτού του Task",
  "launch.handoff.lanes":
    "Ένας agent αναλαμβάνει το Task. Με δύο ή περισσότερους, ο καθένας εργάζεται στο δικό του checkout από το ίδιο πακέτο, και επιλέγετε έναν στο Review.",
  "checks.title": "Έλεγχοι, ανάλογα με τη στοίβα",
  "checks.run": "Εκτέλεση του Ponytail",
  "checks.asking": "Ερώτηση στο Claude για τα plugin του",
  "checks.with": "Εκτέλεση του {name}",
  "checks.running":
    "Το {name} εκτελείται ως Thread σε αυτό το checkout. Τα ευρήματά του φτάνουν εδώ όταν τελειώσει.",
  "checks.notStarted": "Ο έλεγχος δεν ξεκίνησε: {reason}",
  "checks.empty": "Κανένα εύρημα ελέγχου δεν διατηρείται σε αυτό το σύνολο αλλαγών. Εκτελέστε έναν πιο πάνω.",
  "checks.sends":
    "Ξεκινά το Claude Code με το προφίλ {profile}, με τα ορίσματα και τον λογαριασμό εκείνου του προφίλ, και του στέλνει αυτό το μήνυμα. Αρχεία με αλλαγές σε αυτό: {count}. Είναι εκτέλεση agent επί πληρωμή.",
  "checks.held":
    "Στο {cwd}, ξεκινά χωρίς τα εργαλεία του ίδιου του Claude Code για επεξεργασία, εκτέλεση εντολής ή εκκίνηση άλλου agent. Μπορεί να διαβάζει αρχεία, και τα εργαλεία ενός MCP server δεν εξαιρούνται: το Tervin Rules αποφασίζει γι’ αυτά μόνο όσο το hook του είναι στη θέση του, κάτι που το λέει το Thread.",
  "checks.held.ponytail":
    "Το Ponytail βρέθηκε στη λίστα plugin που δίνει το `claude`, δεν αναζητήθηκε σε προφίλ με δικές του ρυθμίσεις.",
  "checks.held.tool":
    "Ο agent λαμβάνει οδηγία να καλέσει το {tool}, και εκείνος ο server μπορεί να στείλει το σύνολο αλλαγών αλλού. Το Tervin δεν το καλεί ούτε γνωρίζει αν το έχει αυτό το προφίλ. Ένα εύρημα διατηρείται μόνο όπου το Tervin είδε το εργαλείο να απαντά, και είναι η περιγραφή εκείνης της απάντησης από τον agent.",
  "checks.files": "Αρχεία που στέλνονται",
  "checks.send": "Εκτέλεση",
  "checks.cancel": "Ακύρωση",
  "clarify.ask": "Αποσαφήνιση αυτού του Spec",
  "clarify.reading": "Ανάγνωση όσων θα σταλούν στον agent",
  "clarify.sends": "Στέλνει το παρακάτω μήνυμα στο {profile}, μοντέλο {model}, και το ξεκινά.",
  "clarify.profile": "Προφίλ",
  "clarify.sent": "Μήνυμα που στέλνεται στον agent",
  "clarify.send": "Αποστολή και εκκίνηση",
  "clarify.cancel": "Ακύρωση",
  "clarify.starting": "Εκκίνηση του agent.",
  "clarify.started":
    "Το Clarify εκτελείται ως Thread. Οι ερωτήσεις του εμφανίζονται στη λειτουργία όταν τελειώσει.",
  "clarify.notStarted": "Το Clarify δεν ξεκίνησε: {reason}",
  "clarify.asked": "Ρωτήθηκε από ένα Clarify αυτής της λειτουργίας",
  "clarify.raw": "το υπόλοιπο της απάντησης του Clarify, όπως γράφτηκε",
  "judge.ask": "Ερώτηση σε κριτή",
  "judge.asking": "Ανάγνωση όσων θα σταλούν σε έναν κριτή",
  "judge.title": "Ερώτηση σε κριτή για τις λωρίδες",
  "judge.sends":
    "Ξεκινά το Claude Code με το προφίλ {profile}, μοντέλο {model}, με τον λογαριασμό και τις ρυθμίσεις του ίδιου του προφίλ και χωρίς τα πρόσθετα ορίσματά του, και του στέλνει το παρακάτω μήνυμα. Είναι εκτέλεση agent επί πληρωμή.",
  "judge.model.own": "αυτό που χρησιμοποιεί το προφίλ από μόνο του",
  "judge.held":
    "Δεν παίρνει εργαλεία: το Tervin δεν του προσφέρει κανένα και αρνείται κάθε κλήση που κάνει. Ξεκινά σε άδειο φάκελο, όχι σε αυτό το έργο ούτε σε λωρίδα.",
  "judge.beside":
    "Το Claude Code προσθέτει το δικό του system prompt, και ό,τι προσθέτουν οι ρυθμίσεις σας για αυτό: το CLAUDE.md σε επίπεδο χρήστη και την έξοδο των hook σας. Το Tervin δεν τα διαβάζει και δεν τα δείχνει εδώ.",
  "judge.opinion": "Η απάντησή του είναι γνώμη. Δεν διαλέγει λωρίδα και δεν καταγράφει ετυμηγορία.",
  "judge.profile": "Προφίλ του κριτή",
  "judge.lanes": "Λωρίδες που στέλνονται",
  "judge.lane.files":
    "Λωρίδα {letter} στο {tip}: {n, plural, one {# αρχείο σε commit} other {# αρχεία σε commit}}, {files}",
  "judge.lane.out": "Λωρίδα {letter}: δεν στέλνεται, επειδή {why}",
  "judge.lane.uncommitted":
    "{n, plural, one {# αρχείο εκεί χωρίς commit δεν στέλνεται} other {# αρχεία εκεί χωρίς commit δεν στέλνονται}}",
  "judge.lane.unread": "δεν ήταν δυνατό να διαβαστεί αν υπάρχει εκεί κάτι χωρίς commit",
  "judge.sent": "Μήνυμα που στέλνεται στον κριτή",
  "judge.send": "Αποστολή και εκκίνηση του κριτή",
  "judge.cancel": "Ακύρωση",
  "judge.starting": "Εκκίνηση του κριτή.",
  "judge.running":
    "Ένας κριτής εκτελείται ως Thread. Η απάντησή του φτάνει εδώ όταν τελειώσει. Μια επιλογή δεν τον περιμένει, και μια ετυμηγορία που δίνεται σε αυτό το παράθυρο τον σταματά. Αν το Tervin τερματιστεί πρώτα, η απάντησή του δεν διατηρείται.",
  "judge.notStarted": "Ο κριτής δεν ξεκίνησε: {reason}",
  "judge.by": "Γνώμη του {profile}, μοντέλο {model}",
  "judge.shown": "Του στάλθηκαν: {lanes}. Μια γνώμη δεν διαλέγει τίποτα και δεν καταγράφει ετυμηγορία.",
  "judge.shown.lane": "Λωρίδα {letter} στο {tip}",
  "judge.moved": "Η λωρίδα {letter} έχει τώρα άλλα commit από αυτά που του στάλθηκαν.",
  "judge.unread":
    "Το branch της λωρίδας {letter} δεν ήταν δυνατό να διαβαστεί, οπότε δεν είναι γνωστό αν άλλαξε από τότε.",
  "criterion.passed":
    "{text}: το τεστ {test} παρατηρήθηκε να περνά εδώ, στο {command} στις {time}. Μεταγενέστερες αλλαγές δεν ελέγχονται με αυτό.",
  "criterion.failed":
    "{text}: το τεστ {test} παρατηρήθηκε να αποτυγχάνει εδώ, στο {command} στις {time}. Μεταγενέστερες αλλαγές δεν ελέγχονται με αυτό.",
  "criterion.notSeen": "{text}: δεν παρατηρήθηκε αποτέλεσμα του τεστ {test} στην πιο πρόσφατη έξοδο τεστ εδώ",
  "criterion.noTest": "{text}: δεν κατονομάζει τεστ, οπότε δεν αναζητήθηκε τίποτα",
  "partner.review": "Αξιολόγηση συνεργάτη",
  "partner.hand": "Ανάθεση σε συνεργάτη",
  "partner.title.review": "Αξιολόγηση συνεργάτη, μέσω stack-partner",
  "partner.title.implement": "Ανάθεση σε συνεργάτη, μέσω stack-partner",
  "partner.agent": "Συνεργάτης",
  "partner.base": "Βάση",
  "partner.spec": "Αρχείο οδηγιών",
  "partner.scope": "Εύρος (glob, χωρισμένα με κενό)",
  "partner.model": "Μοντέλο",
  "partner.effort": "Προσπάθεια",
  "partner.timeout": "Όριο χρόνου (δευτερόλεπτα)",
  "partner.optional": "Προαιρετικό. Περνά μόνο αν πληκτρολογηθεί.",
  "partner.reading": "Ερώτηση στο stack-partner check…",
  "partner.command": "Εντολή",
  "partner.sendsTo": "Στέλνει σε",
  "partner.sends": "Στέλνει",
  "partner.allowedBy": "Επιτρέπεται από",
  "partner.requested": "Ζητήθηκε από τον συνεργάτη",
  "partner.confirm": "Αποστολή στον συνεργάτη",
  "partner.launching": "Εκκίνηση του stack-partner…",
  "partner.cancel": "Ακύρωση",
  "partner.close": "Κλείσιμο",
  "partner.stop": "Διακοπή",
  "partner.running": "{agent} εκτελείται μέσω stack-partner, εδώ και {elapsed}.",
  "partner.printed": "Το stack-partner τύπωσε",
  "partner.observed": "Παρατηρήθηκε από το Tervin",
  "partner.selfReported": "{agent}, μέσω stack-partner (αυτοαναφορά): {text}",
  "partner.noAnswer": "Ο συνεργάτης δεν άφησε δομημένη απάντηση.",
  "partner.saidLast": "Τελευταία γραμμή σφάλματος του {agent}: {line}",
  "partner.invalid": "Το last.json δεν ταιριάζει με το schema {schema} του stack-partner: {violation}",
  "partner.stateDir":
    "Αρχεία: {path} (packet.md, events.jsonl, stderr.log. Το Tervin διάβασε το last.json, και το τέλος του stderr.log όταν έλειπε το last.json)",
  "partner.looked": "Ο φάκελος κατάστασης του stack-partner δεν βρέθηκε. Το Tervin έψαξε στο {path}.",
  "partner.sent": "Στάλθηκε σε: {to}",
  "settings.stack.title": "Η στοίβα",
  "settings.stack.reading": "Ανάγνωση της στοίβας…",
  "settings.stack.graph": "Γράφος κώδικα, κατά το stack-graph",
  "settings.stack.tools": "Εργαλεία που χρησιμοποιεί η στοίβα",
  "settings.stack.health": "Υγεία της στοίβας",
  "settings.stack.doctor": "Εκτέλεση του stack-doctor",
  "settings.stack.doctoring": "Το stack-doctor εκτελείται…",
  "settings.stack.doctorNote":
    "Το stack-doctor διαβάζει τη διαμόρφωση του Claude, τη διαμόρφωση του git και το PATH σας. Δεν αλλάζει τίποτα, σύμφωνα με τη δική του περιγραφή. Το Tervin δεν το επαλήθευσε.",
  "settings.stack.per": "κατά το stack-doctor, stack {version}",
  "settings.stack.exit": "έξοδος {code}, όπως παρατηρήθηκε",
  "settings.stack.noExit": "διακόπηκε στο όριο χρόνου του Tervin. Δεν παρατηρήθηκε κατάσταση εξόδου",
  "settings.stack.fill": "Συμπλήρωση σε πλαίσιο",
  "settings.stack.partners": "Συνεργάτες",
  "settings.stack.partial": "διαμορφωμένο και επιτρεπόμενο, δεν έχει παρατηρηθεί ακόμη από το Tervin",
  "settings.stack.observedOn": "έχει παρατηρηθεί να λειτουργεί από το Tervin, στις {day}",
  "settings.stack.muse":
    "Απαντήσεις του Muse δεν έχουν παρατηρηθεί από το Tervin με ζωντανό Muse. Το stack-partner αναλύει την τελική του απάντηση με γενικό τρόπο.",
  "settings.stack.notListed": "Το stack-partner είναι μέρος του plugin stack, που κανένας host δεν εμφανίζει",
  "board.view.scf": "SCF",
  "scf.read.board": "Board",
  "scf.read.approvals": "Εγκρίσεις",
  "scf.read.specs": "Spec",
  "scf.read.runs": "Run",
  "scf.read.label": "Τι θα διαβαστεί από το SCF",
  "scf.project": "Έργο SCF",
  "scf.runId": "Αναγνωριστικό run του SCF",
  "scf.reading": "Ερώτηση στο {cli}…",
  "scf.provenance":
    "Από το SCF στο {server}, διαβάστηκε στις {at}, μέσω {cli}. Παρατηρήθηκε, δεν είναι του Tervin.",
  "scf.none": "Το SCF απάντησε χωρίς γραμμές.",
  "scf.raw": "Ακατέργαστο JSON από το SCF",
  "scf.approval.open": "Άνοιγμα",
  "scf.approval.close": "Κλείσιμο",
  "scf.approval.reading": "Ερώτηση στο SCF για αυτήν την έγκριση…",
  "scf.approval.from": "Η έγκριση {gate} του SCF, {status}. Από το {server}, διαβάστηκε στις {at}.",
  "scf.approval.missing": "Το SCF δεν έχει αυτό που αφορά η έγκριση, οπότε η Έγκριση δεν προσφέρεται: {why}",
  "scf.approval.runHeld":
    "Το SCF λέει ότι κανένας agent δεν θα μπορούσε να εκτελεστεί ακόμη και αν εγκριθεί: {why}",
  "scf.approval.cannot": "Το SCF δεν δέχτηκε την απάντησή σας: {why}",
  "scf.approval.needsToken":
    "Μόνο για ανάγνωση. Κρατήστε πιο πάνω ένα token απόφασης για να απαντήσετε εδώ, ή απαντήστε στο SCF.",
  "scf.approval.whose":
    "Αυτό το gate είναι του SCF, όχι του Tervin. Η απάντησή σας στέλνεται στο SCF, που την καταγράφει και αποφασίζει τι αλλάζει.",
  "scf.approval.note": "Σημείωση, στέλνεται στο SCF μαζί με την απάντησή σας (προαιρετική)",
  "scf.approval.sending": "Αποστολή στο SCF…",
  "scf.approval.closed": "Έγκριση SCF {id}: {words}",
  "scf.approval.again": "Νέα ανάγνωση",
  "scf.action.approve": "Έγκριση στο SCF",
  "scf.action.reject": "Απόρριψη στο SCF",
  "scf.action.request_changes": "Αίτημα αλλαγών στο SCF",
  "scf.action.escalate": "Κλιμάκωση στο SCF",
  "scf.part.requirements": "Απαιτήσεις",
  "scf.part.diff": "Αλλαγή",
  "scf.part.verification": "Επαλήθευση",
  "scf.part.traceability": "Κριτήρια",
  "scf.part.knowledge_refs": "Στοιχεία στα οποία βασίζεται",
  "scf.part.confidence": "Βεβαιότητα, όπως τη δηλώνει το SCF",
  "scf.part.risk_flags": "Κίνδυνοι",
  "scf.part.precedents": "Προηγούμενες αποφάσεις",
  "scf.deciding.label": "Token απόφασης για το {server}",
  "scf.deciding.hold": "Διατήρηση μέχρι να κλείσει το Tervin",
  "scf.deciding.forget": "Διαγραφή του",
  "scf.deciding.held": "Το Tervin κρατά ένα token απόφασης για το {server} μέχρι να κλείσει.",
  "scf.deciding.why":
    "Για να απαντήσετε χρειάζεται token που εξέδωσε το SCF για αποφάσεις, για την επιφάνεια tervin. Το Tervin το κρατά στη μνήμη μόνο για αυτόν τον server και δεν το γράφει πουθενά. Μην το βάλετε σε μεταβλητή: κάθε agent σε πλαίσιο θα μπορούσε να το διαβάσει και να απαντήσει στο δικό του gate.",
  "scf.noRunList": "Το forge-cli δεν έχει εντολή που να εμφανίζει τα run. Δώστε το αναγνωριστικό ενός run.",
  "scf.follow": "Παρακολούθηση αυτού του run ως Thread",
  "scf.following": "Παρακολούθηση του run {id} του SCF στους Agents.",
  "scf.unfollow": "Διακοπή παρακολούθησης",
  "scf.start.row": "Εκκίνηση στο SCF",
  "scf.start.follow": "Παρακολούθηση του run του στο SCF",
  "scf.start.title": "Εκκίνηση του {key} στο SCF",
  "scf.start.what":
    "Αυτά είναι όλα όσα στέλνονται, μόνο στο SCF: κανένα αρχείο, diff, έξοδος terminal ή περιβάλλον. Το run ανήκει στο SCF, και αυτό το Task δεν μετακινείται μαζί του.",
  "scf.start.before":
    "Έχει ήδη ζητηθεί από το SCF ένα run από αυτό το Task: {id}. Η νέα εκκίνηση βάζει εδώ το νέο run στη θέση του και δεν σταματά ούτε αλλάζει εκείνο στο SCF.",
  "scf.start.beforeUnseen":
    "Έχει ήδη σταλεί στο SCF μια εκκίνηση από αυτό το Task και η απάντησή του δεν παρατηρήθηκε. Ελέγξτε στο SCF πριν στείλετε άλλη.",
  "scf.start.server": "SCF server",
  "scf.start.repo": "Repository",
  "scf.start.objective": "Στόχος",
  "scf.start.description": "Περιγραφή",
  "scf.start.criteria": "Κριτήρια αποδοχής",
  "scf.start.needsTask":
    "Το SCF εκτελεί τα gate του σε task του δικού του board, και ένα token που ξεκινά run ίσως δεν μπορεί να δημιουργήσει τέτοιο. Διαλέξτε το task του SCF για το οποίο είναι αυτό το run. Αν δεν υπάρχει, δημιουργήστε το πρώτα στο SCF. Στέλνεται και το αναγνωριστικό του.",
  "scf.start.readBoard": "Ανάγνωση του board του SCF",
  "scf.start.pick": "Task στο board του SCF",
  "scf.start.taskId": "Αναγνωριστικό task του SCF",
  "scf.start.press": "Αποστολή και εκκίνηση στο SCF",
  "scf.start.close": "Κλείσιμο",
  "scf.card": "Run {id} του SCF στο {server}, ζητήθηκε στις {at}. Του SCF, όχι η κατάσταση αυτού του Task.",
  "scf.card.unseen": "Στάλθηκε στο SCF εκκίνηση στις {at}, και η απάντησή του δεν παρατηρήθηκε.",
  "scf.steer": "Αυτό το run είναι του SCF. Κατευθύνετέ το στο SCF.",
  "scf.runner.label": "Εκτέλεση σε αυτόν τον Mac",
  "scf.runner.what":
    "Το SCF μπορεί να παραδώσει σε έναν runner ένα run που δεν έχει ξεκινήσει. Το Tervin παίρνει ένα μόνο όταν το ζητήσετε, ένα κάθε φορά, και μόνο από repository που αυτό το έργο έχει ως remote.",
  "scf.runner.token":
    "Η εγγραφή χρειάζεται token που εξέδωσε το SCF με start_runs και register_runners. Στο SCF στέλνεται το όνομα Tervin και τίποτα για αυτόν τον Mac.",
  "scf.runner.register": "Εγγραφή στο {server}",
  "scf.runner.registered": "Έγινε εγγραφή στο {server} ως runner {id}.",
  "scf.runner.holding":
    "Το Tervin κρατά το run {id} του SCF. Στείλτε το ή επιστρέψτε το από το Task του πριν πάρετε άλλο.",
  "scf.runner.runId": "Αναγνωριστικό του run του SCF προς λήψη",
  "scf.runner.asking": "Ερώτηση στο SCF…",
  "scf.runner.look": "Προβολή αυτού του run",
  "scf.runner.says": "Το SCF λέει",
  "scf.runner.once":
    "Το SCF μισθώνει ένα run μία φορά. Αν κλείσει το Tervin ή χαθεί η μίσθωση, το SCF θεωρεί το run αποτυχημένο. Γίνεται εδώ ένα Task που το εκκινείτε, και ό,τι κάνει ο agent του αναφέρεται στο SCF ως ονόματα εργαλείων, αποφάσεις και πλήθη, χωρίς κανένα κείμενο.",
  "scf.runner.lease": "Μίσθωση και καταχώριση Task",
  "scf.result.row": "Run του SCF και αποτέλεσμα",
  "scf.result.title": "{key} για το SCF",
  "scf.result.what":
    "Η Αποστολή στο SCF στέλνει αυτά τα commit και όσα αναγράφονται εδώ. Το SCF τα ελέγχει και τα παραδίδει το ίδιο. Η Επιστροφή τερματίζει το run στο SCF ως αποτυχημένο, δεν στέλνει καμία εργασία και την αφήνει στο worktree.",
  "scf.result.commits": "Commit",
  "scf.result.range": "{n} από το {base}, στέλνονται ως {branch}",
  "scf.result.each": "Κάθε commit πηγαίνει με τη δική του αλλαγή, και όσα αφαίρεσε κάποιο μεταγενέστερο",
  "scf.result.commit": "{id} από {author}",
  "scf.result.committed": "{id} από {author}, το commit έκανε ο {committer}",
  "scf.result.summary": "Σύνοψη",
  "scf.result.model": "Μοντέλο",
  "scf.result.isolation": "Απομόνωση",
  "scf.result.tools": "Εργαλεία που χρησιμοποιήθηκαν",
  "scf.result.notObserved": "Δεν παρατηρήθηκε, οπότε δεν δηλώνεται",
  "scf.result.notText": "Δεν είναι κείμενο.",
  "scf.result.ask": "Ερώτηση στο SCF",
  "scf.result.giveBack": "Επιστροφή του",
  "scf.result.send": "Αποστολή στο SCF",
  "scf.lease.card": "Run {id} του SCF: {words}",
  "integrations.scf": "Swarm Code Factory (SCF)",
  "integrations.scf.url": "SCF server",
  "integrations.scf.tokenEnv": "Μεταβλητή token",
  "integrations.scf.tokenLine": "Το Tervin κρατά το όνομα και διαβάζει την τιμή όταν συνδέεται.",
  "integrations.scf.mcp":
    "Ο MCP server του SCF μιλά HTTP, και το Tervin δίνει έναν HTTP server σε έναν ACP agent που δηλώνει ότι τον υποστηρίζει. Η αποθήκευση εδώ δεν προσθέτει κανέναν: γράψτε τον στο {file} ως type http, με το url του και το bearerTokenEnv να κατονομάζει αυτήν τη μεταβλητή.",
  "integrations.scf.sends":
    "Στέλνει μόνο με πάτημα: μια ανάγνωση μέσω scf-cli ή forge-cli, την ανάγνωση μιας έγκρισης ή την απάντησή σας σε αυτήν, το κείμενο ενός Task όταν το εκκινείτε στο SCF, ή τη ροή συμβάντων ενός run όσο το παρακολουθείτε. Αν πάρετε ένα run του SCF σε αυτόν τον Mac, στέλνει επίσης ανανεώσεις της μίσθωσης και τα ονόματα εργαλείων, τις αποφάσεις και τα πλήθη του agent μέχρι να λήξει η μίσθωση, και τα commit όταν πατήσετε Αποστολή στο SCF. Ένα token πηγαίνει μόνο ως εκείνη η μεταβλητή ή ως bearer header.",
  "grill.row": "Grill αυτού του Task",
  "grill.noSpec": "Το Grill χρειάζεται Spec για να κρεμάσει τις ερωτήσεις του",
  "grill.assumed": "υποτέθηκε",
  "grill.assumed.line": "Το Grill του {task} το απάντησε μόνο του: {option}. {reason}",
  "grill.overturn": "Ανατροπή",
  "grill.overturn.why":
    "Το καταχωρίζει ως ανοιχτή ερώτηση. Καμία εκκίνηση ή εκτέλεση υλοποίησης δεν ξεκινά κάτω από αυτό το Spec μέχρι να απαντηθεί.",
  "grill.overturned": "Καταχωρίστηκε ως ανοιχτή ερώτηση.",
  "grill.busy": "Κάτι άλλο σε αυτό το Spec εκτελείται ακόμη.",
  "grill.raw": "το υπόλοιπο της απάντησης του Grill, όπως γράφτηκε",
  "grill.whole": "ολόκληρη η απάντηση",
  "grill.asked": "Ρωτήθηκε από το Grill του {task}",
  "grill.asked.gone": "Ρωτήθηκε από το Grill ενός Task που έχει διαγραφεί από τότε",
  "grill.recommends": "Προτείνει {option}: {reason}",
  "grill.evidence": "Κατονομάζει: {evidence}",
  "grill.proof": "Η απάντηση γίνεται επίσης ανεκπλήρωτο κριτήριο του Task.",
  "grill.unread":
    "Δεν ήταν δυνατό να διαβαστούν όλες οι ερωτήσεις εδώ όπως τέθηκαν, οπότε δεν εμφανίζονται οι επιλογές της.",
  "orbit.run": "Εκτέλεση με Orbit",
  "orbit.resume": "Συνέχιση του run του Orbit",
  "orbit.card": "Run {id} του Orbit. Κλικ για επιλογή αυτού του Task.",
  "orbit.pill.running": "Εκτελείται",
  "orbit.pill.waiting_on_you": "Σας περιμένει",
  "orbit.pill.paused": "Σε παύση",
  "orbit.pill.failed": "Απέτυχε",
  "orbit.cost": "${amount}",
  "orbit.name": "Orbit",
  "orbit.check": "Έλεγχος του Orbit",
  "orbit.check.why":
    "Εκτελέστε το orbit doctor για να ελέγξει αυτό το repository και να δείτε προτεινόμενες διορθώσεις. Όπου το repository έχει .orbit/config.yaml, ελέγξτε το Orbit από το φύλλο Εκτέλεση με Orbit ενός Task, αφού διαβάσετε το αρχείο.",
  "orbit.check.sheet":
    "Το Doctor εκτελεί τους provider που κατονομάζει αυτό το αρχείο. Εκτελείται μόνο με αυτό το πάτημα.",
  "orbit.config": ".orbit/config.yaml, όπως θα το διαβάσει το Orbit",
  "orbit.tests": "τεστ:",
  "orbit.checking": "Έλεγχος του Orbit…",
  "orbit.version": "Orbit {version}",
  "orbit.mode": "Λειτουργία",
  "orbit.mode.supervised": "με επίβλεψη",
  "orbit.mode.autonomous": "αυτόνομη",
  "orbit.detach": "Αποσύνδεση",
  "orbit.goal": "Στόχος",
  "orbit.spec": "Spec",
  "orbit.command": "Γραμμή εντολών",
  "orbit.install": "Εντολή εγκατάστασης",
  "orbit.checks": "Έλεγχοι",
  "orbit.digest": "SHA-256 του .orbit/config.yaml",
  "orbit.leaves": "Τι φεύγει από αυτό το μηχάνημα",
  "orbit.reading": "Ανάγνωση της προεπισκόπησης του Orbit…",
  "orbit.retry": "Νέα ανάγνωση της προεπισκόπησης",
  "orbit.launch": "Εκκίνηση με Orbit",
  "orbit.launching": "Εκκίνηση με Orbit…",
  "orbit.cancel": "Ακύρωση",
  "orbit.question.since": "Run {id} του Orbit, BLOCKED από τις {time}",
  "orbit.question.blocked": "Run {id} του Orbit, BLOCKED",
  "orbit.question.note": "Run του Orbit, σταθμευμένο μέχρι να απαντήσετε. Δεν εκτελείται τίποτα",
  "orbit.question.specs": "Άνοιγμα των Spec",
  "orbit.question.answer": "Απαντήστε εδώ. Το orbit decide την καταγράφει για το run {id}.",
  "orbit.question.recorded": "Καταγράφηκε από το orbit ως {id}.",
  "orbit.trace": "Ίχνος του {id}, όπως το ανέφερε το orbit",
  "orbit.criterion": "{text} · orbit: {status}, {n, plural, one {# τεχνούργημα} other {# τεχνουργήματα}}",
  "orbit.own": "Το Orbit πρόσθεσε {n, plural, one {# δικό του κριτήριο} other {# δικά του κριτήρια}}",
  "orbit.range": "Αλλαγές ανά εύρος {range}",
  "orbit.cut":
    "Η Έγκριση και merge κόβει το branch {branch} στο candidate {candidate} του Orbit, το συμπτύσσει (squash) στο {target} και διαγράφει εκείνο το branch. Όπου περιμένει άλλη έγκριση, ή το {target} έχει προχωρήσει, περιμένει στην ουρά merge σε δικό του checkout.",
  "orbit.cut.delivered":
    "Το Orbit άφησε τα ίδια αρχεία στο branch {branch}. Εκείνο το branch είναι του Orbit και διατηρείται.",
  "orbit.cut.kept":
    "Το προηγούμενο worktree {path} του Task δεν είναι αυτό που γίνεται merge, και διατηρείται.",
  "orbit.cut.done":
    "Έγινε merge του candidate {candidate} του Orbit ως ένα συμπτυγμένο commit. Το branch {branch} διαγράφηκε.",
  "orbit.report.loading": "Αναμονή της αναφοράς του Orbit για αυτό το run",
  "orbit.diff.title": "Candidate του Orbit",
  "orbit.diff.loading": "Αναμονή του diff του candidate του Orbit",
  "orbit.diff.failed": "Το diff του candidate του Orbit δεν ήταν δυνατό να διαβαστεί: {why}",
  "orbit.diff.again": "Νέα ανάγνωση του diff του candidate",
  "orbit.diff.below":
    "Το παρακάτω diff είναι το candidate του Orbit σε σχέση με το commit από το οποίο ξεκίνησε το run του: αυτό που συμπτύσσει η Έγκριση και merge. Η εργασία χωρίς commit σε αυτό το checkout δεν περιλαμβάνεται.",
  "orbit.diff.not":
    "Το παρακάτω diff είναι οι αλλαγές του working tree και του index αυτού του checkout, όχι το candidate του Orbit.",
  "orbit.verify": "Επαλήθευση με Orbit",
  "orbit.verifying": "Αναμονή της επαλήθευσης του Orbit",
  "orbit.recording": "Καταγραφή της ετυμηγορίας",
  "orbit.override": "Λόγος έγκρισης παρά το verify του Orbit",
  "orbit.override.required": "Γράψτε έναν λόγο για να εγκρίνετε παρά το verify του Orbit.",
  "history.view.runs": "Run",
  "history.view.decisions": "Αποφάσεις",
  "history.view.label": "Τι δείχνει το Ιστορικό",
  "nav.places": "Θέσεις",
  "nav.search": "Αναζήτηση",
  "nav.more": "Περισσότερα",
  "nav.more.on": "Περισσότερα, στο {place}",
  "nav.surface": "Επιφάνεια",
  "waiting.label": "Σας περιμένει",
  "waiting.none": "Τίποτα δεν σας περιμένει",
  "waiting.agents": "{n, plural, one {# agent σας περιμένει} other {# agent σας περιμένουν}}",
  "waiting.commands": "{n, plural, one {# εντολή σας περιμένει} other {# εντολές σας περιμένουν}}",
  "waiting.command": "Μια εντολή που εκτελέσατε",
  "waiting.kind.approval": "έγκριση",
  "waiting.kind.question": "ερώτηση",
  "waiting.kind.plan": "πλάνο",
  "waiting.kind.review": "αξιολόγηση",
  "waiting.kind.waiting": "σε αναμονή",
  "problem.count": "{n, plural, one {# πρόβλημα} other {# προβλήματα}}",
  "problem.daemonLost":
    "Το Tervin δεν μπορεί να φτάσει τον daemon που κρατά αυτά τα πλαίσια: {reason}. Δεν μπορεί να πει αν οι εντολές τους εκτελούνται ακόμη.",
  "problem.deliveryFailed": "Μια ειδοποίηση {channel} δεν έφτασε: {outcome}",
  "problem.logErrors":
    "{n, plural, one {# σφάλμα καταγράφηκε} other {# σφάλματα καταγράφηκαν}} από την τελευταία φορά που ανοίξατε τα Διαγνωστικά",
  "problem.remoteEnded": "Η συνεδρία προς το {host} τερματίστηκε",
  "app.notice.planReady":
    "Ένα πλάνο είναι έτοιμο για την απόφασή σας. Εμφανίζεται στην κορυφή της πλαϊνής γραμμής και στα Spec στο Board.",
  "app.waiting.title": "Ανοίγει την επιφάνεια Agents.",
  "app.trigger.suppressed":
    "Ένας trigger ταιριάζει με την έξοδο πιο γρήγορα από όσο αναφέρει το Tervin τις αντιστοιχίες. Ορισμένες αντιστοιχίες δεν εμφανίστηκαν.",
  "app.rail.agents":
    "Thread που εργάζονται, και Thread που σταμάτησαν και σας περιμένουν. Η επιφάνεια Agents τα εμφανίζει.",
  "app.rail.tasks": "Εργασίες παρασκηνίου που ξεκίνησε το Tervin, μαζί με όσες έχουν τελειώσει.",
  "app.rail.mode":
    "Η λειτουργία στην οποία αναφέρει ότι βρίσκεται αυτή η συνεδρία. Δεν έδωσε περιγραφή για αυτήν.",
  "app.rail.back": "Επιστρέφει στην επιφάνεια, το Thread και το πλαίσιο από όπου ήρθατε.",
  "app.rail.decisions": "{n, plural, one {# απόφαση} other {# αποφάσεις}}",
  "app.remote.ended": "Η συνεδρία σε αυτόν τον host τερματίστηκε. Η Επανασύνδεση στο πλαίσιο ξεκινά νέα.",
  "app.remote.pending": "Το Tervin ζήτησε συνεδρία σε αυτόν τον host και δεν έχει λάβει απάντηση.",
  "app.remote.other": "Αυτό το πλαίσιο εκτελείται σε άλλο μηχάνημα.",
  "app.remote.noHost":
    "Δεν αναφέρθηκε άλλος host για αυτό το πλαίσιο. Ένα ssh που ξεκίνησε ένα script ή ένα shell μέσα σε αυτό δεν φαίνεται, οπότε μετράει ως αυτό το μηχάνημα.",
  "clipboardRead.ask":
    "Ένα πρόγραμμα στο {at}, στο {where}, ζητά να διαβάσει το πρόχειρο: {bytes, plural, one {# byte} other {# byte}} κειμένου. Αν του δοθεί, το πρόγραμμα το έχει ολόκληρο.",
  "clipboardRead.offer":
    "Ένα πρόγραμμα στο {at} ζήτησε να διαβάσει το πρόχειρο και του έγινε άρνηση: βρίσκεται στο {where}, που δεν επιτρέπεται να ρωτά. Αν του επιτρέψετε να ρωτά, απαντάτε και πάλι κάθε φορά.",
  "clipboardRead.refuse": "Άρνηση",
  "clipboardRead.handOver": "Παράδοση",
  "clipboardRead.keepRefusing": "Συνέχιση άρνησης",
  "clipboardRead.mayAsk": "Να επιτρέπεται σε αυτόν τον host να ρωτά",
  "clipboardRead.refused":
    "Ένα πρόγραμμα στο {at} ζήτησε να διαβάσει το πρόχειρο. Δεν παραδόθηκε τίποτα: {why}",
  "clipboardRead.why.not-in-front": "αυτό το παράθυρο δεν ήταν μπροστά.",
  "clipboardRead.why.no-place-to-ask":
    "το Tervin δεν μπορεί να ρωτήσει για πλαίσιο που κρατά το tmux ή για το γρήγορο terminal.",
  "clipboardRead.why.unknown-host": "βρίσκεται σε μηχάνημα που το Tervin δεν μπορεί να κατονομάσει.",
  "clipboardRead.why.no-command": "το shell του δεν λέει στο Tervin ποια εντολή ρώτησε.",
  "clipboardRead.why.bad-request": "κατονόμασε πρόχειρο που δεν υπάρχει.",
  "clipboardRead.why.no-text": "το πρόχειρο δεν περιέχει κείμενο.",
  "clipboardRead.why.too-large": "το κείμενο είναι μεγαλύτερο από 256 KB.",
  "clipboardRead.why.timed-out": "δεν απάντησε κανείς μέσα σε 30 δευτερόλεπτα.",
  "clipboardRead.why.program-gone": "το πρόγραμμα τερματίστηκε.",
  "clipboardRead.why.clipboard-changed": "το πρόχειρο άλλαξε μετά την ερώτηση.",
  "app.notice.noPaneToClose": "Κανένα πλαίσιο δεν έχει την εστίαση, οπότε δεν υπάρχει κάποιο για κλείσιμο.",
  "app.notice.noTabToClose": "Καμία καρτέλα δεν είναι ανοιχτή, οπότε δεν υπάρχει κάποια για κλείσιμο.",
  "app.notice.nothingToReopen":
    "Δεν έκλεισε τίποτα το τελευταίο λεπτό, οπότε δεν υπάρχει τίποτα για νέο άνοιγμα.",
  "app.notice.noPaneForText":
    "Κανένα πλαίσιο δεν έχει την εστίαση, οπότε δεν υπάρχει πού να σταλεί το κείμενο.",
  "app.notice.noShellForText":
    "Το εστιασμένο πλαίσιο δεν έχει shell που να φτάνει αυτό το παράθυρο, οπότε δεν στάλθηκε τίποτα.",
  "app.notice.notOneLine":
    "Η εντολή έχει περισσότερες από μία γραμμές, και ένα πλαίσιο εκτελεί κάθε γραμμή που τελειώνει με αλλαγή γραμμής, οπότε δεν πληκτρολογήθηκε και δεν εκτελέστηκε τίποτα.",
  "app.notice.controlCharacter":
    "Το κείμενο περιέχει χαρακτήρα ελέγχου, που ένα shell διαβάζει ως πάτημα πλήκτρου και ορισμένοι από αυτούς εκτελούν τη γραμμή, οπότε δεν πληκτρολογήθηκε και δεν εκτελέστηκε τίποτα.",
  "app.notice.completionDoesNotExtend":
    "Αυτή η συμπλήρωση δεν αρχίζει με τη λέξη στην προτροπή, οπότε για να πληκτρολογηθεί θα έπρεπε πρώτα να σβηστεί εκείνη η λέξη, και το τι σβήνει το Backspace το αποφασίζουν οι συντομεύσεις του shell σας, που το Tervin δεν μπορεί να δει. Δεν πληκτρολογήθηκε και δεν εκτελέστηκε τίποτα.",
  "app.notice.dropNoShell":
    "Το πλαίσιο στο οποίο αφέθηκαν τα αρχεία δεν έχει shell που να φτάνει αυτό το παράθυρο, οπότε δεν πληκτρολογήθηκε τίποτα.",
  "app.notice.storedCommandNoShell":
    "Το πλαίσιο στο οποίο επαναφέρθηκε αυτή η εντολή δεν έχει shell που να φτάνει αυτό το παράθυρο, οπότε δεν πληκτρολογήθηκε.",
  "app.toast.storedCommand":
    "Το «{title}» έχει μια εντολή σε αναμονή. Η Πληκτρολόγηση τη βάζει στην προτροπή του πλαισίου. Δεν στέλνεται Return μαζί της. Ισχύουν οι συντομεύσεις πλήκτρων του shell σας. Η εντολή: {command}",
  "app.toast.storedCommand.type": "Πληκτρολόγηση",
  "app.toast.resumeAgent":
    "Στο «{title}» παρατηρήθηκε συνεδρία του Claude Code πριν επανεκκινηθεί το Tervin. Η Πληκτρολόγηση βάζει στην προτροπή του πλαισίου την εντολή που τη συνεχίζει. Δεν στέλνεται Return μαζί της. Ισχύουν οι συντομεύσεις πλήκτρων του shell σας. Η εκτέλεσή της μπορεί να ξοδέψει token. Η εντολή: {command}",
  "app.toast.heldCommand":
    "Το «{title}» άνοιξε με εντολή που μπορεί να ξεκινήσει agent, οπότε το Tervin δεν την ξεκίνησε μόνο του. Η Πληκτρολόγηση τη βάζει στην προτροπή του πλαισίου. Δεν στέλνεται Return μαζί της. Ισχύουν οι συντομεύσεις πλήκτρων του shell σας. Η εκτέλεσή της μπορεί να ξοδέψει token. Η εντολή: {command}",
  "app.notice.noThreadToInterrupt": "Δεν έχει επιλεγεί Thread, οπότε δεν υπάρχει γύρος για διακοπή.",
  "app.notice.noPaneToClear":
    "Κανένα πλαίσιο δεν έχει την εστίαση, οπότε δεν υπάρχει terminal για καθαρισμό.",
  "app.notice.directoryGone": "Το {gone} δεν υπάρχει, οπότε αυτό το shell ξεκίνησε στο {root}.",
  "app.notice.noPaneWaiting": "Κανένα άλλο πλαίσιο δεν σας περιμένει.",
  "app.notice.nothingToArrange": "Δεν υπάρχει κάτι για τακτοποίηση: αυτή η καρτέλα έχει ένα πλαίσιο.",
  "app.notice.programNotification": "Ένα πρόγραμμα σε πλαίσιο: {text}",
  "app.notice.programNotificationEmpty": "Ένα πρόγραμμα σε πλαίσιο έστειλε ειδοποίηση.",
  "app.notice.ctlActed": "{actor} έκανε {verb} μέσω εξωτερικού ελέγχου.",
  "app.notice.ctlSplitRefused":
    "Δεν άνοιξε πλαίσιο: {actor} ζήτησε {verb} σε καρτέλα που διατάσσει το tmux. Εκείνη τη διαχωρίζει το tmux.",
  "app.notice.ctlCloseRefused":
    "Δεν έκλεισε τίποτα: {actor} ζήτησε {verb}, και κάτι άρχισε να εκτελείται ή η καρτέλα άλλαξε αφού κοίταξε το Tervin.",
  "app.notice.noPaneToSelect": "Κανένα πλαίσιο δεν έχει την εστίαση, οπότε δεν υπάρχει terminal για επιλογή.",
  "app.notice.noPaneForBlocks":
    "Κανένα πλαίσιο δεν έχει την εστίαση, οπότε δεν υπάρχουν όρια εντολών για μετακίνηση.",
  "app.notice.noBlockBoundaries":
    "Δεν έχουν καταγραφεί ακόμη όρια εντολών σε αυτό το πλαίσιο, οπότε δεν υπάρχει κάτι για μετακίνηση.",
  "menu.label": "Μενού εφαρμογής",
  "menu.title":
    "Tervin: αυτή η έκδοση, και πού βρίσκονται οι ρυθμίσεις, το πληκτρολόγιο, το αρχείο καταγραφής και η τεκμηρίωσή του.",
  "menu.heading": "Tervin",
  "menu.version": "Έκδοση {version}",
  "menu.newer": "Δημοσιεύτηκε το Tervin {latest}",
  "menu.settings": "Ρυθμίσεις",
  "menu.settings.title": "Ανοίγει τις Ρυθμίσεις πάνω από όποια επιφάνεια βρίσκεστε.",
  "menu.keyboard": "Συντομεύσεις πληκτρολογίου",
  "menu.welcome": "Καλώς ήρθατε στο Tervin",
  "welcome.title": "Καλώς ήρθατε στο Tervin",
  "welcome.close": "Εντάξει",
  "menu.keyboard.title": "Ανοίγει την αναφορά πληκτρολογίου: κάθε συντόμευση, όπως είναι ορισμένη τώρα.",
  "menu.log": "Αρχείο αποσφαλμάτωσης",
  "menu.log.title":
    "Ανοίγει τα Διαγνωστικά: τις γραμμές που κράτησε αυτό το παράθυρο στη μνήμη. Τα ίδια τα συμβάντα βρίσκονται στον δίσκο.",
  "menu.docs": "Τεκμηρίωση",
  "menu.releases": "Σημειώσεις εκδόσεων",
  "menu.issues": "Αναφορά προβλήματος",
  "menu.external.title": "Ανοίγει το {url} στον browser σας, ή στην εφαρμογή που διαλέξατε για αυτό.",
  "menu.external.none":
    "Αυτή η έκδοση δεν έχει τρόπο να ανοίγει συνδέσμους, οπότε ένας σύνδεσμος δεν μπορεί να δοθεί στον browser σας.",
  "inspector.label": "Επιθεωρητής πλαισίου αναφοράς",
  "inspector.noThread": "Κανένα Thread",
  "inspector.tierUnknown": "Άγνωστη βαθμίδα",
  "inspector.pin.unpinHeld":
    "Ακολούθηση ξανά του εστιασμένου Thread. Η ερώτηση που μεταφέρθηκε εδώ κρατά ορατό αυτό το Thread μέχρι να απαντηθεί.",
  "inspector.pin.unpin": "Ακολούθηση ξανά του εστιασμένου Thread",
  "inspector.pin.pinHeld":
    "Διατήρηση αυτού του Thread στον επιθεωρητή αφού απαντηθεί η ερώτηση που μεταφέρθηκε εδώ",
  "inspector.pin.pin": "Διατήρηση αυτού του Thread στον επιθεωρητή όσο μετακινείται η εστίαση",
  "inspector.pin.on": "Ξεκαρφίτσωμα",
  "inspector.pin.off": "Καρφίτσωμα",
  "inspector.close": "Κλείσιμο του επιθεωρητή",
  "inspector.close.label": "Κλείσιμο",
  "inspector.risk": "Κίνδυνος {level}",
  "inspector.observed": "παρατηρήθηκε",
  "inspector.observed.why":
    "Το Tervin ταξινόμησε και κατέγραψε αυτήν την ενέργεια, και μπορεί να σταματήσει όλο το Thread, αλλά η επιλογή Απόρριψη εδώ δεν αποτρέπει αυτήν τη συγκεκριμένη ενέργεια.",
  "inspector.deny": "Απόρριψη",
  "inspector.approve": "Έγκριση μία φορά",
  "inspector.acknowledge": "Επιβεβαίωση",
  "inspector.deciding": "Καταγραφή της απόφασής σας…",
  "inspector.allDecisions": "Όλες οι αποφάσεις",
  "inspector.allDecisions.why": "Ολόκληρο το αίτημα: εντολή με δυνατότητα επεξεργασίας και τα ευρύτερα εύρη.",
  "inspector.activity": "Δραστηριότητα",
  "inspector.changedFiles": "Αρχεία με αλλαγές",
  "inspector.noGitStatus": "Χωρίς κατάσταση git.",
  "inspector.noChanges": "Χωρίς αλλαγές χωρίς commit.",
  "inspector.openFile": "Άνοιγμα του {path} στο Review",
  "inspector.openDirectory": "Όλα όσα δεν παρακολουθούνται κάτω από το {path}, στο Review",
  "inspector.moreFiles": "{n} ακόμη στο Review",
  "inspector.allFiles": "Όλα τα αρχεία με αλλαγές, με το diff τους",
  "inspector.state.waitingForPermission":
    "Αναμονή άδειας. Το Tervin δεν έχει αίτημα για αυτό το Thread, οπότε αυτός ο πίνακας δεν μπορεί να δείξει την ερώτηση.",
  "inspector.state.awaitingInput":
    "Ο agent έκανε μια ερώτηση. Απαντάται στο πεδίο μηνύματος της επιφάνειας Agents.",
  "inspector.state.reviewRequired": "Ολοκληρώθηκε και περιμένει αξιολόγηση όσων άλλαξε.",
  "inspector.state.completed": "Ολοκληρώθηκε. Τίποτα δεν σας περιμένει.",
  "inspector.state.failed": "Απέτυχε. Το χρονολόγιο στην επιφάνεια Agents αναφέρει τον λόγο.",
  "inspector.state.interrupted": "Διακόπηκε. Τίποτα δεν σας περιμένει.",
  "inspector.state.disconnected":
    "Το Tervin δεν είναι πια συνδεδεμένο με αυτήν τη συνεδρία. Τίποτα δεν σας περιμένει.",
  "inspector.state.unknown": "Το Tervin δεν έχει νέα από αυτό το Thread.",
  "inspector.state.idle": "Αδρανές. Τίποτα δεν σας περιμένει.",
  "inspector.state.derived": "{label}. Τίποτα δεν σας περιμένει.",
  "inspector.block.label": "Block",
  "inspector.block.note": "Σημείωση",
  "inspector.block.clear": "Καθαρισμός",
  "inspector.block.clear.why":
    "Διακοπή εμφάνισης αυτού του Block. Ο πίνακας επιστρέφει στο Thread με την εστίαση.",
  "inspector.block.output": "Έξοδος",
  "inspector.block.reading": "Η αποθηκευμένη προεπισκόπηση, όσο διαβάζεται ολόκληρη η έξοδος.",
  "inspector.block.full": "Ολόκληρη η έξοδος, όπως αποθηκεύτηκε όταν τελείωσε η εντολή.",
  "inspector.block.unreadable":
    "Δεν ήταν δυνατό να διαβαστεί ολόκληρη η έξοδος: {reason}. Αυτό πιο πάνω είναι η αποθηκευμένη προεπισκόπηση.",
  "inspector.block.empty": "Αυτή η εντολή δεν παρήγαγε έξοδο.",
  "workspace.label": "Φάκελος έργου",
  "workspace.header.at": ".tervin/ στο {root}",
  "workspace.header.reading": "Ανάγνωση του .tervin/…",
  "workspace.close": "Κλείσιμο",
  "workspace.truncated":
    "Η ανακάλυψη σταμάτησε στο όριό της, οπότε αυτό είναι ένα μέρος όσων υπάρχουν εκεί και όχι όλα.",
  "workspace.member.workflow": "Workflow",
  "workspace.member.notebook": "Notebook",
  "workspace.member.savedCommands": "Αποθηκευμένες εντολές",
  "workspace.member.layout": "Διαμόρφωση εκκίνησης",
  "workspace.member.triggers": "Triggers",
  "workspace.member.sidecars": "Sidecar",
  "workspace.member.routing": "Κανόνες δρομολόγησης",
  "workspace.member.policy": "Κανόνες για το Tervin Rules",
  "workspace.policy.rules": "{n, plural, one {# κανόνας} other {# κανόνες}}",
  "settings.section.sidecars":
    "Προγράμματα που το .tervin/sidecars.toml αυτού του έργου ζητά από το Tervin να διατηρεί σε εκτέλεση.",
  "settings.section.extensions":
    "Παλέτες, workflow, αποθηκευμένες εντολές και προγράμματα που εγκαταστήσατε από φάκελο ή διεύθυνση Git.",
  "extensions.about":
    "Μια επέκταση είναι ένας φάκελος αρχείων που το Tervin αντιγράφει και φυλά για εσάς, όποιο έργο κι αν είναι ανοιχτό. Μπορεί επίσης να εκτελεί ένα πρόγραμμα, που ξεκινά μόνο όταν πατήσετε Εκκίνηση. Ένα workflow από επέκταση το ξεκινάτε εσείς, και κάθε βήμα περνά από το Tervin Rules.",
  "extensions.heading.installed": "Εγκατεστημένες",
  "extensions.heading.notUsed": "Το Tervin δεν τα χρησιμοποιεί",
  "extensions.heading.add": "Προσθήκη επέκτασης",
  "extensions.loading": "Ανάγνωση των εγκατεστημένων επεκτάσεων.",
  "extensions.none": "Δεν υπάρχουν εγκατεστημένες επεκτάσεις.",
  "extensions.unread":
    "Το Tervin δεν μπόρεσε να διαβάσει ποιες επεκτάσεις είναι εγκατεστημένες, οπότε μια λίστα εδώ μπορεί να είναι παλιότερη.",
  "extensions.unread.again": "Νέα ανάγνωση της λίστας",
  "extensions.switch": "Χρήση του {id}",
  "extensions.switchedOff": "Το {id} είναι ανενεργό. Τίποτα από αυτό δεν προσφέρεται ούτε ξεκινά.",
  "extensions.stillNotUsed": "Το {id} δεν χρησιμοποιείται. {why}",
  "extensions.busy": "Το Tervin κάνει ακόμη αυτό που πατήσατε πριν. Πατήστε ξανά όταν τελειώσει.",
  "extensions.switchedOn": "Το {id} είναι ενεργό. Δεν ξεκίνησε τίποτα.",
  "extensions.pick": "Εγκατάσταση από φάκελο",
  "extensions.git.address": "Διεύθυνση Git",
  "extensions.git.revision": "Commit, branch ή tag",
  "extensions.git.pick": "Εγκατάσταση από διεύθυνση Git",
  "extensions.git.about":
    "Το Tervin επικοινωνεί με εκείνη τη διεύθυνση μόνο όταν πατήσετε το κουμπί. Δεν στέλνει στοιχεία σύνδεσης. Για διεύθυνση github.com ρωτά επίσης το api.github.com για τον αριθμό του repository, με τον ιδιοκτήτη και το όνομα, ώστε ένας μεταγενέστερος έλεγχος να μπορεί να καταλάβει αν το όνομα ανήκει πια σε άλλο repository. Δεν αναζητά νεότερο commit μέχρι να πατήσετε Έλεγχος για ενημέρωση.",
  "extensions.git.reading": "Ανάγνωση του {address}",
  "extensions.fromUnknown": "Το Tervin δεν έχει καταγραφή για την προέλευση αυτών των αρχείων.",
  "extensions.fromSource": "Εγκαταστάθηκε από {source}, {when}.",
  "extensions.update.check": "Έλεγχος για ενημέρωση",
  "extensions.update.check.label": "Έλεγχος για ενημέρωση του {id}",
  "extensions.update.revision": "Commit, branch ή tag του {id}",
  "extensions.update.none": "{id}: κανένα αρχείο δεν διαφέρει. Τα αρχεία στο {source} είναι αυτά που έχετε.",
  "extensions.update.title": "Ενημέρωση του {id} από {was} σε {now};",
  "extensions.update.take": "Ενημέρωση",
  "extensions.update.leave": "Να μείνει όπως είναι",
  "extensions.update.until":
    "Η έκδοση {version} μένει εγκατεστημένη μέχρι να πατήσετε Ενημέρωση. Το Tervin τη διατηρεί μετά, ώστε να μπορείτε να επιστρέψετε σε αυτήν.",
  "extensions.update.untilSame":
    "Η έκδοση {version} μένει εγκατεστημένη μέχρι να πατήσετε Ενημέρωση. Τα αρχεία είναι τα ίδια, οπότε αλλάζει μόνο από πού λέει το Tervin ότι προέρχονται και δεν διατηρεί κάτι για επιστροφή.",
  "extensions.update.untilProgram":
    "Το πρόγραμμά της μένει όπως είναι ως τότε. Η Ενημέρωση το σταματά πρώτα και δεν ξεκινά τίποτα.",
  "extensions.update.anotherRepository":
    "Αυτό είναι άλλο repository από εκείνο από το οποίο κάνατε την εγκατάσταση. Ο αριθμός του στο GitHub ήταν {was} και τώρα είναι {now}, οπότε αντιμετωπίστε το ως νέο εκδότη: διαβάστε τα πάντα μέσα του όπως θα κάνατε την πρώτη φορά.",
  "extensions.update.elsewhere":
    "Αυτά τα αρχεία δεν προέρχονται από εκεί που προέρχονται τα εγκατεστημένα. Εκείνα ήρθαν από {source}. Αντιμετωπίστε το ως νέο εκδότη: διαβάστε τα πάντα μέσα του όπως θα κάνατε την πρώτη φορά.",
  "extensions.update.sameRepository": "Ο αριθμός του repository στο GitHub είναι ακόμη {now}.",
  "extensions.update.notKnown": "Δεν είναι γνωστό αν ο εκδότης είναι ακόμη ο ίδιος.",
  "extensions.update.wider": "Θα έφτανε σε περισσότερα από την έκδοση που έχετε:",
  "extensions.update.asks": "Ζητά πλέον από το Tervin:",
  "extensions.update.off": "Το απενεργοποιήσατε πριν, και μένει ανενεργό.",
  "extensions.update.dropped": "Δεν ζητά πια:",
  "extensions.update.program.new": "Η έκδοση {version} δεν είχε πρόγραμμα. Αυτή εκτελεί ένα πρόγραμμα:",
  "extensions.update.program.gone": "Δεν εκτελεί πια πρόγραμμα. Αυτή ήταν η εντολή του:",
  "extensions.update.program.was": "Η εντολή του άλλαξε. Ήταν:",
  "extensions.update.program.now": "Θα γινόταν:",
  "extensions.update.nothingNew": "Δεν ζητά τίποτα νέο από το Tervin, και η εντολή του είναι ίδια.",
  "extensions.update.noFile": "Κανένα αρχείο δεν διαφέρει από την έκδοση {version}.",
  "extensions.update.files":
    "{n, plural, one {# αρχείο διαφέρει} other {# αρχεία διαφέρουν}} από την έκδοση {version}.",
  "extensions.update.everything": "Όλα όσα υπάρχουν στην έκδοση {version}",
  "extensions.update.differs": "Τι διαφέρει από την έκδοση {version}",
  "extensions.update.added": "Νέο αρχείο.",
  "extensions.update.gone": "Αφαιρέθηκε.",
  "extensions.update.madeExecutable": "Μπορεί τώρα να εκτελεστεί ως πρόγραμμα.",
  "extensions.update.notExecutable": "Δεν μπορεί πια να εκτελεστεί ως πρόγραμμα.",
  "extensions.update.sameBytes": "Τα περιεχόμενά του είναι ίδια.",
  "extensions.update.notText": "Δεν είναι κείμενο, οπότε το Tervin δεν μπορεί να δείξει τι άλλαξε σε αυτό.",
  "extensions.update.tooLong":
    "Δεν εμφανίζεται: αυτή η διαφορά ξεπερνά όσα σχεδιάζει το Tervin σε μία σελίδα.",
  "extensions.update.notCompared": "Δεν εμφανίζεται: το Tervin δεν μπόρεσε να συγκρίνει το κείμενό του.",
  "extensions.update.failed": "Το Tervin δεν μπόρεσε να συγκρίνει το κείμενο των αρχείων. {why}",
  "extensions.update.hash.was": "SHA-256 πριν: {hash}",
  "extensions.update.hash.now": "SHA-256 τώρα: {hash}",
  "extensions.previous":
    "Το Tervin διατηρεί την έκδοση πριν από αυτήν, την {version}, από {source}. SHA-256 {digest}.",
  "extensions.previous.back": "Επιστροφή στην {version}",
  "extensions.previous.back.label": "Επιστροφή στην έκδοση {version} του {id}",
  "extensions.previous.done": "Το {id} είναι ξανά στην {version}. Δεν ξεκίνησε τίποτα.",
  "extensions.source.git": "{address} στο commit {commit}",
  "extensions.source.folder": "τον φάκελο {folder}",
  "extensions.source.unknown": "μέρος για το οποίο το Tervin δεν έχει καταγραφή",
  "extensions.dataOnly": "Μόνο δεδομένα",
  "extensions.runsProgram": "Εκτελεί πρόγραμμα",
  "extensions.kindUnknown": "Δεν είναι γνωστό αν εκτελεί πρόγραμμα",
  "extensions.program.warning":
    "Εκτελεί πρόγραμμα ως εσείς. Το Tervin δεν σταματά ό,τι κάνει εκείνο το πρόγραμμα από μόνο του.",
  "extensions.program.confined":
    "Το macOS κρατά αυτό το πρόγραμμα μακριά από τα αρχεία σας και από το δίκτυο. Το Tervin το έλεγξε σε αυτόν τον Mac όταν ξεκίνησε. Το πρόγραμμα μπορεί να διαβάζει τον δικό του φάκελο και εκείνους του macOS, του Xcode και του Homebrew, και να γράφει σε δικό του φάκελο.",
  "extensions.program.confined.network":
    "Μπορεί να χρησιμοποιεί το δίκτυο, και servers σε αυτόν τον Mac. Το macOS το κρατά μακριά από τα αρχεία σας.",
  "extensions.program.confined.unchecked":
    "Εκτελεί πρόγραμμα που το macOS πρέπει να κρατά μακριά από τα αρχεία σας και από το δίκτυο. Το Tervin το ελέγχει σε αυτόν τον Mac πριν ξεκινήσει το πρόγραμμα, και δεν το ξεκινά αν ο έλεγχος αποτύχει.",
  "extensions.program.confined.network.unchecked":
    "Εκτελεί πρόγραμμα που μπορεί να χρησιμοποιεί το δίκτυο, και servers σε αυτόν τον Mac, και που το macOS πρέπει να κρατά μακριά από τα αρχεία σας. Το Tervin το ελέγχει σε αυτόν τον Mac πριν ξεκινήσει το πρόγραμμα, και δεν το ξεκινά αν ο έλεγχος αποτύχει.",
  "extensions.program.network.asked": "Ζητά να χρησιμοποιεί το δίκτυο, και servers σε αυτόν τον Mac.",
  "extensions.program.starts":
    "Η εγκατάσταση δεν το ξεκινά. Το ξεκινάτε εδώ στις Ρυθμίσεις, και το Tervin Rules αποφασίζει γι’ αυτήν την εντολή κάθε φορά. Η αφαίρεση της επέκτασης το σταματά, αλλά το Tervin δεν γνωρίζει τι έγραψε αλλού.",
  "extensions.program.asks": "Τι μπορεί να ζητά από το Tervin:",
  "extensions.program.asksNothing": "Δεν ζητά τίποτα από το Tervin.",
  "extensions.program.switches":
    "Τι μπορεί να ζητά από το Tervin. Ό,τι απενεργοποιήσετε απορρίπτεται από την επόμενη κλήση του. Ένας διακόπτης δεν αλλάζει όσα κάνει το πρόγραμμα από μόνο του.",
  "extensions.program.switch": "{ask}, για το {id}",
  "extensions.program.reason": "Ο λόγος του δημιουργού:",
  "extensions.program.start.label": "Εκκίνηση του προγράμματος του {id}",
  "extensions.program.stop.label": "Διακοπή του προγράμματος του {id}",
  "extensions.program.log.label": "Αρχείο καταγραφής του {id}",
  "extensions.program.loading": "Ανάγνωση της κατάστασης του προγράμματός του.",
  "extensions.program.unread":
    "Το Tervin δεν μπόρεσε να διαβάσει σε ποια κατάσταση είναι το πρόγραμμά του: {why}",
  "extensions.executable": "Μπορεί να εκτελεστεί ως πρόγραμμα",
  "extensions.summary":
    "{palettes, plural, one {# παλέτα} other {# παλέτες}}, {workflows, plural, one {# workflow} other {# workflow}}, {commands, plural, one {# αποθηκευμένη εντολή} other {# αποθηκευμένες εντολές}}.",
  "extensions.notUsed": "Δεν χρησιμοποιείται.",
  "extensions.again": "Ανάγνωση των αρχείων του",
  "extensions.again.label": "Νέα ανάγνωση των αρχείων του {id}",
  "extensions.remove": "Αφαίρεση",
  "extensions.remove.label": "Αφαίρεση του {id}",
  "extensions.installed": "Εγκαταστάθηκε το {id}.",
  "extensions.removed":
    "Αφαιρέθηκε το {id}. Το Tervin διέγραψε το αντίγραφό του, την παλιότερη έκδοση αν είχε κρατήσει, και όποιον ιδιωτικό φάκελο είχε φτιάξει για αυτό, και τίποτα άλλο.",
  "extensions.bytes": "{n, plural, one {# byte} other {# byte}}",
  "extensions.adds.manifest": "Δίνει το όνομα της επέκτασης.",
  "extensions.adds.program": "Το πρόγραμμα που εκτελεί.",
  "extensions.adds.palette": "Παλέτα terminal:",
  "extensions.adds.workflow": "{n, plural, one {Workflow με # εντολή:} other {Workflow με # εντολές:}}",
  "extensions.adds.commands": "{n, plural, one {# αποθηκευμένη εντολή.} other {# αποθηκευμένες εντολές.}}",
  "extensions.adds.nothing": "Δεν προσθέτει τίποτα. Αντιγράφεται μαζί με τα υπόλοιπα.",
  "extensions.sheet.title": "Εγκατάσταση του {id} {version};",
  "extensions.sheet.adds": "Τι προσθέτει",
  "extensions.sheet.program": "Το πρόγραμμά της",
  "extensions.sheet.noProgram": "Το manifest της δεν κατονομάζει πρόγραμμα.",
  "extensions.sheet.files": "Τα αρχεία της",
  "extensions.sheet.off": "Απενεργοποιήσατε το {id}. Μένει ανενεργό μέχρι να το ενεργοποιήσετε.",
  "extensions.file.hash": "SHA-256 {hash}",
  "extensions.sheet.what":
    "{n, plural, one {Αυτό είναι το # αρχείο} other {Αυτά είναι και τα # αρχεία}} του φακέλου. Το Tervin τα αντιγράφει, και κανείς δεν τα έχει αξιολογήσει για εσάς. Αν ένα από τα αντίγραφα αλλάξει αργότερα, το Tervin σταματά να χρησιμοποιεί την επέκταση και σας ρωτά ξανά.",
  "extensions.sheet.from": "Από {address} στο commit {commit}.",
  "extensions.sheet.whatGit":
    "{n, plural, one {Αυτό είναι το # αρχείο} other {Αυτά είναι και τα # αρχεία}} σε εκείνο το commit. Το Tervin τα αντιγράφει, και κανείς δεν τα έχει αξιολογήσει για εσάς. Αν ένα από τα αντίγραφα αλλάξει αργότερα, το Tervin σταματά να χρησιμοποιεί την επέκταση και σας ρωτά ξανά.",
  "extensions.sheet.replaces":
    "Έχετε ήδη το {id}, και εκείνο το αντίγραφο δεν χρησιμοποιείται, οπότε το Tervin δεν συγκρίνει αυτά τα αρχεία με αυτό. Η εγκατάσταση το αντικαθιστά.",
  "extensions.sheet.digest":
    "SHA-256 σε κάθε όνομα, κάθε byte και ποια αρχεία μπορούν να εκτελεστούν: {digest}",
  "extensions.sheet.install": "Εγκατάσταση",
  "extensions.sheet.cancel": "Ακύρωση",
  "extensions.sheet.listed":
    "Αναγράφεται από τον κατάλογο στο {address}. Τα αρχεία ταιριάζουν με τα hash του καταλόγου. Κανείς δεν έχει αξιολογήσει τον κώδικα για εσάς.",
  "extensions.revoked":
    "Ο κατάλογος στο {by} ανακάλεσε αυτά τα αρχεία, όπως τον διάβασε το Tervin στις {when}. Ο λόγος που δίνει:",
  "extensions.revoked.on": "Την ενεργοποιήσατε ξανά.",
  "extensions.turnOn": "Ενεργοποίηση ξανά",
  "extensions.turnOn.label": "Ενεργοποίηση ξανά του {id}",
  "extensions.turnedOn":
    "Ενεργοποιήθηκε ξανά το {id}. Ένας νέος λόγος από κατάλογο το απενεργοποιεί πάλι. Το πρόγραμμά του, αν έχει, δεν ξεκίνησε.",
  "catalogues.title": "Κατάλογοι",
  "catalogues.about":
    "Ένας κατάλογος είναι μια υπογεγραμμένη λίστα επεκτάσεων που κάποιος διατηρεί σε δημόσιο repository Git. Το Tervin δεν έρχεται με κανέναν. Επικοινωνεί με μια διεύθυνση μόνο όταν πατήσετε κουμπί εδώ, οπότε ό,τι ανακαλεί ένας κατάλογος φτάνει σε εσάς μόνο όταν τον διαβάσετε ξανά.",
  "catalogues.loading": "Ανάγνωση των καταλόγων που προσθέσατε.",
  "catalogues.none": "Δεν υπάρχει κατάλογος στη λίστα.",
  "catalogues.unread": "Το Tervin δεν μπόρεσε να διαβάσει ποιους καταλόγους προσθέσατε.",
  "catalogues.address": "Διεύθυνση καταλόγου",
  "catalogues.look": "Ανάγνωση καταλόγου για προσθήκη",
  "catalogues.read": "Νέα ανάγνωση",
  "catalogues.read.label": "Νέα ανάγνωση του {address}",
  "catalogues.read.when":
    "Τελευταία ανάγνωση στις {when}. Η λίστα του έχει αριθμό {number}, με {n, plural, one {# επέκταση} other {# επεκτάσεις}}.",
  "catalogues.stopped": "Η ανάγνωση στις {when} διακόπηκε, και διατηρείται ό,τι είχε διαβαστεί πριν.",
  "catalogues.key": "Υπογεγραμμένη με {key}",
  "catalogues.search": "Αναζήτηση σε ονόματα και περιγραφές",
  "catalogues.listed":
    "Η καταχώριση δεν σημαίνει αξιολόγηση: ένας κατάλογος λέει πού βρίσκονται τα αρχεία μιας επέκτασης, και κανείς δεν έχει αξιολογήσει τον κώδικα για εσάς. Η λίστα δεν λέει τι εκτελεί πρόγραμμα. Αυτό το λέει η σελίδα που βλέπετε πριν από την εγκατάσταση.",
  "catalogues.found": "{n, plural, one {# επέκταση.} other {# επεκτάσεις.}}",
  "catalogues.found.first": "Σχεδιάζονται οι πρώτες {n}.",
  "catalogues.more": "Σχεδίαση {n} ακόμη",
  "catalogues.entry.from": "Από {repository}, καταχωρισμένη από {address}",
  "catalogues.install": "Εγκατάσταση",
  "catalogues.install.label": "Εγκατάσταση του {id} {version} από {address}",
  "catalogues.sheet.title": "Προσθήκη αυτού του καταλόγου;",
  "catalogues.sheet.key": "Η λίστα είναι υπογεγραμμένη με το κλειδί που έχει αυτό το αποτύπωμα:",
  "catalogues.sheet.means":
    "Συγκρίνετέ το με εκείνο που δημοσιεύει ο συντηρητής του κάπου αλλού. Το Tervin δεν γνωρίζει ποιανού κλειδί είναι. Από εδώ και πέρα διακόπτει κάθε ανάγνωση που βρίσκει άλλο κλειδί.",
  "catalogues.sheet.lists":
    "Η λίστα έχει αριθμό {number}, με {n, plural, one {# επέκταση} other {# επεκτάσεις}}.",
  "catalogues.sheet.add": "Προσθήκη",
  "extensions.from": "από {id}",
  "extensions.planChanged":
    "Τα αρχεία του {id} άλλαξαν αφού εμφανίστηκαν αυτές οι γραμμές. Δεν εκτελέστηκε τίποτα. Αυτές είναι οι γραμμές του τώρα.",
  "extensions.notice":
    "Η επέκταση {id} δεν χρησιμοποιείται. {why} Τη βρίσκετε στις Ρυθμίσεις, Για προχωρημένους, Επεκτάσεις.",
  "sidecars.unread": "Το Tervin δεν μπόρεσε να διαβάσει τα sidecar αυτού του έργου: {why}",
  "sidecars.none": "Το {project} δεν δηλώνει sidecar.",
  "sidecars.held": "Το Tervin Rules ρώτησε για την εκκίνηση του {name}. Απαντήστε στο φύλλο έγκρισης.",
  "sidecars.cwd": "Εκτελείται στο {cwd}",
  "sidecars.file": "{path}, αρχείο σε αυτό το repository, SHA-256 {sha}…",
  "sidecars.start": "Εκκίνηση",
  "sidecars.stop": "Διακοπή",
  "sidecars.log": "Αρχείο καταγραφής",
  "sidecars.log.whose": "Τα λόγια του ίδιου του {name}, όπως τα τύπωσε:",
  "sidecars.log.none": "Το Tervin δεν το έχει ξεκινήσει.",
  "contributions.title": "Από sidecar",
  "contributions.none": "Κανένα sidecar δεν έχει συνεισφέρει κάτι.",
  "contributions.from": "Από το sidecar {name}",
  "contributions.badge": "Από το sidecar {name}, σχετικά με {target}",
  "contributions.extension.title": "Τι εμφανίζει",
  "contributions.extension.from": "Από την επέκταση {name}",
  "contributions.extension.badge": "Από την επέκταση {name}, σχετικά με {target}",
  "contributions.said": "{from}: {text}",
  "contributions.said.warn": "{from}, ως προειδοποίηση: {text}",
  "contributions.more": "{n} ακόμη στις Ρυθμίσεις, Sidecar",
  "contributions.answer": "Απάντηση στην ερώτηση του {name}: {title}",
  "form.asks": "{name} ρωτά",
  "form.no_password": "Μην πληκτρολογήσετε εδώ κωδικό πρόσβασης. Αυτό πηγαίνει στο {name}.",
  "form.send": "Αποστολή στο {name}",
  "form.decline": "Άρνηση απάντησης",
  "form.choose": "Δεν επιλέχθηκε",
  "form.required": "Το πεδίο {label} χρειάζεται απάντηση για να μπορέσει να σταλεί.",
  "form.requiredMark": "(χρειάζεται απάντηση)",
  "form.whole": "Το {label} δέχεται ακέραιο αριθμό.",
  "form.number": "Το {label} δέχεται αριθμό.",
  "workspace.entry.panes": " · {n, plural, one {# πλαίσιο} other {# πλαίσια}}",
  "workspace.tag.notRunning": "δεν εκτελείται",
  "workspace.tag.notRunning.why": "Αυτός ο trigger δεν εκτελείται, οπότε δεν ταιριάζει με τίποτα.",
  "workspace.tag.offInFile": "ανενεργός στο αρχείο",
  "workspace.tag.offInFile.why":
    "Το αρχείο στο repository απενεργοποίησε αυτόν τον trigger. Δεν ταιριάζει με τίποτα.",
  "workspace.tag.outputAttached": "με συνημμένη έξοδο",
  "workspace.tag.outputAttached.why":
    "Αυτός ο trigger ζητά να σταλεί με εκείνο το prompt η έξοδος της εντολής στην οποία ταίριαξε.",
  "workspace.tag.noOutputAttached": "χωρίς συνημμένη έξοδο",
  "workspace.tag.noOutputAttached.why":
    "Δεν ζήτησε να επισυναφθεί η έξοδος της εντολής που ταίριαξε, και εκείνη η ενέργεια δεν κάνει τίποτα χωρίς αυτήν.",
  "workspace.tag.enabled": "ενεργοποιημένο",
  "workspace.tag.enabled.why": "Καλύπτεται από την απάντηση που καταγράφεται πιο κάτω.",
  "workspace.tag.notEnabled": "μη ενεργοποιημένο",
  "workspace.tag.notEnabled.why":
    "Το Tervin το βρήκε και δεν του έχει ειπωθεί ότι επιτρέπεται να χρησιμοποιηθεί. Ο trigger εξακολουθεί να ταιριάζει. Αυτή η ενέργεια δεν γίνεται.",
  "workspace.tag.found": "βρέθηκε · μη ενεργοποιημένο",
  "workspace.tag.found.why":
    "Το Tervin βρήκε αυτό το αρχείο και δεν του έχει ειπωθεί ότι επιτρέπεται να χρησιμοποιηθεί.",
  "workspace.tag.matchingNow": "ταιριάζει τώρα",
  "workspace.tag.matchingNow.why":
    "Μεταγλωττίστηκε στο άνοιγμα του έργου και ταιριάζει με την έξοδο αυτού του έργου. Η παρακάτω απάντηση αποφασίζει ανά ενέργεια.",
  "workspace.tag.unreadable": "δεν ήταν δυνατό να διαβαστεί",
  "workspace.tag.unreadable.why":
    "Το Tervin δεν μπόρεσε να διαβάσει αυτό το αρχείο, οπότε δεν υπάρχει κάτι εδώ για ενεργοποίηση.",
  "workspace.action.runs": "Εκτελεί",
  "workspace.action.startsThread": "Ξεκινά Thread",
  "workspace.action.highlight": "Επισημαίνει τη γραμμή",
  "workspace.action.notify": "Το λέει",
  "workspace.action.capture": "Το σημειώνει στο Block",
  "workspace.active.highlight":
    "Δεν εκτελείται: τίποτα σε αυτήν την έκδοση δεν επισημαίνει γραμμή μέσα σε πλαίσιο. Το σημάδι που αφήνει μια αντιστοιχία είναι η σημείωση στο Block της.",
  "workspace.active.notify":
    "Ήδη ενεργό: μία γραμμή στη στήλη ειδοποιήσεών σας με το όνομα αυτού του trigger από αυτό το αρχείο. Δεν εκτελεί τίποτα και δεν στέλνει τίποτα.",
  "workspace.active.capture": "Ήδη ενεργό: αυτό δεν εκτελεί τίποτα και δεν στέλνει τίποτα.",
  "workspace.reach.notebook.prose": "Μόνο κείμενο: αυτό το notebook δεν έχει κελιά εντολών.",
  "workspace.reach.notebook.cells": "Κελιά εντολών, που εκτελούνται ένα κάθε φορά από τον πίνακα Notebook.",
  "workspace.reach.savedCommands":
    "Εμφανίζονται εδώ και δεν υιοθετούνται: οι Αποθηκευμένες εντολές προσφέρουν όσες αποθηκεύσατε σε αυτό το μηχάνημα. Η ενεργοποίηση δεν τις προσθέτει εκεί.",
  "workspace.reach.layout":
    "Ανοίγει μόνο από εδώ, μέσω Review: εμφανίζει τον φάκελο και την εντολή κάθε πλαισίου, και αφαιρεί ό,τι το αρχείο κατονομάζει προς εκτέλεση, πριν ανοίξει οτιδήποτε, και δεν ανοίγει τίποτα μέχρι να πατήσετε Άνοιγμα εκεί. Η ανάγνωσή του χρειάζεται ενεργοποιημένο αυτόν τον φάκελο. Οι Συνδέσεις → Διαμορφώσεις εκκίνησης προσφέρουν μόνο όσες είναι αποθηκευμένες σε αυτό το μηχάνημα.",
  "workspace.layout.review": "Review",
  "workspace.reach.sidecars":
    "Προγράμματα που αυτό το έργο ζητά από το Tervin να διατηρεί σε εκτέλεση. Η ενεργοποίηση δεν ξεκινά κανένα: το καθένα ξεκινά μόνο όταν πατήσετε Εκκίνηση στις Ρυθμίσεις, Για προχωρημένους, Sidecar, με τον εξωτερικό έλεγχο ενεργό, και η γραμμή εντολής του πηγαίνει και πάλι στο Tervin Rules. Ό,τι στέλνει ένα sidecar στο δίκτυο είναι δικό του, και το Tervin δεν το παρακολουθεί.",
  "workspace.reach.routing":
    "Κανόνες που προτείνουν σε ποιον agent πηγαίνει ένα Task. Η ενεργοποίηση επιτρέπει στους ενεργούς κανόνες να διαλέγουν τον agent πριν από τους δικούς σας, ανάμεσα στα δικά σας προφίλ. Ένας κανόνας κατονομάζει ένα runtime και τίποτα άλλο, και δεν εκτελεί τίποτα.",
  "workspace.reach.policy":
    "Δεν καλύπτεται από την ενεργοποίηση αυτού του φακέλου. Οι Ρυθμίσεις, Εγκρίσεις λένε ποιοι από αυτούς τους κανόνες ισχύουν, και εκεί εγκρίνεται ένας κανόνας που επιτρέπει.",
  "workspace.reach.policy.allows":
    "{n, plural, one {# από αυτούς επιτρέπει, και ισχύει} other {# από αυτούς επιτρέπουν, και ισχύουν}} μόνο όσο έχετε εγκρίνει εκεί τα ακριβή byte αυτού του αρχείου.",
  "workspace.routing.keywords": "όταν το Task λέει",
  "workspace.routing.categories": "ή για την κατηγορία",
  "workspace.routing.off.why":
    "Το αρχείο στο repository απενεργοποίησε αυτόν τον κανόνα. Δεν διαλέγει τίποτα.",
  "workspace.routing.always": "ποτέ από μόνος του: χωρίς λέξη-κλειδί ή κατηγορία",
  "workspace.decision.rules":
    "{lines} και {n, plural, one {# κανόνα δρομολόγησης} other {# κανόνες δρομολόγησης}}",
  "workspace.reach.triggers":
    "Αυτοί ταιριάζουν τώρα με την έξοδο αυτού του έργου. Η ενεργοποίηση καλύπτει μόνο τις δύο ενέργειες που βγαίνουν από το πλαίσιο: την εκτέλεση εντολής, και την εκκίνηση Thread με συνημμένη την έξοδο της εντολής που ταίριαξε. Μια εντολή που εκτελεί ένας trigger πηγαίνει και πάλι στο Tervin Rules, όπως μια που πληκτρολογήσατε.",
  "workspace.stale":
    "Αυτά τα αρχεία άλλαξαν αφού τα ενεργοποιήσατε στις {when}, οπότε εκείνη η απάντηση δεν καλύπτει πια όσα βρίσκονται πιο πάνω. Τίποτα από εδώ δεν εκτελείται ούτε ξεκινά μέχρι να διαβαστεί ξανά.",
  "workspace.stale.matching":
    " {n, plural, one {# trigger του ταιριάζει} other {# trigger του ταιριάζουν}} ακόμη με την έξοδο αυτού του έργου, κάτι που δεν εκτελεί τίποτα.",
  "workspace.unattended.lead": "Τι ξεκινά η ενεργοποίηση χωρίς εσάς: ",
  "workspace.unattended.runs": "{n, plural, one {# εντολή} other {# εντολές}} που εκτελεί ένας trigger εδώ",
  "workspace.unattended.threads": "{n, plural, one {# Thread} other {# Thread}} που ξεκινά ένας trigger εδώ",
  "workspace.unattended.and": ", και ",
  "workspace.unattended.rules":
    ". Ένας trigger ενεργοποιείται όταν ένα μοτίβο ταιριάζει με την έξοδο αυτού του έργου, χωρίς να είναι κανείς παρών. Μια εντολή που εκτελεί τίθεται στο Tervin Rules όπως κάθε άλλη: σταματούν ό,τι κατονομάζει ένας κανόνας και ό,τι ο ταξινομητής θεωρεί επικίνδυνο, και επιτρέπουν τα υπόλοιπα χωρίς να ρωτήσουν.",
  "workspace.unattended.output":
    " Ένα Thread που ζητά επίσης να επισυναφθεί η έξοδος της εντολής που ταίριαξε στέλνει εκείνη την έξοδο σε όποιον agent το εκτελεί. Αυτό είναι το μόνο πράγμα σε αυτόν τον φάκελο που φεύγει από αυτό το μηχάνημα.",
  "workspace.decision.lines": "αυτές {n, plural, one {# γραμμή εντολής} other {# γραμμές εντολών}}",
  "workspace.decision.above": "όσα βρίσκονται πιο πάνω",
  "workspace.decision.notPolicy": "{lines}, όχι το policy.yaml",
  "workspace.decision.given":
    "Ενεργοποιήθηκε στις {when}, για ακριβώς {lines}. Οποιαδήποτε αλλαγή σε κάποιο από αυτά ρωτά ξανά.",
  "workspace.decision.pending":
    "Η ενεργοποίηση καταγράφει ότι διαβάσατε {lines}. Ένα workflow, ένα κελί notebook και μια διαμόρφωση εκκίνησης εξακολουθούν να ξεκινούν με το χέρι, και κάθε βήμα τους πηγαίνει στο Tervin Rules. Μια αλλαγή σε κάποιο από αυτά τα αρχεία ρωτά ξανά αντί να κληρονομεί αυτήν την απάντηση.",
  "workspace.decision.withdraw": "Ανάκληση",
  "workspace.decision.enable": "Ενεργοποίηση για αυτό το έργο",
  "keymap.scope.global": "Παντού",
  "keymap.scope.global.hint":
    "Ισχύει όπου κι αν βρίσκεται το πληκτρολόγιο, ακόμη και μέσα σε πλαίσιο. Ένας συνδυασμός εδώ δεν φτάνει ποτέ στο terminal.",
  "keymap.scope.terminal": "Σε πλαίσιο terminal",
  "keymap.scope.terminal.hint":
    "Ελέγχεται πριν από τις καθολικές συντομεύσεις όσο έχει την εστίαση ένα πλαίσιο, οπότε μια συντόμευση εδώ υπερισχύει μιας καθολικής με την ίδια μορφή αντί να συγκρούεται μαζί της.",
  "keymap.scope.overlay": "Όσο είναι ανοιχτή μια επικάλυψη",
  "keymap.scope.overlay.hint":
    "Η παλέτα, η αναζήτηση, οι Ρυθμίσεις και τα υπόλοιπα. Κρατούν ήδη το πληκτρολόγιο, οπότε εδώ το Escape είναι συντόμευση και ένα σκέτο γράμμα και πάλι όχι.",
  "keymap.scope.composer": "Σε πεδίο μηνύματος agent",
  "keymap.scope.composer.hint": "Το πλαίσιο prompt στην επιφάνεια Agents.",
  "keymap.scope.approval": "Σε πλαίσιο που δείχνει έγκριση",
  "keymap.scope.approval.hint":
    "Ένα πλαίσιο του οποίου ο agent περιμένει ένα αίτημα που το Tervin μπορεί ακόμη να σταματήσει. Τα πλήκτρα του terminal λειτουργούν και εδώ. Μόνο η άρνηση έχει συντόμευση: για να επιτρέψετε χρειάζεται πάτημα στην κάρτα.",
  "keymap.none.searchNext":
    "Τίποτα δεν το ενεργοποιεί. Το πέρασμα από τις αντιστοιχίες υπάρχει μόνο μέσα στην επικάλυψη αναζήτησης, με Enter και ⇧Enter.",
  "keymap.none.searchPrev":
    "Τίποτα δεν το ενεργοποιεί. Το ⇧Enter πηγαίνει προς τα πίσω μέσα στην επικάλυψη αναζήτησης.",
  "keymap.none.agentMode":
    "Τίποτα δεν το ενεργοποιεί, και δεν υπάρχει λειτουργία agent για εναλλαγή: ένα Thread εκτελείται με προφίλ agent, που ανοίγει με ⇧⌘P.",
  "keymap.component.composerSend":
    "Το χειρίζεται το ίδιο το πεδίο μηνύματος του Thread. Η αλλαγή συντόμευσης εδώ δεν το μετακινεί. Και το ⌘⏎ και το ⌃⏎ στέλνουν.",
  "keymap.component.agentInterrupt":
    "Το χειρίζεται το ίδιο το πεδίο μηνύματος του Thread. Η αλλαγή συντόμευσης εδώ δεν το μετακινεί. Το Escape διακόπτει τον γύρο μόνο στη native λειτουργία επεξεργασίας prompt, και μόνο όπου το runtime λέει ότι ένας γύρος μπορεί να διακοπεί. Στις λειτουργίες vim και emacs το κάνει το ⌘..",
  "keymap.component.composerRoute":
    "Το χειρίζεται το ίδιο το πεδίο μηνύματος του Thread. Η αλλαγή συντόμευσης εδώ δεν το μετακινεί. Και το ⌘I και το ⌃I αλλάζουν τη διαδρομή, και το χειριστήριο Agent | Terminal στο πεδίο μηνύματος είναι ο ίδιος διακόπτης με κλικ.",
  "keymap.sendText.empty":
    "Δεν υπάρχει κάτι για αποστολή. Γράψτε το κείμενο, μαζί με τις ακολουθίες διαφυγής.",
  "keymap.sendText.controlChar":
    "Το κείμενο περιέχει κυριολεκτικό χαρακτήρα ελέγχου, που η ετικέτα της συντόμευσης δεν μπορεί να δείξει. Γράψτε τον ως \\r, \n, \\t ή \\xHH.",
  "keymap.tabGoto.hint": "Η θέση της καρτέλας στη γραμμή, μετρώντας από το 1.",
  "keymap.tabGoto.refusal": "Το όρισμα είναι θέση καρτέλας: ακέραιος αριθμός, μετρώντας από το 1.",
  "keymap.hotkey.modifierOnly":
    "Αυτό είναι πλήκτρο τροποποίησης μόνο του, δηλαδή η αρχή ενός συνδυασμού και όχι συνδυασμός.",
  "keymap.hotkey.noModifier":
    "Μια καθολική συντόμευση χωρίς πλήκτρο τροποποίησης την κρατά το λειτουργικό σύστημα για κάθε εφαρμογή, οπότε το πλήκτρο θα έπαυε να φτάνει σε ό,τι πληκτρολογείτε. {advice}",
  "keymap.hotkey.unnameable":
    "Το Tervin δεν μπορεί να κατονομάσει αυτό το πλήκτρο στο λειτουργικό σύστημα. Χρησιμοποιήστε γράμμα, ψηφίο, πλήκτρο λειτουργίας, βέλος ή πλήκτρο στίξης.",
  "keymap.advice.apple": "Προσθέστε Command, Control ή Option.",
  "keymap.advice.other": "Προσθέστε Control ή Alt.",
  "keymap.terminal.tab": "Το Tab συμπληρώνει μια λέξη σε zsh και fish.",
  "keymap.terminal.escape": "Το Escape είναι πάτημα από το οποίο εξαρτώνται το vim και το readline.",
  "keymap.terminal.enter": "Το Enter εκτελεί την εντολή.",
  "keymap.terminal.backspace": "Το Backspace επεξεργάζεται τη γραμμή εντολής.",
  "disclosure.note.guided": "Μία πρόταση σε απλή γλώσσα κάτω από μια εντολή, και καμία δεύτερη.",
  "disclosure.note.standard": "Η προεπιλογή. Εξηγήσεις όπου μια επιφάνεια έχει να δώσει.",
  "disclosure.note.expert":
    "Χωρίς επεξηγηματικό κείμενο, και χωρίς επιβεβαίωση που δεν αφορά την ασφάλεια. Οι επιβεβαιώσεις ασφαλείας μένουν: κανένα επίπεδο στο Tervin δεν αφαιρεί κάποια.",
  "disclosure.readsToday":
    "Μία επιφάνεια διαβάζει το επίπεδο: στο Guided, ένα Block έχει κάτω από την εντολή μία πρόταση όπου ο ταξινομητής του Tervin έχει μία, και καμία όπου δεν έχει. Τίποτα άλλο δεν αλλάζει ακόμη. Το Expert δεν αφαιρεί κείμενο, και κανένα επίπεδο δεν αφαιρεί επιβεβαίωση ασφαλείας.",
  "ledger.unread":
    "Δεν ήταν δυνατό να διαβαστεί το Ledger: αυτό το παράθυρο δεν μπόρεσε να ρωτήσει, κάτι που δεν λέει τίποτα για το τι εκτελέστηκε. {detail}",
  "ledger.reading": "Ανάγνωση του Ledger…",
  "ledger.actor.you": "Εσείς, σε προτροπή σε αυτό το μηχάνημα.",
  "ledger.actor.agent": "Γύρος agent. Το runtime αποκάλεσε τον εαυτό του {id}.",
  "ledger.actor.trigger": "Ένας trigger που διαμορφώσατε, με όνομα {name}.",
  "ledger.actor.external":
    "Κάτι έξω από το Tervin που αποκάλεσε τον εαυτό του {tool}. Ένα socket δεν μπορεί να αποδείξει ποιος συνδέθηκε σε αυτό.",
  "ledger.actor.sidecar":
    "Το sidecar {name} από το .tervin/ αυτού του έργου, που ξεκίνησε το Tervin: το αίτημα έφερε το nonce που του έδωσε το Tervin. Μια διεργασία που εκτελείται ως εσείς και διάβασε το περιβάλλον του sidecar θα είχε το ίδιο nonce.",
  "ledger.actor.extension":
    "Το πρόγραμμα της επέκτασης {id}, που ζητήσατε να ξεκινήσει. Αυτό το αποφάσισε το Tervin Rules, και το Tervin δεν σταματά ό,τι κάνει το πρόγραμμα από μόνο του.",
  "ledger.actor.unresolved":
    "Το Tervin δεν μπόρεσε να καταλάβει ποιος το εκτέλεσε. Εκτελέστηκε σε πλαίσιο που άνοιξε για Thread, και καμία αποστολή που είδε το Tervin δεν αντιστοιχίστηκε με αυτό.",
  "ledger.actor.unreadable":
    "Ένας δράστης που αυτή η έκδοση δεν μπορεί να διαβάσει. Το ποιος το εκτέλεσε δεν είναι γνωστό εδώ.",
  "ledger.gate.unreadable":
    "Ένα gate που αυτή η έκδοση δεν μπορεί να διαβάσει. Τίποτα εδώ δεν λέει αν θα μπορούσε να το είχε σταματήσει.",
  "ledger.gate.held": "Το Tervin το κράτησε πριν εκτελεστεί και περίμενε απάντηση.",
  "ledger.gate.observed": "Το Tervin το είδε και δεν μπορούσε να το σταματήσει. Καταγράφεται, δεν εγκρίθηκε.",
  "ledger.gate.ungated":
    "Κανένας κανόνας δεν ρώτησε για αυτό, οπότε τίποτα δεν το κράτησε. Αυτό δεν είναι το ίδιο με το να το επιτρέψει.",
  "ledger.column.stoppable": "Αν το Tervin το κράτησε πριν εκτελεστεί, ή απλώς το είδε να περνά.",
  "ledger.when.unrecorded": "Το Tervin δεν κατέγραψε πότε ξεκίνησε.",
  "ledger.filter.notYou": "Agent, trigger και οτιδήποτε έξω από το Tervin.",
  "ledger.filter.couldntStop": "Το Tervin τα είδε να περνούν και δεν θα μπορούσε να τα αποτρέψει.",
  "ledger.filter.stopped": "Έγινε άρνηση πριν εκτελεστεί, ή διακόπηκε στη μέση.",
  "ledger.controls.label": "Περιορισμός του Ledger",
  "ledger.search.label": "Περιορισμός του Ledger με κείμενο",
  "ledger.search.placeholder": "περιορισμός με εντολή, ποιος την εκτέλεσε ή φάκελο",
  "ledger.count": "εμφανίζονται {shown} από {loaded} · νεότερα πρώτα",
  "ledger.count.paged":
    "εμφανίζονται {shown} από {loaded} · νεότερα πρώτα · τα νεότερα {limit}, όσο φτάνει αυτή η λίστα",
  "ledger.thread.open": "Thread",
  "ledger.thread.why":
    "Άνοιγμα της καταγραφής του Tervin για τη συνεδρία agent κάτω από την οποία έχει καταχωριστεί αυτή η εκτέλεση: τα prompt της, όσα άλλαξε και όσα απορρίφθηκαν.",
  "ledger.thread.gone":
    "Αυτό το Thread δεν βρίσκεται πια σε αυτόν τον χώρο εργασίας. Η διατήρηση δεδομένων καθαρίζει το ιστορικό των agent, και μια γραμμή του Ledger ζει περισσότερο από όσα κατονομάζει.",
  "ledger.back": "Πίσω στο Ledger",
  "ledger.seal.check": "Έλεγχος της σφραγίδας",
  "ledger.seal.checking": "Έλεγχος…",
  "ledger.seal.checkRunning": "η διάσχιση εκτελείται",
  "ledger.seal.export": "Εξαγωγή του Ledger",
  "ledger.seal.exportRefused":
    "Καμία διαδρομή δεν εξάγει ολόκληρο το Ledger. Ένα ίχνος μπορεί να αντιγραφεί στα Run, ως Markdown ή ως ανυπόγραφη δήλωση in-toto.",
  "ledger.seal.state.checking": "έλεγχος σφραγίδας",
  "ledger.seal.detail.checking": "διάσχιση κάθε γραμμής",
  "ledger.seal.why.checking": "Τίποτα δεν έχει επαληθευτεί μέχρι να τελειώσει η διάσχιση.",
  "ledger.seal.state.unchecked": "η σφραγίδα δεν ελέγχθηκε",
  "ledger.seal.detail.unchecked": "τίποτα δεν το διέσχισε",
  "ledger.seal.why.unchecked":
    "Τίποτα δεν επαλήθευσε αυτό το αρχείο σε αυτό το παράθυρο. Μια σφραγίδα που δεν ελέγχθηκε δεν είναι άθικτη σφραγίδα.",
  "ledger.seal.state.intact": "η σφραγίδα ελέγχθηκε",
  "ledger.seal.detail.empty": "το Ledger είναι άδειο",
  "ledger.seal.detail.walked": "{n, plural, one {διασχίστηκε # γραμμή} other {διασχίστηκαν # γραμμές}}",
  "ledger.seal.why.intact": "Η σφραγίδα κάθε γραμμής συμφωνεί με την προηγούμενη γραμμή.",
  "ledger.seal.state.broken": "σπασμένη σφραγίδα",
  "ledger.seal.detail.broken": "η γραμμή {seq} δεν συμφωνεί",
  "ledger.seal.why.broken": "Μια γραμμή δεν ταιριάζει με τη δική της σφραγίδα.",
  "ledger.seal.state.unsealable": "η σφραγίδα δεν μπορεί να κριθεί",
  "ledger.seal.detail.unsealable": "η γραμμή {seq} δεν μπορεί να σφραγιστεί",
  "ledger.seal.why.unsealable":
    "Μια γραμμή περιέχει το byte με το οποίο η σφραγίδα χωρίζει τα πεδία, οπότε τίποτα δεν μπορεί να πει αν άλλαξε.",
  "ledger.seal.state.unreadable": "η σφραγίδα δεν διαβάζεται",
  "ledger.seal.detail.unreadable": "η γραμμή {seq} δεν μπορεί να διαβαστεί",
  "ledger.seal.why.unreadable":
    "Μια γραμμή περιέχει gate, αποτέλεσμα ή δράστη που αυτή η έκδοση δεν μπορεί να διαβάσει, οπότε η σφραγίδα της δεν μπορεί να ελεγχθεί εδώ.",
  "ledger.unreadable": "μη αναγνώσιμο",
  "ledger.seal.state.endMismatch": "το τέλος δεν ταιριάζει",
  "ledger.seal.detail.endMismatch": "η τελευταία γραμμή δεν είναι το καταγεγραμμένο τέλος",
  "ledger.seal.why.endMismatch":
    "Κάθε παρούσα γραμμή συμφωνεί με την προηγούμενη, και η καταγραφή του Ledger για την τελευταία γραμμή του λείπει ή κατονομάζει άλλο τέλος.",
  "ledger.endMismatch.empty": "Το τέλος δεν ταιριάζει: {detail}.",
  "ledger.endMismatch":
    "Το τέλος δεν ταιριάζει: {detail}. {n, plural, one {Η # παρούσα γραμμή επαληθεύεται.} other {Οι # παρούσες γραμμές επαληθεύονται.}}",
  "ledger.intact.empty": "Δεν υπάρχουν γραμμές. Ένα άδειο Ledger είναι άθικτο.",
  "ledger.intact.walked":
    "{n, plural, one {Διασχίστηκε # run. Η σφραγίδα του ταιριάζει.} other {Διασχίστηκαν και τα # run. Κάθε σφραγίδα ταιριάζει με την προηγούμενη γραμμή.}}",
  "ledger.row.seal": "Γραμμή {seq}, σφραγίδα {hash}",
  "ledger.intact.head":
    "Η τελευταία γραμμή που διασχίστηκε είναι η {seq}, σφραγίδα {hash}. Γραμμές που κόπηκαν από το τέλος μαζί με την καταγραφή του τέλους του Ledger δεν θα μπορούσαν να διακριθούν από εδώ.",
  "ledger.broken":
    "Η γραμμή {seq} δεν συμφωνεί: {detail} {n, plural, one {Η # γραμμή πριν από αυτήν επαληθεύεται.} other {Οι # γραμμές πριν από αυτήν επαληθεύονται.}}",
  "ledger.unsealable":
    "Η γραμμή {seq} δεν μπορεί να σφραγιστεί: {detail} {n, plural, one {Η # γραμμή πριν από αυτήν επαληθεύεται.} other {Οι # γραμμές πριν από αυτήν επαληθεύονται.}}",
  "ledger.row.refusal": "{by}: {detail}",
  "ledger.row.refusal.why": "Τι λέει το αρχείο ελέγχου για αυτήν την άρνηση. Η σφραγίδα δεν το καλύπτει.",
  "ledger.row.does":
    "Πληκτρολογεί αυτό στην προτροπή του εστιασμένου πλαισίου. Δεν στέλνεται Return μαζί του. Ισχύουν οι συντομεύσεις πλήκτρων του shell σας.",
  "ledger.fill.noPane": "Κανένα πλαίσιο δεν έχει την εστίαση, οπότε δεν υπάρχει πού να μπει η εντολή.",
  "ledger.fill.noShell":
    "Το εστιασμένο πλαίσιο δεν έχει shell που να φτάνει αυτό το παράθυρο, οπότε δεν πληκτρολογήθηκε τίποτα.",
  "ledger.nomatch.lead": "Κανένα run δεν ταιριάζει με αυτό.",
  "ledger.nomatch.way":
    "{n, plural, one {Η μοναδική γραμμή που φόρτωσε αυτό το παράθυρο δεν είναι αυτή.} other {Καμία από τις # γραμμές που φόρτωσε αυτό το παράθυρο δεν είναι αυτή.}}",
  "ledger.nomatch.clear": "Καθαρισμός της αναζήτησης και των φίλτρων",
  "history.list.commands": "Ιστορικό",
  "history.list.prompts": "Prompt",
  "history.controls.label": "Αναζήτηση και περιορισμός του ιστορικού",
  "history.count.noMatches": "Καμία αντιστοιχία",
  "history.count.nothingCaptured": "Δεν έχει καταγραφεί τίποτα ακόμη",
  "history.count.blocks": "{n, plural, one {# Block} other {# Block}}",
  "history.count.shownOf": "{shown} από {matched} Block",
  "history.count.running": "{n} εκτελούνται",
  "history.count.searches": "αναζητά σε κείμενο εντολών, έξοδο και σημειώσεις",
  "history.count.capped":
    "οι {n} νεότερες αντιστοιχίες. Το ερώτημα σταματά εκεί, οπότε μπορεί να υπάρχουν παλιότερες πέρα από αυτές",
  "history.filter.all": "Όλα",
  "history.filter.all.hint":
    "Κάθε εντολή που επέστρεψε αυτό το ερώτημα, χωρίς κάποιο φίλτρο να την περιορίζει",
  "history.filter.failed": "Αποτυχημένες",
  "history.filter.failed.hint": "Μόνο εντολές που τερματίστηκαν με μη μηδενικό κωδικό ή παρήγαγαν σφάλματα",
  "history.filter.slow": "Αργές",
  "history.filter.slow.hint":
    "Μόνο εντολές που διήρκεσαν ένα δευτερόλεπτο ή περισσότερο, όπου η διάρκεια στη γραμμή παύει να είναι σε millisecond",
  "history.filter.noted": "Με σημείωση",
  "history.filter.noted.hint": "Μόνο εντολές στις οποίες γράψατε σημείωση",
  "history.filter.bookmarked": "Με σελιδοδείκτη",
  "history.filter.bookmarked.hint": "Οι εντολές που κρατήσατε σκόπιμα",
  "history.filter.thisProject": "Αυτό το έργο",
  "history.filter.thisProject.hint": "Μόνο εντολές που εκτελέστηκαν στο έργο που είναι τώρα ανοιχτό",
  "history.filter.tag": "Εμφάνιση μόνο των Block με ετικέτα {name}",
  "history.filter.host": "Host",
  "history.filter.host.hint":
    "Μόνο εντολές που καταγράφηκαν σε ένα μηχάνημα. Ένα Block του οποίου ο host δεν αναφέρθηκε εμφανίζεται ως άγνωστος και δεν μπορεί να επιλεγεί εδώ.",
  "history.filter.host.all": "Όλοι οι host",
  "history.search.placeholder": "Αναζήτηση σε εντολές, έξοδο και σημειώσεις",
  "history.search.label": "Αναζήτηση στο ιστορικό",
  "history.stat.blocks": "Block",
  "history.stat.failures": "Αποτυχίες",
  "history.stat.withTests": "Με αποτελέσματα τεστ",
  "history.stat.outputStored": "Αποθηκευμένη έξοδος",
  "history.stat.truncated": "Περικομμένα",
  "history.stat.truncated.hint":
    "Η έξοδος ξεπέρασε το ενσωματωμένο όριο και γράφτηκε στον δίσκο. Η ανάπτυξη μιας γραμμής φέρνει ολόκληρη την έξοδο.",
  "history.notes":
    "Η αναζήτηση γίνεται και στις σημειώσεις. Ανοίξτε ένα Block και γράψτε μία, και οι λέξεις που διαλέξατε θα το βρουν αργότερα ακόμη και όταν τίποτα στην έξοδο δεν τις περιέχει.",
  "history.about.show": "Εμφάνιση του συνόλου αυτών των αποτελεσμάτων",
  "history.about.hide": "Απόκρυψη του συνόλου αυτών των αποτελεσμάτων",
  "history.group.today": "Σήμερα",
  "history.group.yesterday": "Χθες",
  "history.group.noProject": "δεν καταγράφηκε έργο",
  "history.group.why":
    "Ένα πλαίσιο, σε ένα branch, σε μία ημέρα. Μια εντολή που εκτελέστηκε αλλού, ή μετά τα μεσάνυχτα, ξεκινά την επόμενη ομάδα.",
  "history.view.commands": "Εντολές",
  "history.view.commands.hint": "Κάθε εντολή που εκτελέσατε, με αναζήτηση στην έξοδό της",
  "history.view.prompts": "Prompt",
  "history.view.prompts.hint": "Όσα ζητήσατε από έναν agent, και όσα απάντησε",
  "history.detail.narrow":
    "Το παράθυρο είναι πολύ στενό για τον επιθεωρητή, οπότε μια γραμμή ανοίγει μέσα στη λίστα.",
  "history.detail.closed": "Ο επιθεωρητής είναι κλειστός, οπότε μια γραμμή ανοίγει μέσα στη λίστα.",
  "history.detail.request": "Ο επιθεωρητής κρατά ένα αίτημα άδειας, οπότε μια γραμμή ανοίγει μέσα στη λίστα.",
  "block.noCommand": "(δεν καταγράφηκε εντολή)",
  "block.noExitStatus": "δεν αναφέρθηκε κατάσταση εξόδου",
  "block.noExitStatus.why": "Το runtime ανέφερε το αποτέλεσμα αλλά όχι κατάσταση εξόδου",
  "block.truncated.shell": "η έξοδος περικόπηκε στο όριο καταγραφής",
  "block.truncated.agent":
    "μόνο απόσπασμα: ένα περιορισμένο δείγμα από το runtime, όχι ολόκληρο το αρχείο καταγραφής",
  "host.unknown": "μηχάνημα που το Tervin δεν μπορεί να κατονομάσει",
  "block.host.recorded": "Καταγράφηκε στο {host}",
  "block.host.unknown":
    "Δεν καταγράφηκε host για αυτό το Block. Το Tervin δεν γνωρίζει σε ποιο μηχάνημα εκτελέστηκε, και δεν υποθέτει αυτό.",
  "gate.stoppable": "μπορεί να σταματήσει",
  "gate.unstoppable": "δεν μπορεί να σταματήσει",
  "inbox.label": "Αποφάσεις που σας περιμένουν",
  "inbox.count": "{n, plural, one {# απόφαση σας περιμένει} other {# αποφάσεις σας περιμένουν}}",
  "inbox.order": "ταξινομημένες κατά το τι φτάνουν",
  "inbox.held": "σε αναμονή {age}",
  "inbox.gate.stoppable.why":
    "Το Tervin κρατά αυτήν την ενέργεια και δεν θα την εκτελέσει μέχρι να απαντήσετε.",
  "inbox.gate.unstoppable.why":
    "Το Tervin είδε αυτήν την ενέργεια και δεν μπορεί να την κρατήσει. Η απάντησή σας καταγράφεται σε αυτήν.",
  "inbox.reach.named":
    "{n, plural, one {# κατονομαζόμενη διαδρομή, η ευρύτερη} other {# κατονομαζόμενες διαδρομές, η ευρύτερη}}",
  "inbox.reach.none": "Το Tervin δεν βρήκε διαδρομές εδώ, οπότε δεν είναι γνωστό πού φτάνει.",
  "inbox.reach.none.why":
    "Το blast_radius διαβάζει μια γραμμή εντολής για τις διαδρομές που κατονομάζει. Αυτό το αίτημα δεν έχει καμία που να μπορούσε να διαβάσει.",
  "inbox.observed": "Το Tervin δεν θα μπορούσε να το σταματήσει. Η απάντηση καταγράφει τι αποφασίσατε.",
  "inbox.tooLate":
    "Ο agent έπαψε να περιμένει αυτό. Η απάντησή σας καταγράφεται και πάλι και δημιουργεί όποια άδεια επιλέξετε.",
  "inbox.detail": "Λεπτομέρεια",
  "inbox.detail.why": "Κατηγορίες κινδύνου, παρενέργειες, κάθε διαδρομή που κατονομάζει και τι ακολουθεί.",
  "inbox.detail.elsewhere": "Το φύλλο απαντά στο αίτημα που τέθηκε πρώτο, όχι σε αυτό. Απαντήστε το εδώ.",
  "approval.notConfirmed.reEvaluate":
    "Το αρχικό αίτημα απορρίφθηκε. Την επεξεργασμένη γραμμή μπορεί να την εκτελέσει μόνο ένα workflow, notebook ή trigger που εκτελείται, και πρέπει πρώτα να περάσει από το Tervin Rules.",
  "approval.notConfirmed.unknown": "Δεν εκκρεμεί πια: το απάντησε κάτι άλλο. Εδώ δεν αποφασίστηκε τίποτα.",
  "approval.notConfirmed.unconfirmed":
    "Το Touch ID δεν το επιβεβαίωσε, οπότε δεν αποφασίστηκε τίποτα. Η ενέργεια δεν εκτελέστηκε και το αίτημα περιμένει ακόμη. Πατήστε ξανά την ίδια απάντηση για να δοκιμάσετε πάλι.",
  "approval.notConfirmed.notNow":
    "Αυτό δεν μπορούσε να απαντηθεί τώρα, οπότε δεν αποφασίστηκε τίποτα. Η ενέργεια δεν εκτελέστηκε και ο agent περιμένει ακόμη. Η ειδοποίηση λέει γιατί.",
  "approval.notConfirmed.unavailable":
    "Το Tervin δεν μπόρεσε να ζητήσει δακτυλικό αποτύπωμα, οπότε δεν αποφασίστηκε τίποτα. Η ενέργεια δεν εκτελέστηκε και το αίτημα περιμένει ακόμη. Οι Ρυθμίσεις → macOS → Ασφάλεια και σύστημα λένε τι ανέφερε αυτός ο Mac, και αν απενεργοποιήσετε εκεί το «Απαίτηση δακτυλικού αποτυπώματος» αυτά απαντώνται πάλι στο φύλλο.",
  "approval.notConfirmed.undelivered":
    "Ο agent είχε πάψει να περιμένει αυτήν την απάντηση, οπότε δεν την άκουσε και δεν εκτελέστηκε τίποτα με αυτήν.",
  "approval.notConfirmed.onceOnly":
    "Το Tervin δεν δέχτηκε εκείνη την απάντηση, οπότε δεν αποφασίστηκε τίποτα, και το αίτημα περιμένει ακόμη.",
  "approval.onceOnly":
    "Αυτός ο agent ενεργεί απευθείας με την απάντηση του Tervin, οπότε αυτό το ένα αίτημα μπορεί να επιτραπεί μία φορά ή να απορριφθεί, και από αυτό δεν δημιουργείται τίποτα μόνιμο.",
  "approval.where.inspector": "τον επιθεωρητή",
  "approval.where.queue": "την ουρά",
  "approval.risk": "Κίνδυνος {level}",
  "approval.position": "1 από {n}",
  "approval.heading.required": "Απαιτείται έγκριση",
  "approval.heading.observed": "Η ενέργεια παρατηρήθηκε",
  "approval.held": "Κρατείται ώσπου να απαντήσετε. Η άρνηση πράγματι αρνείται.",
  "approval.heldPast": "Κρατήθηκε περιμένοντας την απάντησή σας, και η προθεσμία του πέρασε.",
  "approval.observed": "Το Tervin δεν θα μπορούσε να το σταματήσει, και η απάντηση δεν το αναιρεί.",
  "approval.action.label": "η γραμμή που θα εκτελεστεί",
  "approval.action.claim": "όπως θα εκτελεστεί: μια μεταβλητή εμφανίζεται ως έχει, ποτέ η τιμή της",
  "approval.action.writtenOut": "Ολογράφως, με κάθε αόρατο χαρακτήρα κατονομασμένο:",
  "approval.external.who": "εξωτερικό εργαλείο",
  "inbox.attach.sheetOnly":
    "Μια ανάγνωση προεπισκόπησης επισυνάπτεται μόνο από το φύλλο έγκρισης, που δείχνει τη διεύθυνση από την οποία λήφθηκε.",
  "inbox.external.sheetOnly":
    "Μια εντολή από έξω επιτρέπεται μόνο από το φύλλο έγκρισης, όπου κάθε χαρακτήρας της είναι γραμμένος ολογράφως.",
  "approval.external.claim":
    "Το όνομα είναι αυτό με το οποίο αποκαλεί τον εαυτό του το εργαλείο μέσω του socket ελέγχου. Το Tervin δεν μπορεί να το ελέγξει.",
  "approval.external.onceOnly":
    "Μια εντολή από έξω εκτελείται μόνο με την απάντησή σας εδώ: μία φορά, ακριβώς όπως εμφανίζεται, ή καθόλου. Από αυτήν δεν δημιουργείται τίποτα μόνιμο.",
  "approval.section.why": "Γιατί σας ρωτούν",
  "approval.section.affects": "Τι επηρεάζει",
  "approval.section.sideEffects": "Αναμενόμενες παρενέργειες",
  "approval.section.pointed": "Πού στοχεύει",
  "approval.leavesWorktree": "Αυτό φτάνει έξω από το αντίγραφο του repo που δόθηκε σε αυτό το Thread.",
  "approval.tooLate.lead": "Ο agent έπαψε να περιμένει αυτό.",
  "approval.tooLate.rest":
    "Η απάντηση εξακολουθεί να καταγράφει την απόφασή σας και δημιουργεί όποια άδεια επιλέξετε, αλλά δεν μπορεί να σταματήσει την ενέργεια που έχει ήδη αφεθεί να γίνει.",
  "approval.cannotStop.lead": "Το Tervin δεν μπορεί να σταματήσει αυτήν την ενέργεια.",
  "approval.cannotStop.rest":
    "Την εκτελεί το ίδιο το runtime του agent και αποφασίζει τις δικές του άδειες. Το Tervin την ταξινόμησε και την κατέγραψε, και μπορεί να σταματήσει όλο το Thread, αλλά η άρνηση εδώ δεν σταματά αυτήν. Αυτό δεν είναι sandbox.",
  "approval.matchedRule": "Κανόνας που ταίριαξε: {rule}",
  "approval.deciding": "Καταγραφή της απόφασής σας…",
  "approval.answerable.label": "Μπορεί να απαντηθεί από",
  "approval.answerable.window": "αυτό το παράθυρο",
  "approval.answerable.socket":
    "αυτό το παράθυρο, και το tervin ctl answer, που μπορεί μόνο να το απορρίψει (ο εξωτερικός έλεγχος είναι ενεργός)",
  "approval.refusedVia": "Έγινε άρνηση μέσω {tool}.",
  "approval.refusedVia.audit": "Έλεγχος",
  "approval.defer.held":
    "Δεν αποφασίζεται τίποτα. Το αίτημα μένει εκκρεμές και η ενέργεια μένει μπλοκαρισμένη. Απαντάτε από {where}.",
  "approval.defer.observed":
    "Δεν αποφασίζεται τίποτα. Το αίτημα μένει εκκρεμές και μεταφέρεται σε {where}. Το Tervin δεν θα μπορούσε να σταματήσει αυτήν την ενέργεια σε καμία περίπτωση.",
  "approval.defer.label": "Απάντηση από {where}",
  "approval.edit.why":
    "Απορρίπτει την αρχική γραμμή. Την επεξεργασμένη μπορεί να την εκτελέσει μόνο ένα workflow, notebook ή trigger που εκτελείται, και πρέπει πρώτα να περάσει από το Tervin Rules. Το αίτημα ενός agent δεν μπορεί να υποστεί επεξεργασία: το runtime του δεν έχει τρόπο να λάβει άλλη εντολή.",
  "approval.edit.label": "Εκτέλεση της επεξεργασμένης γραμμής αν την επιτρέπει το Tervin Rules",
  "approval.allowOnce": "Επιτρέπεται μία φορά",
  "approval.attachOnce": "Επισύναψη μία φορά",
  "approval.refuseAttach": "Άρνηση",
  "approval.acknowledge": "Επιβεβαίωση",
  "approval.allowTask": "Επιτρέπεται για αυτό το task",
  "approval.acknowledgeTask": "Επιβεβαίωση για αυτό το task",
  "approval.allowWorkspace": "Επιτρέπεται για αυτόν τον χώρο εργασίας",
  "approval.acknowledgeWorkspace": "Επιβεβαίωση για αυτόν τον χώρο εργασίας",
  "approval.workspace.why": "Ισχύει μόνο για αυτήν ακριβώς την ενέργεια, όχι για παρόμοιες",
  "approval.dontRun": "Να μην εκτελεστεί",
  "approval.recordRefusal": "Καταγραφή άρνησης",
  "approval.alwaysDeny": "Να απορρίπτεται πάντα",
  "approval.alwaysDeny.why":
    "Αρνείται αυτό και προσθέτει κανόνα που αρνείται αυτήν τη γραμμή από εδώ και πέρα, όπως κι αν είναι τα κενά της και όποιος κι αν ρωτήσει. Μπορείτε να τον αφαιρέσετε στις Ρυθμίσεις.",
  "approval.alwaysDeny.name": "Πάντα απορρίπτεται, από έγκριση",
  "approval.alwaysDeny.reason": "Ο χρήστης αρνείται αυτό πάντα.",
  "deck.group.waiting": "Σας περιμένουν",
  "deck.group.working": "Εργάζονται",
  "deck.group.failed": "Απέτυχαν",
  "deck.group.done": "Ολοκληρώθηκαν",
  "deck.group.idle": "Αδρανείς ή άγνωστοι",
  "deck.group.heading": "{heading} · {n}",
  "deck.background.label": "Τι κάνει το ίδιο το Tervin",
  "deck.background.heading": "Παρασκήνιο · {n}",
  "deck.background.line": "Τίποτα από αυτά δεν είναι agent και τίποτα δεν σας περιμένει.",
  "deck.heading.reading": "Ανάγνωση όσων έχει εκτελέσει αυτό το έργο",
  "deck.heading.unread": "Δεν ήταν δυνατό να διαβαστεί τι έχει εκτελέσει αυτό το έργο",
  "deck.heading.none": "Κανένας agent ακόμη",
  "deck.heading.waiting":
    "{waiting} από {total, plural, one {# agent} other {# agent}} {waiting, plural, one {σας χρειάζεται} other {σας χρειάζονται}}",
  "deck.heading.calm":
    "{n, plural, one {# agent, κανένας δεν σας περιμένει} other {# agent, κανένας δεν σας περιμένει}}",
  "deck.newThread.why": "Εκκίνηση Thread, αφήνοντας όποιο εκτελείται να συνεχίσει",
  "deck.newThread.whyChord": "Εκκίνηση Thread, αφήνοντας όποιο εκτελείται να συνεχίσει ({chord})",
  "deck.forgetAll": "Καθαρισμός ιστορικού",
  "deck.forgetAll.why": "Διαγραφή κάθε καταγεγραμμένου Thread. Τα Block δεν αγγίζονται.",
  "deck.forgetAll.confirm":
    "{n, plural, one {Να διαγραφεί # καταγεγραμμένο Thread; Το χρονολόγιό του φεύγει. Τα Block που παρήγαγε μένουν.} other {Να διαγραφούν # καταγεγραμμένα Thread; Τα χρονολόγιά τους φεύγουν. Τα Block που παρήγαγαν μένουν.}}",
  "deck.forgetAll.confirmAtLeast":
    "Να διαγραφούν όλα τα καταγεγραμμένα Thread, {n} ή περισσότερα; Τα χρονολόγιά τους φεύγουν. Τα Block που παρήγαγαν μένουν.",
  "deck.forgetAll.do": "Διαγραφή τους",
  "deck.forgetAll.cancel": "Ακύρωση",
  "deck.filter.placeholder": "Φιλτράρισμα κατά τίτλο, runtime ή φάκελο",
  "deck.filter.label": "Φιλτράρισμα Thread",
  "deck.filter.count": "{shown} από {total}",
  "deck.filter.clear": "Καθαρισμός",
  "deck.filter.clear.why": "Εμφάνιση ξανά όλων των Thread",
  "deck.decisions": "{n, plural, one {# απόφαση} other {# αποφάσεις}}",
  "deck.decisions.why":
    "{decisions, plural, one {# απόφαση} other {# αποφάσεις}} σε {threads, plural, one {# Thread σε αναμονή} other {# Thread σε αναμονή}}, μαζί με όσες δεν ανήκουν σε κανένα Thread",
  "deck.rename": "Μετονομασία",
  "deck.rename.label": "Μετονομασία του {title}",
  "deck.rename.why": "Δώστε στο «{title}» ένα δικό σας όνομα",
  "deck.title.why": "{title}\nΔιπλό κλικ για μετονομασία",
  "deck.age.why": "Από το τελευταίο συμβάν αυτού του Thread",
  "deck.interrupted": "δεν επέζησε της επανεκκίνησης · ήταν {doing}",
  "deck.interrupted.why":
    "Αυτό το Thread δεν επέζησε της επανεκκίνησης. Ο agent εκτελούνταν ως θυγατρική διεργασία του παραθύρου που έκλεισε, οπότε δεν έμεινε κάτι για επανασύνδεση. Ήταν {doing}{where}.",
  "deck.interrupted.in": " στο {cwd}",
  "deck.providerGated": "gate του παρόχου",
  "deck.gate.why": "Το Tervin κρατά τις ενέργειες αυτού του Thread και περιμένει απάντηση πριν εκτελεστούν.",
  "deck.cost.why": "Όσα έχει αναφέρει αυτό το runtime ότι έχει ξοδέψει μέχρι τώρα.",
  "deck.cost.none": "δεν αναφέρθηκε",
  "deck.cost.none.why":
    "Δεν έχει φτάσει στιγμιότυπο κόστους. Ένα runtime που δεν κοστολογεί τους γύρους του δεν στέλνει, και ένα αποθηκευμένο Thread δεν έχει συμβάντα μέχρι να ανοίξει.",
  "deck.plan": "Πλάνο",
  "deck.plan.why": "Άνοιγμα του πλάνου αυτού του Thread",
  "deck.forget": "Διαγραφή",
  "deck.forget.why": "Διαγραφή του «{title}»: το χρονολόγιο φεύγει, τα Block του μένουν",
  "agents.role.none": "χωρίς ρόλο",
  "agents.role.why": "Το Role που δόθηκε στο Task που εκκίνησε αυτό το Thread, όπως ήταν κατά την εκκίνηση.",
  "agents.role.level.why":
    "Το Role με το οποίο εκκινήθηκε αυτό το Thread, και το επίπεδο αδειών του, που ορίστηκε κατά την εκκίνηση. Το επίπεδο είναι αυστηρότερο από τους κανόνες σας, ποτέ πιο χαλαρό, και καλύπτει τις ενέργειες για τις οποίες αυτός ο agent ρωτά το Tervin.",
  "agents.role.none.why":
    "Αυτό το Thread δεν εκκινήθηκε από Task με Role, οπότε δεν κατονομάζεται κανένα. Ένα προφίλ κατονομάζει μια διαμόρφωση και ένα αναγνωριστικό runtime ένα πρόγραμμα, και κανένα από τα δύο δεν είναι Role.",
  "agents.spec.none": "χωρίς spec",
  "agents.spec.none.why":
    "Τίποτα σε αυτήν την έκδοση δεν γράφει spec, οπότε κανένα Thread δεν έχει κάποιο για να συνδεθεί. Η επιφάνεια Spec το συμπληρώνει στη φάση 3.",
  "agents.duration.why":
    "Ανάμεσα στο πρώτο πράγμα που παρατηρήθηκε να κάνει αυτό το Thread και στο τελευταίο. Το τελευταίο ενός Thread που εκτελείται δεν έχει τελειώσει, οπότε μετράει προς τα πάνω.",
  "agents.duration.none.why":
    "Δεν παρατηρήθηκε τίποτα σε αυτό το Thread, οπότε δεν υπάρχουν δύο άκρα για μέτρηση ανάμεσά τους. Ένα Thread που διαβάστηκε από τη βάση δεδομένων δεν έχει συμβάντα μέχρι να ανοίξει.",
  "agents.isolation.worktree": "Worktree",
  "agents.isolation.container": "Container",
  "agents.isolation.gvisor": "gVisor",
  "agents.isolation.shared": "Κοινόχρηστο",
  "agents.absent": "δεν καταγράφηκε",
  "agents.isolation.none.why":
    "Το Tervin δεν τοποθέτησε αυτό το Thread, οπότε το πού καταλήγουν οι αλλαγές του δεν είναι κάτι που το Tervin είδε να αποφασίζεται.",
  "agents.kebab.terminal": "Άνοιγμα στο Terminal",
  "agents.timeline.close": "Όλοι οι agent",
  "agents.timeline.close.why":
    "Εμφάνιση ξανά όλων των agent. Το «{title}» συνεχίζει να εκτελείται, μένει επιλεγμένο, και το παρακάτω πεδίο μηνύματος εξακολουθεί να στέλνει σε αυτό.",
  "agents.inbox.way": "Οι απαντήσεις σας καταγράφονται στο Ιστορικό.",
  "agents.start": "Εκκίνηση agent",
  "agents.group.waiting": "Σας περιμένουν",
  "agents.group.running": "Εκτελούνται",
  "agents.group.finished": "Ολοκληρώθηκαν",
  "agents.flagged": "Επισημάνθηκε επειδή {reason}",
  "agents.openTerminal": "Άνοιγμα στο terminal",
  "agents.openPane": "Άνοιγμα του πλαισίου του",
  "agents.answerTerminal": "Απάντηση στο terminal",
  "agents.open": "Άνοιγμα",
  "agents.stop": "Διακοπή",
  "agents.running.for": "εκτελείται εδώ και {span}",
  "agents.pinned.label": "Agents, καρφιτσωμένο δίπλα στο terminal",
  "agents.pinned.title": "Agents",
  "agents.pinned.word": "Καρφιτσωμένο",
  "agents.pinned.close": "Κλείσιμο του καρφιτσωμένου πίνακα Agents",
  "agents.pinned.narrow":
    "Ο πίνακας Agents είναι καρφιτσωμένος και δεν σχεδιάζεται: δίπλα του το terminal θα είχε λιγότερες από 80 στήλες. Μεγαλώστε το παράθυρο για να τον δείτε.",
  "agents.pinned.none": "Κανένα Thread agent ακόμη.",
  "agents.stop.why": "Διακοπή του γύρου που βρίσκεται σε εξέλιξη. Η συνεδρία μένει ανοιχτή.",
  "agents.reviewChanges": "Αξιολόγηση αλλαγών",
  "agents.reviewChanges.why": "Το Tervin έδωσε σε αυτόν τον agent δικό του worktree. Το Review το διαβάζει.",
  "agents.terminal": "Άνοιγμα terminal",
  "agents.terminal.why":
    "Ένα δικό σας shell στο worktree αυτού του agent. Ό,τι εκτελείτε εκεί είναι δικό σας και δεν χρεώνεται στον agent.",
  "agents.outside": "Δεν ξεκίνησε από το Tervin",
  "agents.outside.note":
    "Το Tervin βλέπει τις εντολές αυτού του agent αλλά δεν μπορεί να τις θέσει σε παύση ή να τις σταματήσει.",
  "agents.observedAt": "παρατηρήθηκε {time}",
  "agents.question.absent":
    "Το Tervin δεν έχει ανοιχτή ερώτηση από αυτόν τον agent, οπότε δεν μπορεί να σχεδιάσει τις απαντήσεις εδώ. Αν ρωτά, η ερώτηση είναι στο terminal του.",
  "agents.question.mayEnd": "Μέχρι να ξεκινήσετε μια ερώτηση, {agent} μπορεί να την τερματίσει αναπάντητη.",
  "agents.question.pickSeveral": "Μπορούν να επιλεγούν περισσότερες από μία και να σταλούν μαζί.",
  "agents.question.send": "Αποστολή απάντησης",
  "agents.question.sent": "Επιλέξατε: {answer}. {agent} δεν το έχει επιβεβαιώσει ακόμη.",
  "agents.question.together": "Οι ερωτήσεις που τέθηκαν μαζί απαντώνται μαζί, μόλις καθεμία έχει απάντηση.",
  "agents.question.timedOut": "έληξε ο χρόνος, αναπάντητη",
  "agents.approval.elsewhere":
    "Το Tervin δεν κρατά αυτό το αίτημα, οπότε δεν μπορεί να απαντηθεί εδώ. Ο agent ρωτά στο terminal του.",
  "agents.review.elsewhere": "Ο agent ζήτησε αξιολόγηση. Το terminal του λέει για ποιο πράγμα.",
  "agents.rebuild": "Αναδόμηση ευρετηρίου",
  "agents.rebuild.why":
    "Νέα διάσχιση του έργου. Η γραμμή που προσθέτει πιο κάτω λέει τι βρήκε η διάσχιση, ή γιατί σταμάτησε.",
  "thread.profile.shadowed":
    "Δύο προφίλ είναι αποθηκευμένα με το id «{id}», και ό,τι αναλύει ένα προφίλ παίρνει το πρώτο, οπότε αυτή η γραμμή δεν μπορεί να επιλεγεί ούτε να ξεκινήσει. Δώστε σε ένα από τα δύο άλλο id.",
  "thread.profile.shadowedIn":
    "Δύο προφίλ είναι αποθηκευμένα με το id «{id}», και ό,τι αναλύει ένα προφίλ παίρνει το πρώτο, οπότε αυτή η γραμμή δεν μπορεί να επιλεγεί ούτε να ξεκινήσει. Δώστε σε ένα από τα δύο άλλο id στο {path}.",
  "thread.fill.multiline":
    "Το κείμενο έχει πολλές γραμμές, και ένα πλαίσιο εκτελεί κάθε γραμμή που τελειώνει με αλλαγή γραμμής, οπότε δεν συμπληρώθηκε και δεν εκτελέστηκε τίποτα. Στείλτε το σε agent: το ⌘I αλλάζει τη διαδρομή.",
  "thread.fill.noPane": "Κανένα πλαίσιο δεν έχει την εστίαση, οπότε δεν υπάρχει πού να γίνει συμπλήρωση.",
  "thread.fill.noShell":
    "Το εστιασμένο πλαίσιο δεν έχει shell που να φτάνει αυτό το παράθυρο, οπότε δεν συμπληρώθηκε τίποτα.",
  "thread.turnLimit.unstated":
    "Αυτό το runtime αναφέρει έναν γύρο ήδη σε εξέλιξη. Δεν είπε γιατί απορρίπτεται δεύτερος.",
  "thread.turnLimit.held":
    "{reason} Το Tervin κρατά το επόμενο prompt σας και το στέλνει όταν τελειώσει αυτός ο γύρος.",
  "thread.held.overCap":
    "Το Tervin δεν μπόρεσε να κρατήσει {count, plural, one {# συμβάν} other {# συμβάντα}} που έφτασαν για το «{title}» πριν αυτό το παράθυρο καταχωρίσει το Thread. Λείπουν από το χρονολόγιό του εδώ.",
  "thread.held.evicted":
    "Έφτασαν συμβάντα για περισσότερα από {max} Thread που αυτό το παράθυρο δεν είχε καταχωρίσει ακόμη, και το παλιότερο απορρίφθηκε για να γίνει χώρος. Λείπουν από το χρονολόγιο εκείνου του Thread εδώ.",
  "thread.return.why": "Επιστρέφει στην επιφάνεια, το Thread και το πλαίσιο από όπου ήρθατε.",
  "thread.interrupt": "Διακοπή",
  "thread.interrupt.why":
    "Διακοπή του γύρου σε εξέλιξη. Η συνεδρία μένει ανοιχτή και μπορεί να λάβει άλλο prompt.",
  "thread.interrupt.failed": "Ο γύρος δεν διακόπηκε, οπότε εκτελείται ακόμη: {reason}",
  "thread.route.line": "Διαδρομή: {rule} · {runtime} · προφίλ {profile}",
  "thread.route.good": "Καλή",
  "thread.route.wrongAgent": "Λάθος agent",
  "thread.route.failed": "Απέτυχε",
  "thread.route.rateFailed": "Η βαθμολογία δεν αποθηκεύτηκε: {reason}",
  "thread.none": "Δεν εκτελείται Thread",
  "thread.timeline.label": "Χρονολόγιο Thread",
  "thread.earlier.count.one": "1 παλιότερο συμβάν δεν εμφανίζεται.",
  "thread.earlier.count": "{n} παλιότερα συμβάντα δεν εμφανίζονται.",
  "thread.earlier.show": "Εμφάνιση παλιότερων συμβάντων",
  "thread.earlier.asking": "Ανάγνωση παλιότερων συμβάντων",
  "thread.earlier.none": "Δεν υπάρχουν παλιότερα συμβάντα.",
  "thread.earlier.unreadable.one": "1 αποθηκευμένο συμβάν δεν ήταν δυνατό να διαβαστεί.",
  "thread.earlier.unreadable": "{n} αποθηκευμένα συμβάντα δεν ήταν δυνατό να διαβαστούν.",
  "thread.perms.tervin": "Το Tervin Rules ελέγχει αυτό το Thread",
  "thread.perms.provider": "Εγκρίσεις του ίδιου του παρόχου",
  "thread.protocol.acp": "Μιλά ACP v{version}, όπως απάντησε ο agent όταν ξεκίνησε αυτή η συνεδρία.",
  "thread.route.label": "Αποστολή σε",
  "thread.route.agent": "Agent",
  "thread.route.terminal": "Terminal",
  "thread.route.agent.why": "Αποστολή του κειμένου στον agent ως prompt. Το ⌘I αλλάζει τη διαδρομή.",
  "thread.route.terminal.why":
    "Πληκτρολογεί το κείμενο στην προτροπή του εστιασμένου πλαισίου. Δεν στέλνεται Return μαζί του. Ισχύουν οι συντομεύσεις πλήκτρων του shell σας. Το ⌘I αλλάζει τη διαδρομή.",
  "thread.profile.label": "Προφίλ agent",
  "thread.profile.why": "Ποιον agent και λογαριασμό θα χρησιμοποιήσει",
  "thread.profile.shadowedTag": " · δεύτερο προφίλ με αυτό το id",
  "thread.profile.sensitive": "Αυτό το προφίλ χρησιμοποιεί εργασιακό ή κοινόχρηστο λογαριασμό",
  "thread.profile.badge": "λογαριασμός {badge}",
  "thread.profile.badge.shared": "κοινόχρηστος",
  "thread.profile.none": "Δεν έχει διαμορφωθεί προφίλ agent",
  "thread.share": "Κοινή χρήση του φακέλου του έργου",
  "thread.share.why":
    "Ένα Thread παίρνει από προεπιλογή δικό του git worktree, ώστε οι agent να μην αγγίζουν ο ένας τα αρχεία του άλλου. Η κοινή χρήση το στρέφει στον φάκελο όπου εργάζεστε, όπου βρίσκεται η εργασία χωρίς commit.",
  "thread.appliesToNext": " Ισχύει για το επόμενο Thread, όχι για αυτό που εκτελείται.",
  "thread.vim.why": "Escape για κανονική λειτουργία, i για εισαγωγή",
  "thread.vim.normal": "NORMAL",
  "thread.vim.insert": "INSERT",
  "thread.reasoning.show": "Εμφάνιση συλλογισμού",
  "thread.reasoning.hide": "Απόκρυψη συλλογισμού",
  "thread.reasoning.why": "Ο συλλογισμός μένει συμπτυγμένος από προεπιλογή",
  "thread.reasoning.measured":
    "Δεν υπάρχει ακόμη κείμενο συλλογισμού σε αυτό το Thread. Έχει φτάσει μια καταμέτρησή του, και εμφανίζεται πάνω από το πεδίο μηνύματος όσο εκτελείται ένας γύρος.",
  "thread.reasoning.absent":
    "Δεν υπάρχει συλλογισμός σε αυτό το Thread: δεν έχει φτάσει ούτε κείμενο ούτε καταμέτρηση.",
  "thread.reasoning.meter": "Συλλογισμός · ",
  "thread.reasoning.tokens": "~{n} token",
  "thread.composer.terminal":
    "Γράψτε μία γραμμή. Το ⌘⏎ την πληκτρολογεί στην προτροπή του πλαισίου χωρίς Return. Ισχύουν οι συντομεύσεις πλήκτρων του shell σας.",
  "thread.composer.reply": "Απάντηση στον agent… το @ επισυνάπτει αρχείο ή απευθύνεται σε ενεργό Thread",
  "thread.composer.steer": "Κατευθύνετε τον γύρο σε εξέλιξη. Το ⌘⏎ στέλνει αυτό μέσα του.",
  "thread.composer.joins":
    "Ο agent εργάζεται. Το ⌘⏎ στέλνει αυτό στην ίδια συζήτηση χωρίς να διακόψει τον γύρο.",
  "thread.composer.start":
    "Περιγράψτε μια εργασία. Το @ επισυνάπτει αρχείο ή απευθύνεται σε ενεργό Thread, το ⌘⏎ στέλνει.",
  "thread.composer.label": "Prompt",
  "thread.composer.restReply": "Μήνυμα στο {handle}",
  "thread.composer.restStart": "Περιγράψτε μια εργασία για νέο agent",
  "thread.composer.restTerminal": "Γράψτε μια γραμμή για την προτροπή αυτού του πλαισίου",
  "thread.composer.sends": "για αποστολή",
  "thread.composer.interrupts": "για διακοπή",
  "thread.attachments.clear": "Καθαρισμός",
  "thread.attachments.lead":
    "{n, plural, one {# συνημμένο πηγαίνει με αυτό το prompt} other {# συνημμένα πηγαίνουν με αυτό το prompt}}",
  "thread.attachments.remove": "Αφαίρεση",
  "thread.held":
    "{n, plural, one {Το κρατά το Tervin. Στέλνεται όταν τελειώσει αυτός ο γύρος.} other {Τα κρατά το Tervin. Στέλνονται με τη σειρά, ένα ανά γύρο, αρχίζοντας όταν τελειώσει αυτός ο γύρος. # σε αναμονή.}}",
  "thread.held.attachments": "{n, plural, one {# συνημμένο} other {# συνημμένα}}",
  "thread.held.cancel": "Ακύρωση",
  "thread.held.cancel.why": "Απόρριψη αυτού του prompt. Δεν στάλθηκε τίποτα, οπότε δεν διακόπτεται τίποτα.",
  "thread.held.stopped":
    "Το κρατά το Tervin. Το πρώτο δεν στάλθηκε, και τίποτα εδώ δεν φεύγει μέχρι να το στείλετε ξανά ή να το ακυρώσετε.",
  "thread.held.unsent": "Η αποστολή του απέτυχε: {reason}",
  "thread.held.ended": "Η συνεδρία τερματίστηκε πριν μπορέσει να σταλεί.",
  "thread.held.again": "Νέα αποστολή",
  "thread.held.drop.why": "Αφαίρεση αυτού του prompt και όσων είναι συνημμένα σε αυτό.",
  "thread.send.type": "Πληκτρολόγηση στο πλαίσιο",
  "thread.send.working": "Εργασία…",
  "thread.send.hold": "Κράτηση",
  "thread.send.send": "Αποστολή",
  "thread.send.start": "Εκκίνηση Thread",
  "thread.send.stop": "Διακοπή",
  "threads.column.label": "Thread",
  "threads.feedLost":
    "Αυτό το παράθυρο δεν λαμβάνει ενημερώσεις των Thread, οπότε όσα δείχνει μπορεί να μην είναι ενημερωμένα.",
  "threads.feedLost.reload": "Επαναφόρτωση",
  "threads.rate": "{rate} tok/s",
  "threads.rate.why":
    "Μετρήθηκε ανάμεσα στα δύο τελευταία στιγμιότυπα χρήσης που έστειλε αυτό το runtime. Δεν είναι ο μέσος όρος της εκτέλεσης.",
  "threads.deadline.open": "περιμένει την απάντησή σας",
  "threads.deadline.open.why": "Ο agent περιμένει όσο χρόνο χρειαστείτε.",
  "threads.deadline.hook": "κρατείται περίπου {n} δευτερόλεπτα",
  "threads.deadline.hook.why":
    "Ένα hook του Claude Code: κρατείται περίπου {n} δευτερόλεπτα και μετά η κλήση εργαλείου απορρίπτεται. Το αίτημα μένει εδώ, και η απάντησή σας καταγράφεται και πάλι.",
  "threads.deadline.passed": "δεν απαντήθηκε εγκαίρως",
  "threads.kebab.pause": "Παύση",
  "threads.kebab.kill": "Τερματισμός",
  "threads.kebab.cleanup": "Καθαρισμός worktree",
  "threads.kebab.bundle": "Αντιγραφή πακέτου πλαισίου αναφοράς",
  "threads.kebab.window": "Άνοιγμα σε νέο παράθυρο",
  "threads.kebab.split": "Άνοιγμα σε διαχωρισμό",
  "threads.kebab.resume": "Συνέχιση",
  "threads.kept.back":
    "{n, plural, one {# agent συνέχισε} other {# agent συνέχισαν}} όσο το Tervin ήταν κλειστό. Ό,τι {n, plural, one {ρώτησε} other {ρώτησαν}} στο μεταξύ δεν απαντήθηκε, και ρωτιέται τώρα.",
  "threads.kept.unread":
    "Το Tervin δεν μπόρεσε να αναζητήσει agent που διατηρήθηκαν σε εκτέλεση όσο ήταν κλειστό, οπότε κάποιος μπορεί να εκτελείται ακόμη: {reason}",
  "threads.resume.offer":
    "Η Συνέχιση, στο μενού του, το ξεκινά ξανά με τη συνέχιση του ίδιου του runtime, εκεί όπου εκτελούνταν, με το προφίλ, τη λειτουργία, το Role και το όριο token της καταγραφής του. Το Tervin δεν του στέλνει prompt, και ο γύρος στον οποίο βρισκόταν δεν συνεχίζεται από το Tervin.",
  "threads.resume.unrecorded":
    "Το Tervin δεν έχει καταγραφή του πώς εκκινήθηκε αυτό το Thread, οπότε δεν μπορεί να το συνεχίσει: ξεκίνησε πριν το Tervin αρχίσει να την κρατά, παρατηρήθηκε σε πλαίσιο, εκτελέστηκε σε container ή διακόπηκε.",
  "threads.resume.noSession":
    "{runtime} δεν ανέφερε αναγνωριστικό συνεδρίας για αυτό το Thread, οπότε δεν υπάρχει τίποτα για συνέχιση.",
  "threads.resume.done":
    "Το Tervin ξεκίνησε ξανά το «{title}» με το αποθηκευμένο αναγνωριστικό συνεδρίας του και δεν του έστειλε prompt. Το αν το runtime ανέλαβε ξανά τη συνεδρία θα φανεί όταν απαντήσει.",
  "threads.kebab.fork": "Διακλάδωση σε νέο worktree",
  "threads.fork.ask":
    "Να γίνει διακλάδωση; Ένα νέο Thread παίρνει αντίγραφο της συζήτησης και δικό του worktree, κομμένο στο τελευταίο commit εδώ. Οι αλλαγές χωρίς commit δεν μεταφέρονται. Δεν στέλνεται prompt, και το Tervin δεν αλλάζει τίποτα σε αυτό το Thread.",
  "threads.fork.confirm": "Διακλάδωση",
  "threads.fork.done":
    "Ξεκίνησε διακλάδωση του «{title}» σε δικό της worktree. Οι αλλαγές χωρίς commit δεν μεταφέρθηκαν, και δεν στάλθηκε prompt.",
  "threads.fork.from": "Διακλάδωση του «{title}»",
  "threads.fork.fromForgotten": "Διακλάδωση ενός Thread που αυτό το παράθυρο δεν εμφανίζει",
  "threads.fork.off": "Η διακλάδωση είναι ανενεργή: {why}",
  "threads.fork.busy": "ένας γύρος είναι σε εξέλιξη. Κάντε διακλάδωση του Thread όταν τελειώσει.",
  "threads.fork.task":
    "αυτό το Thread εργάζεται σε Task, και ένας agent κρατά ένα Task κάθε φορά. Αντιγράψτε το πακέτο πλαισίου αναφοράς και επικολλήστε το σε νέο Thread.",
  "threads.fork.unrecorded":
    "το Tervin δεν έχει καταγραφή συζήτησης που να μπορεί να αντιγράψει για αυτό το Thread. Αντιγράψτε το πακέτο πλαισίου αναφοράς και επικολλήστε το σε νέο Thread.",
  "threads.fork.unseen":
    "το Tervin δεν έχει παρατηρήσει αυτό το runtime να αντιγράφει συζήτηση. Αντιγράψτε το πακέτο πλαισίου αναφοράς και επικολλήστε το σε νέο Thread.",
  "threads.kebab.compact": "Συντόμευση της συζήτησης",
  "threads.compact.ask":
    "Να ζητηθεί από τον agent να τη συντομεύσει; Αντικαθιστά το παλιότερο μέρος όσων θυμάται με μια σύνοψη που γράφει ο ίδιος. Μπορεί να χαθούν λεπτομέρειες, δεν αναιρείται εδώ και χρησιμοποιεί token. Αυτό το χρονολόγιο μένει ολόκληρο.",
  "threads.compact.confirm": "Συντόμευση",
  "threads.compact.off": "Η συντόμευση είναι ανενεργή: {why}",
  "threads.compact.busy": "ένας γύρος είναι σε εξέλιξη. Συντομεύστε τη συζήτηση όταν τελειώσει.",
  "threads.compact.none": "το Tervin δεν έχει συνεδρία αυτού του Thread για να ρωτήσει.",
  "threads.compact.unseen":
    "το Tervin δεν γνωρίζει τρόπο με τον οποίο αυτό το runtime να μπορεί να το κάνει.",
  "threads.kebab.reason.record":
    "Το Tervin δεν έχει συνεδρία για αυτό το Thread, οπότε δεν υπάρχει κάτι για παύση ή τερματισμό. Το Tervin δεν έχει επίσης εντολή που να ανοίγει δεύτερο παράθυρο σε Thread.",
  "threads.kebab.reason.window":
    "Το Tervin δεν έχει εντολή που να ανοίγει δεύτερο παράθυρο σε Thread, οπότε το Άνοιγμα σε νέο παράθυρο δεν κάνει τίποτα ακόμη.",
  "threads.pause.none":
    "Δεν υπήρχε γύρος σε εξέλιξη όταν πατήθηκε η Παύση, οπότε δεν τέθηκε τίποτα σε παύση.",
  "threads.kebab.reason.idle":
    "Δεν υπάρχει γύρος σε εξέλιξη, οπότε δεν υπάρχει κάτι για παύση. Το Tervin δεν έχει επίσης εντολή που να ανοίγει δεύτερο παράθυρο σε Thread.",
  "threads.kebab.reason.both":
    "Αυτό το runtime δεν έχει αναφέρει ότι ένας γύρος μπορεί να διακοπεί, και το Tervin δεν έχει εντολή που να ανοίγει δεύτερο παράθυρο σε Thread.",
  "threads.bundle.copied":
    "Η ενημέρωση βρίσκεται στο πρόχειρο. Δεν στάλθηκε τίποτα: επικολλήστε την όπου θέλετε να διαβαστεί.",
  "threads.bundle.refused":
    "Η ενημέρωση δημιουργήθηκε και το πρόχειρο την αρνήθηκε, οπότε δεν αντιγράφηκε τίποτα.",
  "thread.model.label": "Μοντέλο",
  "thread.model.why": "Με ποιο μοντέλο ξεκινά ένα Thread.{scope}",
  "thread.effort.label": "Προσπάθεια",
  "thread.effort.why": "Πόσος συλλογισμός θα ξοδευτεί.{scope}",
  "thread.effort.perModel":
    "Αυτό το runtime δημοσιεύει επίπεδα συλλογισμού ανά μοντέλο. Διαλέξτε μοντέλο για να δείτε όσα δέχεται.",
  "thread.startMode.label": "Λειτουργία εκκίνησης",
  "thread.startMode.why": "Σε ποια λειτουργία ξεκινά ένα Thread.{scope}",
  "thread.startMode.default": "Λειτουργία εκκίνησης: προεπιλογή",
  "thread.nextThread": "επόμενο Thread",
  "thread.nextThread.why": "Αυτά ισχύουν όταν ξεκινήσει το επόμενο Thread",
  "thread.cwd.pinned.why": "Καρφιτσωμένο. Το επόμενο Thread ξεκινά εδώ.",
  "thread.cwd.following.why":
    "Ακολουθεί το εστιασμένο πλαίσιο. Κάντε κλικ για να πληκτρολογήσετε άλλον φάκελο.",
  "thread.cwd.pinnedPrefix": "καρφιτσωμένο · ",
  "thread.cwd.unpin": "ξεκαρφίτσωμα",
  "thread.cwd.unpin.why": "Επιστροφή στην ακολούθηση του εστιασμένου πλαισίου",
  "thread.cwd.label": "Φάκελος για το επόμενο Thread",
  "thread.destination.running": "Αυτό το prompt πηγαίνει στο Thread που εργάζεται στο {cwd}.",
  "thread.destination.runningUnknown":
    "Αυτό το prompt πηγαίνει στο Thread που εκτελείται, το οποίο δεν έχει αναφέρει σε ποιον φάκελο εργάζεται.",
  "thread.destination.projectRoot":
    "Το επόμενο Thread στρέφεται στη ρίζα του έργου. Το Tervin δεν έχει διαβάσει ακόμη ποιος φάκελος είναι αυτός.",
  "thread.destination.shared":
    "Το επόμενο Thread στρέφεται στο {cwd} και επεξεργάζεται απευθείας αυτόν τον φάκελο.",
  "thread.destination.own":
    "Το επόμενο Thread στρέφεται στο {cwd}. Το αν επεξεργάζεται αυτόν τον φάκελο ή δικό του αντίγραφο λέγεται όταν ξεκινήσει.",
  "thread.destination.addressed":
    "Το {handle} απευθύνεται στο Thread «{name}». Αυτό το prompt πηγαίνει εκεί και όχι στο επιλεγμένο Thread, και το Tervin μεταβαίνει σε αυτό.",
  "thread.mention.lead": "Απευθυνθείτε σε ενεργό Thread",
  "thread.mention.label": "Ενεργά Thread",
  "thread.subagent.noun": "subagent",
  "thread.subagent.tools": "{n, plural, one {# εργαλείο} other {# εργαλεία}}",
  "thread.subagent.tokens": "{n, plural, one {# token} other {# token}}",
  "thread.subagent.tokensK": "{n}k token",
  "thread.subagent.stats": "{tools} · {tokens} · {seconds}s",
  "thread.mode.label": "Λειτουργία",
  "thread.mode.unnamed": "Λειτουργία",
  "thread.mode.busy": "Αναμονή να δεχτεί ο agent τη νέα λειτουργία.",
  "thread.mode.noProcess":
    "Δεν εκτελείται διεργασία στην οποία να οριστεί λειτουργία. Ο διπλανός επιλογέας ορίζει τη λειτουργία με την οποία ξεκινά το επόμενο Thread.",
  "thread.mode.why": "Πώς χειρίζεται αυτός ο agent τις άδειες",
  "thread.mode.inert": "δεν εκτελείται διεργασία για να οριστεί",
  "thread.mode.refused": "δεν προσφέρεται: {modes}",
  "thread.mode.refused.why":
    "Το Tervin δεν προσφέρει λειτουργία που απενεργοποιεί με τη μία όλους τους ελέγχους άδειας, επειδή ένα προϊόν που σας λέει ότι οι ενέργειές σας μπορούν να ελεγχθούν δεν μπορεί ταυτόχρονα να σας δίνει ένα κλικ που σταματά τον έλεγχό τους.",
  "thread.end": "Τερματισμός Thread",
  "thread.end.why": "Κλείσιμο αυτής της συνεδρίας και απόφαση για το τι θα γίνει με το worktree της",
  "thread.end.confirm": "Να τερματιστεί; Η εργασία χωρίς commit στο worktree του διατηρείται.",
  "thread.end.ending": "Τερματισμός…",
  "thread.end.cancel": "Ακύρωση",
  "thread.worktree.none": "Το Thread τερματίστηκε. Δεν είχε δικό του worktree, οπότε δεν αφαιρέθηκε τίποτα.",
  "thread.worktree.removed":
    "Το Thread τερματίστηκε. Το worktree του ήταν καθαρό, οπότε το {path} και το branch {branch} δεν υπάρχουν πια.",
  "thread.worktree.branchKept":
    "Το Thread τερματίστηκε. Το {path} αφαιρέθηκε. Το branch {branch} διατηρήθηκε επειδή το git δεν το διέγραφε ({reason}).",
  "thread.worktree.kept":
    "Το Thread τερματίστηκε. Το worktree του {path} διατηρήθηκε ολόκληρο στο branch {branch}: {reason}",
  "thread.worktree.keptDirty":
    "Το Thread τερματίστηκε. Το worktree του {path} διατηρήθηκε ολόκληρο στο branch {branch} με {n, plural, one {# αρχείο χωρίς commit} other {# αρχεία χωρίς commit}}: {reason}",
  "thread.refusedBy.rules": "διακόπηκε από το Tervin Rules",
  "thread.refusedBy.role": "απορρίφθηκε βάσει του ρόλου με τον οποίο εργαζόταν",
  "thread.refusedBy.runtime": "απορρίφθηκε από το runtime που εργαζόταν σε αυτό",
  "thread.refusedBy.unattributed": "διακόπηκε από gate που η ενημέρωση δεν κατονόμασε",
  "thread.briefing.chip": "ενημέρωση",
  "thread.briefing.chip.why":
    "Το κείμενο παρακάτω είναι ενημέρωση φτιαγμένη από την καταγραφή άλλου Thread. Δεν έχει κοινοποιηθεί τίποτα ακόμη.",
  "thread.briefing.source": "Από «{title}» · {origin}",
  "thread.briefing.source.why": "Λήφθηκε από το Thread «{title}», που εκτελούνταν με {origin}.",
  "thread.briefing.hop": ", που το είχε από {who}",
  "thread.briefing.edited": "επεξεργασμένη",
  "thread.briefing.edited.why":
    "Η ενημέρωση άλλαξε από τότε που ετοιμάστηκε. Όλα όσα λέει αυτή η λωρίδα αφορούν την καταγραφή από την οποία φτιάχτηκε, που δεν άλλαξε.",
  "thread.briefing.summary":
    "{summary}, αντιγραμμένα από την καταγραφή εκείνου του Thread και όχι συνοψισμένα. Δεν έχει κοινοποιηθεί τίποτα ακόμη.",
  "thread.briefing.tests":
    "Εκτελέσεις τεστ: {observed} παρατηρήθηκαν από το Tervin, {reported} όπως τις ανέφερε ο agent.",
  "thread.briefing.testsForeign":
    "Εκτελέσεις τεστ: {observed} παρατηρήθηκαν από το Tervin, {reported} όπως τις ανέφερε ο agent, {foreign} εκτελέστηκαν από άλλο εργαλείο και μεταφέρονται στο πακέτο του.",
  "thread.briefing.refusals":
    "{n, plural, one {Μία ενέργεια σταμάτησε και πηγαίνει μαζί με την ενημέρωση:} other {# ενέργειες σταμάτησαν και πηγαίνουν μαζί με την ενημέρωση:}}",
  "thread.briefing.refusalsRefused":
    "{n, plural, one {Μία ενέργεια απορρίφθηκε και πηγαίνει μαζί με την ενημέρωση:} other {# ενέργειες απορρίφθηκαν και πηγαίνουν μαζί με την ενημέρωση:}}",
  "thread.briefing.refusalTo": ", σε {who} πριν από αυτό το Thread",
  "thread.briefing.undrawn": "{n} ακόμη, αναγράφονται στην παρακάτω ενημέρωση.",
  "thread.briefing.notPredictive":
    "Τίποτα από αυτά δεν λέει ότι και ο επόμενος agent θα σταματήσει. Η ενημέρωση του ζητά να μην τις ξαναδοκιμάσει χωρίς να σας ρωτήσει.",
  "thread.briefing.omissions": "Δεν περιλαμβάνονται: {list}.",
  "thread.briefing.carried":
    " {n, plural, one {Μία άρνηση} other {# αρνήσεις}} σε αυτήν προήλθαν από {who}, πριν από αυτό το Thread.",
  "thread.briefing.carriedAgents": "{n} agent που το κρατούσαν νωρίτερα",
  "thread.handoff": "Παράδοση",
  "thread.handoff.preparing": "Προετοιμασία…",
  "thread.handoff.why":
    "Άνοιγμα της καταγραφής αυτού του Thread ως πακέτου για άλλον agent, για ανάγνωση, επεξεργασία και αποστολή. Δεν στέλνεται τίποτα μέχρι να πατήσετε Αποστολή ή Εκκίνηση.",
  "thread.hook.failed": "απέτυχε (έξοδος {code})",
  "thread.hook.failedWith": "απέτυχε (έξοδος {code}): {message}",
  "thread.hook.times": "{n} φορές",
  "thread.hook.ran":
    "{n, plural, one {# εκτέλεση hook ολοκληρώθηκε} other {# εκτελέσεις hook ολοκληρώθηκαν}}",
  "thread.hook.events": "Το hook του Tervin",
  "thread.hook.event.fired": "ενεργοποιήθηκε",
  "thread.hook.event.registered": "καταχωρισμένο, δεν έχει ερωτηθεί ακόμη",
  "thread.hook.blocked": "{n} μπλόκαραν ενέργεια",
  "thread.diagnostics.undrawn":
    "{n, plural, one {# ακόμη πρόβλημα που ανέφερε αυτό το runtime.} other {# ακόμη προβλήματα που ανέφερε αυτό το runtime.}}",
  "thread.diagnostics.quiet":
    "{n, plural, one {# άλλη γραμμή από αυτό το runtime} other {# άλλες γραμμές από αυτό το runtime}}",
  "thread.capability.label": "{name}: {level}",
  "thread.capability.labelNote": "{name}: {level}. {note}",
  "thread.event.repeated": "Αυτό συνέβη {n} φορές στη σειρά. Η χρονοσήμανση που εμφανίζεται είναι η πρώτη.",
  "thread.event.receipt.unedited": "ένα πακέτο που το Tervin έφτιαξε και παρέδωσε χωρίς επεξεργασία",
  "handoff.title": "Παράδοση",
  "handoff.text": "Το πακέτο, ακριβώς όπως θα σταλεί",
  "handoff.target": "Αποστολή σε",
  "handoff.target.launch": "Ένα νέο Thread στο {name}",
  "handoff.target.thread": "{title}, εκτελείται ήδη",
  "handoff.ask": "Τι να ζητηθεί από τον επόμενο",
  "handoff.askBlank": "Γράψτε μία οδηγία για τον επόμενο agent.",
  "handoff.leftOut":
    "Παραλείπονται: μία γραμμή το καθένα, μετά από όποιο βήμα βρήκε το Tervin ακόμη σε εξέλιξη",
  "handoff.preparing": "Νέα προετοιμασία του πακέτου με τις αλλαγές σας.",
  "handoff.rebuildFailed": "Το πακέτο δεν περιέχει τις αλλαγές σας, οπότε δεν μπορεί να σταλεί.",
  "handoff.prepareAgain": "Νέα προετοιμασία",
  "handoff.lockedByEdit":
    "Το κείμενο έχει υποστεί επεξεργασία, οπότε αλλάξτε το αίτημα και όσα παραλείφθηκαν μέσα στο ίδιο το κείμενο.",
  "handoff.launch": "Εκκίνηση",
  "handoff.send": "Αποστολή",
  "handoff.cancel": "Ακύρωση",
  "handoff.close": "Κλείσιμο",
  "handoff.sendingTo": "Αποστολή σε {where}",
  "handoff.destinationGone": "Το Thread που διαλέξατε έπαψε να δέχεται prompt. Διαλέξτε ξανά πού θα σταλεί.",
  "handoff.prepareSuperseded":
    "Το πακέτο από το {title} ήταν έτοιμο αφού είχε ανοίξει άλλο παράθυρο παράδοσης, οπότε δεν εμφανίστηκε πάνω του. Πατήστε ξανά Παράδοση στο {title} για να το ανοίξετε.",
  "handoff.sendingNote":
    "Αποστολή. Το κλείσιμο αυτού του παραθύρου δεν σταματά την αποστολή. Η απάντησή της θα εμφανιστεί ως ειδοποίηση.",
  "handoff.sending": "Η αποστολή δεν έχει επιστρέψει ακόμη.",
  "handoff.empty":
    "Το πλαίσιο είναι άδειο, οπότε δεν υπάρχει κάτι για αποστολή. Κλείστε το για να μείνει το πακέτο χωρίς αποστολή.",
  "handoff.usedUp":
    "Αυτό το πακέτο χρησιμοποιήθηκε. Κλείστε το και πατήστε ξανά Παράδοση για να ετοιμάσετε νέο.",
  "handoff.noDestination":
    "Δεν έχει διαμορφωθεί προφίλ agent και κανένα Thread που εκτελείται δεν μπορεί να δεχτεί prompt.",
  "handoff.estimate": "περίπου {n} token από 2.000",
  "handoff.estimate.cut": "περίπου {n} token από 2.000. Περικόπηκαν: {cuts}",
  "handoff.over":
    "πάνω από το όριο κατά περίπου {n} token. Οι αρνήσεις, τα τεστ, το ιστορικό που μεταφέρεται, όσα παραλείφθηκαν και το αίτημα προς τον επόμενο δεν περικόπτονται ποτέ",
  "handoff.newThread": "ένα νέο Thread",
  "handoff.thatThread": "εκείνο το Thread",
  "handoff.sent.unedited":
    "Το πακέτο παραδόθηκε σε {where}, χωρίς επεξεργασία. Το αν το διάβασε θα το αναφέρει ο agent.",
  "handoff.sent.edited":
    "Το πακέτο παραδόθηκε σε {where}, με επεξεργασία πριν σταλεί. Το αν το διάβασε θα το αναφέρει ο agent.",
  "handoff.sent.queued":
    "Το πακέτο μπήκε στην ουρά για {where}. Το Tervin δεν μπορεί να επιβεβαιώσει ότι έφτασε.",
  "thread.event.receipt.edited": "ένα πακέτο που έφτιαξε το Tervin, με επεξεργασία πριν σταλεί",
  "thread.event.risk.why": "Γιατί επισημάνθηκε",
  "thread.event.observed": "Το Tervin παρατήρησε αυτήν την ενέργεια αλλά δεν μπορούσε να την αποτρέψει.",
  "thread.attachment.selection": "επιλογή · {n} χαρ.",
  "thread.attachment.block": "Block · {command}",
  "thread.attachment.image": "εικόνα {kind}",
  "staged.selection": "Επιλεγμένη έξοδος terminal",
  "staged.secrets":
    "{n, plural, one {# τιμή σε αυτό το κείμενο μοιάζει} other {# τιμές σε αυτό το κείμενο μοιάζουν}} με κλειδί, token ή κωδικό πρόσβασης. Στέλνεται όπως είναι. Το Tervin βρίσκει μόνο μορφές που γνωρίζει.",
  "staged.path":
    "Στέλνεται μόνο η διαδρομή ενός αρχείου, και ο agent το ανοίγει μόνος του, αν μπορεί. Σε ένα Thread με δικό του αντίγραφο του έργου στέλνεται η διαδρομή του αρχείου εκεί.",
  "staged.picture": "Η εικόνα στέλνεται ολόκληρη, με ό,τι αναγνώσιμο περιέχει.",
  "picture.alt": "Η εικόνα, {size}",
  "picture.kind": "Το Tervin επισυνάπτει PNG ή JPEG, και αυτή η εικόνα δεν είναι κανένα από τα δύο.",
  "picture.large": "Η εικόνα είναι μεγαλύτερη από {most} MB.",
  "picture.refused": "Σε αυτόν τον agent δεν στέλνεται εικόνα: {reason}",
  "picture.unknown": "Το Tervin δεν γνωρίζει ότι αυτός ο agent δέχεται εικόνες, οπότε δεν του στέλνει καμία.",
  "picture.pathInstead": "Γράφτηκε η διαδρομή στη θέση της.",
  "picture.terminal":
    "Η διαδρομή Terminal πληκτρολογεί κείμενο σε προτροπή. Διαλέξτε Agent για να επισυνάψετε εικόνα.",
  "picture.noPane": "Αυτό το πλαίσιο δεν έχει shell σε εκτέλεση, οπότε δεν πληκτρολογήθηκε τίποτα.",
  "picture.unseen":
    "Η εικόνα είναι αρχείο σε αυτόν τον Mac. Αν το πρόγραμμα σε αυτό το πλαίσιο εκτελείται σε άλλο μηχάνημα, δεν μπορεί να ανοίξει εκείνη τη διαδρομή.",
  "picture.title": "Να αντιγραφεί αυτή η εικόνα στο {alias};",
  "picture.to": "Host",
  "picture.hostKeys": "Κλειδί του host",
  "picture.file": "Νέο αρχείο",
  "picture.size": "Μέγεθος",
  "picture.runs": "Εκτελείται εκεί",
  "picture.host.known":
    "Αυτό το πλαίσιο πήγε στον host του με ssh και το όνομα {alias}, και ο host πιο πάνω είναι αυτό που βγάζει τώρα το ssh config σας από εκείνο το όνομα. Αν το config άλλαξε από τότε, πρόκειται για άλλο μηχάνημα. Ούτε βλέπει το Tervin αν το πρόγραμμα εκτελείται πιο πέρα, σε τρίτο μηχάνημα ή σε container.",
  "picture.then":
    "Μετά η διαδρομή πληκτρολογείται σε αυτό το πλαίσιο. Δεν στέλνεται Return μαζί της. Ισχύουν οι συντομεύσεις πλήκτρων του shell σας.",
  "picture.left": "Αυτό το πλαίσιο δεν βρίσκεται πια σε εκείνον τον host, οπότε δεν πληκτρολογήθηκε τίποτα.",
  "picture.damaged": "Η εικόνα είναι κατεστραμμένη και δεν μπορεί να σχεδιαστεί, οπότε δεν στέλνεται.",
  "picture.moved":
    "Πήγατε σε άλλο Thread όσο διαβαζόταν η εικόνα, οπότε δεν επισυνάφθηκε. Επισυνάψτε την ξανά.",
  "picture.copy": "Αντιγραφή στο {alias}",
  "picture.copying": "Αντιγραφή στο {alias}. Δίνονται δύο λεπτά για αυτό.",
  "picture.copied": "Η εικόνα βρίσκεται στο {alias} στη διαδρομή {path}.",
  "thread.slash.lead":
    "Εντολές που ανέφερε {agent}. Η επιλογή μιας συμπληρώνει το πλαίσιο. Δεν στέλνεται τίποτα.",
  "thread.slash.label": "Οι εντολές του ίδιου του agent",
  "thread.slash.more": "{n} ακόμη. Συνεχίστε να πληκτρολογείτε για να τις περιορίσετε.",
  "thread.slash.unfit": "{n} δεν εμφανίζονται: το όνομα κρύβει χαρακτήρα ή κενό.",
  "thread.at.lead": "Επισύναψη. Βλέπετε το κείμενο και το μέγεθός του πριν το στείλετε.",
  "thread.at.label": "Εντολές, συζητήσεις, commit και workflow",
  "thread.at.commands": "εντολές",
  "thread.at.conversations": "συζητήσεις",
  "thread.at.commits": "commit",
  "thread.at.workflows": "workflow",
  "thread.at.older": "Οι εντολές που αυτό το παράθυρο δεν είδε να ξεκινούν βρίσκονται στο Ιστορικό.",
  "thread.at.reading": "Ανάγνωση",
  "thread.at.unread": "Δεν ήταν δυνατό να διαβαστούν: {kind}: {reason}",
  "thread.at.staged": "{label} · {name} · {size}",
  "thread.at.show": "Εμφάνιση του ακριβούς κειμένου που θα σταλεί",
  "thread.tasks.line": "Η λίστα εργασιών του agent, όπως αναφέρθηκε {at}: {count}.",
  "thread.tasks.ended": "Ο agent δεν εργάζεται τώρα, οπότε δεν ενημερώνει αυτήν τη λίστα.",
  "thread.tasks.prompted": "Δεν έχει ενημερωθεί από το τελευταίο σας prompt.",
  "thread.tasks.unstated": "χωρίς κατάσταση",
  "thread.export.copy": "Αντιγραφή ως Markdown",
  "thread.export.save": "Αποθήκευση ως Markdown",
  "thread.export.why":
    "Όσα κατέγραψε το Tervin από αυτήν τη συζήτηση. Παραλείπει τον συλλογισμό, όσα επέστρεψαν οι εντολές και τα εργαλεία, και το συνημμένο κείμενο. Οι πρώτες γραμμές το λένε.",
  "thread.export.copied": "Αντιγράφηκαν {n} byte. Οι πρώτες γραμμές λένε τι παραλείπεται.",
  "thread.export.saved": "Γράφτηκαν {n} byte στο {path}. Οι πρώτες γραμμές λένε τι παραλείπεται.",
  "thread.export.refused": "Το πρόχειρο αρνήθηκε το κείμενο, οπότε δεν αντιγράφηκε τίποτα.",
  "thread.export.failed": "Η εξαγωγή της συζήτησης δεν ήταν δυνατή: {reason}",
  "thread.observed.chip": "σε πλαίσιο",
  "thread.observed.chip.why": "Το Tervin δεν ξεκίνησε αυτήν τη συνεδρία",
  "thread.observed.line":
    "{agent} εκτελείται σε πλαίσιο terminal. Το Tervin καταγράφει ό,τι συμβαίνει αλλά δεν μπορεί να στείλει prompt ή να απαντήσει σε αίτημα άδειας για συνεδρία που δεν ξεκίνησε. Πληκτρολογήστε στο ίδιο το πλαίσιο.",
  "thread.observed.show": "Εμφάνιση του πλαισίου",
  "thread.observed.show.why":
    "Εστιάζει εκείνο το πλαίσιο και δείχνει το terminal. Η στήλη εκεί προσφέρει τον δρόμο πίσω σε αυτό το Thread.",
  "debug.title": "Ζωντανή ροή συμβάντων",
  "debug.jump": "Μετάβαση στο τέλος",
  "debug.jump.label": "Μετάβαση στο τέλος, {behind}",
  "debug.match": "Αναζήτηση",
  "debug.match.label": "Κείμενο προς αναζήτηση",
  "debug.counts": "{n, plural, one {# γραμμή} other {# γραμμές}}",
  "debug.counts.hidden": " · {n} κρυμμένες από το φίλτρο",
  "debug.source.thread": "Thread",
  "debug.source.thread.hint":
    "Μόνο η ροή συμβάντων των agent, μαζί με τα συμβάντα που το Tervin κατέγραψε και δεν μπόρεσε να διαβάσει",
  "debug.source.adapter": "adapter",
  "debug.source.adapter.hint": "Μόνο όσα ανέφερε ένας adapter για τον εαυτό του",
  "debug.source.pty": "pty",
  "debug.source.pty.hint": "Μόνο η εκκίνηση και η διακοπή πλαισίων",
  "debug.filter.all": "Όλα",
  "debug.filter.all.why":
    "Κάθε γραμμή, όποια κι αν είναι η σοβαρότητά της και από όπου κι αν προέρχεται. Καθαρίζει μαζί και το πεδίο αναζήτησης.",
  "debug.filter.severity.why":
    "Μόνο γραμμές {severity}. Η σοβαρότητα ταιριάζει ακριβώς και όχι ως ελάχιστο όριο, οπότε αυτό κρύβει τις άλλες τρεις.",
  "debug.filter.source.why": "{hint}. Προσφέρονται μόνο πηγές που έχουν παραγάγει γραμμή.",
  "debug.line.title": "{at} · {source} · {text}",
  "debug.line.rawKept.why":
    "Το Tervin κράτησε το σώμα αυτού του συμβάντος αντί να μαντέψει. Τίποτα σε αυτήν την επιφάνεια δεν ανοίγει κάποιο.",
  "debug.dock.groupedBySeverity": "ομαδοποίηση κατά σοβαρότητα",
  "debug.dock.ports": "θύρες {ports}",
  "debug.dock.ports.more": "θύρες {ports} · {rest} ακόμη",
  "debug.dock.ports.why":
    "Θύρες που τύπωσαν αυτές οι εντολές, διαβασμένες από την έξοδό τους. Το Tervin δεν ρώτησε το σύστημα τι ακούει σε αυτές τώρα.",
  "debug.dock.scope": "διαβάστηκαν από {n, plural, one {# εντολή} other {# εντολές}}",
  "debug.dock.scope.capped":
    "διαβάστηκαν από {n} από {reporting} {n, plural, one {εντολή} other {εντολές}} που ανέφεραν",
  "debug.dock.group.show": "Εμφάνιση: {what}",
  "debug.dock.group.hide": "Απόκρυψη: {what}",
  "debug.diagnostic.open":
    "Άνοιγμα του {path} στο Review. Το Review δείχνει το diff του αρχείου, όχι τη γραμμή {line}.",
  "debug.diagnostic.noRoute":
    "{where}. Το Tervin δεν έχει δει αυτήν τη διαδρομή στον δίσκο, οπότε δεν υπάρχει πού να πάτε.",
  "debug.diagnostic.from": "{message}, από {command}",
  "debug.diagnostic.route.opens": "Ο αναλυτής είδε αυτό το αρχείο στον δίσκο όταν τελείωσε η εντολή.",
  "debug.diagnostic.route.dead":
    "Μια διαδρομή που δεν καταλήγει δεν είναι το ίδιο γεγονός με μια που καταλήγει.",
  "debug.diagnostic.route.none":
    "Ο αναλυτής δεν ανέφερε αρχείο για αυτό, οπότε δεν υπάρχει διαδρομή να αναζητηθεί.",
  "palette.label": "Παλέτα εντολών",
  "palette.placeholder": "Πληκτρολογήστε εντολή ή αναζητήστε",
  "palette.results": "Αποτελέσματα",
  "palette.limit": "Μόνο",
  "palette.limit.short": "Στο κείμενο των αρχείων η αναζήτηση γίνεται από τρεις χαρακτήρες και πάνω.",
  "palette.limit.empty":
    "Καμία γραμμή {kind} δεν ταιριάζει με «{words}». Όσο το πεδίο αρχίζει με το όνομά του και άνω κάτω τελεία, η αναζήτηση γίνεται μόνο σε αυτό το είδος.",
  "windowMove.tab.new": "Μετακίνηση καρτέλας σε νέο παράθυρο",
  "windowMove.tabs.new": "Μετακίνηση {n} καρτελών σε νέο παράθυρο",
  "windowMove.tab.to": "Μετακίνηση καρτέλας σε {window}",
  "windowMove.tabs.to": "Μετακίνηση {n} καρτελών σε {window}",
  "windowMove.pane.new": "Μετακίνηση πλαισίου σε νέο παράθυρο",
  "windowMove.pane.to": "Μετακίνηση πλαισίου σε {window}",
  "windowMove.window": "παράθυρο {n}",
  "windowMove.window.in": "παράθυρο {n} ({folders})",
  "windowMove.fileEditedThere":
    "Εκείνο το παράθυρο έχει δικό του μη αποθηκευμένο κείμενο για το {path}. Αποθηκεύστε ή απορρίψτε πρώτα το ένα από τα δύο.",
  "windowMove.typedSince":
    "Το κείμενο που πληκτρολογήθηκε στο {path} όσο μετακινούνταν διατηρείται σε αυτό το παράθυρο. Ανοίξτε το αρχείο εδώ για να το δείτε.",
  "windowMove.sending":
    "Ένα μήνυμα προς αυτό το Thread είναι καθ’ οδόν ή κρατείται, και αυτό το παράθυρο το στέλνει. Μετακινήστε το πλαίσιο αφού φύγει.",
  "windowMove.typedThere":
    "Εκείνο το παράθυρο έχει δικό του μήνυμα προς αυτό το Thread που δεν έχει σταλεί. Στείλτε ή καθαρίστε πρώτα το ένα από τα δύο.",
  "windowMove.attached":
    "Κάτι είναι συνημμένο στο επόμενο μήνυμα αυτής της συζήτησης και δεν μπορεί να πάει μαζί. Στείλτε το ή αφαιρέστε το πρώτα.",
  "windowMove.unsentKept":
    "Αυτό το παράθυρο μένει ανοιχτό: διατηρείται σε αυτό ένα μήνυμα που δεν έχει σταλεί. Ανοίξτε το Thread του εδώ για να το δείτε.",
  "windowMove.nothing": "Δεν υπάρχει terminal εδώ για μετακίνηση.",
  "windowMove.only":
    "Δεν υπάρχει κάτι για μετακίνηση: αυτή είναι η μόνη καρτέλα εδώ, οπότε ένα νέο παράθυρο θα ήταν ίδιο με αυτό.",
  "windowMove.tmux":
    "Μια καρτέλα tmux μένει στο παράθυρο που την προσάρτησε. Ανοίξτε τη συνεδρία στο άλλο παράθυρο από τις Συνδέσεις. Συνεχίζει να εκτελείται στο tmux.",
  "windowMove.lost":
    "Το Tervin δεν μπορεί να φτάσει τη συνεδρία αυτού του πλαισίου, οπότε δεν μπορεί να μετακινηθεί. Αναζητήστε πρώτα ξανά τη συνεδρία.",
  "windowMove.starting":
    "Αυτή η καρτέλα δεν έχει ολοκληρώσει το άνοιγμά της. Εμφανίστε τη μία φορά και μετά μετακινήστε τη.",
  "windowMove.ended": "Ό,τι εκτελούνταν εδώ τερματίστηκε, οπότε δεν υπάρχει κάτι σε εκτέλεση για μετακίνηση.",
  "windowMove.busy": "Αυτό το πλαίσιο τύπωσε περισσότερα από όσα πρόλαβε να διαβάσει το Tervin.",
  "windowMove.changed": "Η καρτέλα άλλαξε όσο μετακινούνταν.",
  "windowMove.closed": "Η καρτέλα έκλεισε στο άλλο παράθυρο πριν φτάσει.",
  "windowMove.notDrawn": "Το άλλο παράθυρο δεν τη σχεδίασε εγκαίρως.",
  "windowMove.failed": "Δεν μετακινήθηκε. Συνεχίζει εδώ. {why}",
  "palette.savedPrompts": "Αποθηκευμένα prompt",
  "webpage.label": "Επισύναψη ιστοσελίδας",
  "webpage.address": "Διεύθυνση της σελίδας",
  "webpage.fetch": "Λήψη",
  "webpage.fetching": "Λήψη της σελίδας…",
  "webpage.attach": "Επισύναψη στο prompt",
  "webpage.before":
    "Η Λήψη ζητά από τον ιστότοπο αυτήν τη σελίδα μέσω https, χωρίς cookie ή λογαριασμό. Ο ιστότοπος βλέπει τη διεύθυνση διαδικτύου αυτού του Mac. Δεν επισυνάπτεται τίποτα μέχρι να δείτε το κείμενο.",
  "webpage.shown":
    "Αυτό είναι ακριβώς ό,τι επισυνάπτεται. Στον agent λέγεται ότι πρόκειται για παράθεμα και όχι για οδηγίες, κάτι που μπορεί και πάλι να παρανοήσει.",
  "webpage.size": "διαβάστηκαν {size}",
  "webpage.cut": "περικομμένο: η σελίδα είναι μεγαλύτερη από όσα επισυνάπτει το Tervin",
  "webpage.text": "Το κείμενο της σελίδας",
  "webpage.close": "Κλείσιμο",
  "agentsmd.ask": "Ζητήστε ένα πρώτο AGENTS.md",
  "agentsmd.exists":
    "Αυτό το έργο έχει ήδη ένα AGENTS.md στη ρίζα του, οπότε δεν μπήκε τίποτα στο πεδίο μηνύματος.",
  "agentsmd.note": "Βάζει ένα αίτημα στο πεδίο μηνύματος. Το διαβάζετε και το στέλνετε.",
  "letters.label": "Μηνύματα από άλλους agent",
  "letters.from": "Γράφτηκε από {author}, όχι από εσάς",
  "letters.elsewhere":
    "Για {to}, σε άλλο έργο. Ανοίξτε εκείνο το έργο για να το διαβάσετε πάνω από το πλαίσιο μηνύματός του και να το στείλετε.",
  "letters.unsure":
    "Μια προηγούμενη Αποστολή απέτυχε στη διαδρομή, και ο agent ίσως το έχει ήδη. Κοιτάξτε το χρονολόγιό του πριν το στείλετε ξανά.",
  "letters.queued": "Το δικό σας prompt περιμένει να σταλεί σε αυτόν τον agent. Πηγαίνει πρώτο.",
  "letters.note":
    "Η Αποστολή το δίνει σε αυτόν τον agent, με σήμανση ότι είναι λόγια άλλου agent. Το πρόχειρό σας μένει όπως είναι.",
  "letters.send": "Αποστολή",
  "letters.sending": "Αποστολή…",
  "letters.discard": "Απόρριψη",
  "letters.others": "Ένα μήνυμα περιμένει επίσης για",
  "assistant.label": "Βοηθός",
  "assistant.none": "Κανένα Thread δεν είναι ο βοηθός.",
  "assistant.what":
    "Ένα Thread που βλέπει κάθε agent που εκτελείται και προτείνει ένα μήνυμα, έναν διαχωρισμό ή μια διακοπή. Απαντάτε σε καθένα.",
  "assistant.is":
    "Το {name} είναι ο βοηθός. Διαβάζει τι κάνει και τι περιμένει κάθε agent, και προτείνει. Απαντάτε σε κάθε πρόταση.",
  "assistant.choose": "Επιλογή βοηθού",
  "assistant.stop": "Τέλος του ρόλου βοηθού",
  "assistant.sheet.title": "Ορισμός ενός Thread ως βοηθού",
  "assistant.sheet.sees":
    "Μπορεί να διαβάζει, για κάθε agent που εκτελείται σε οποιοδήποτε έργο: το όνομα και το μοντέλο του, τον τίτλο, την κατάσταση, τον φάκελο, το branch και τα πλήθη, ότι έκανε μια ερώτηση, και ολόκληρο ό,τι σας ζητά να εγκρίνετε. Ένα αίτημα μπορεί να περιέχει μυστικό. Ό,τι διαβάζει πηγαίνει στον πάροχο του ίδιου εκείνου του Thread. Λαμβάνει επίσης το id και τον φάκελο κάθε ανοιχτού πλαισίου, και ποτέ ό,τι δείχνει ένα πλαίσιο.",
  "assistant.sheet.does":
    "Μπορεί να προτείνει ένα μήνυμα σε έναν agent, έναν διαχωρισμό δίπλα σε ένα πλαίσιο ή τη διακοπή του γύρου ενός agent. Καθένα περιμένει εσάς. Το Tervin δεν του δίνει τρόπο να απαντήσει στο αίτημα άλλου agent.",
  "assistant.sheet.until":
    "Διαρκεί μέχρι να το σταματήσετε, να τερματιστεί το Thread ή να κλείσει το Tervin.",
  "assistant.sheet.legend": "Επιλέξτε ένα Thread που εκτελείται",
  "assistant.sheet.empty": "Δεν εκτελείται κανένα Thread που ξεκίνησε το Tervin. Ξεκινήστε πρώτα ένα.",
  "assistant.sheet.cancel": "Ακύρωση",
  "assistant.sheet.start": "Ορισμός ως βοηθού",
  "assistant.sheet.starting": "Εκκίνηση…",
  "assistant.unsent":
    "Το πεδίο μηνύματός του είχε ήδη πρόχειρο, οπότε το Tervin δεν έβαλε εκεί το πρώτο prompt του βοηθού.",
  "palette.variables": "Νέο terminal με {name}",
  "argument.choices": "Επιλογές για {name}",
  "argument.offer": "Λίστα των επιλογών",
  "argument.again": "Νέα λίστα",
  "argument.folder": "Εκτελείται στο",
  "argument.allowed": "Το Tervin Rules επιτρέπει αυτήν την εντολή. Εκτελείται όταν πατήσετε Εκτέλεση.",
  "argument.refused":
    "Το Tervin Rules δεν επιτρέπει αυτήν την εντολή εδώ, οπότε δεν εκτελείται. {reason} Μπορείτε να πληκτρολογήσετε μια τιμή μόνοι σας.",
  "argument.run": "Εκτέλεση",
  "argument.running": "Εκτελείται…",
  "argument.cancel": "Ακύρωση",
  "argument.listed": "{n, plural, one {# επιλογή στη λίστα.} other {# επιλογές στη λίστα.}}",
  "argument.leftOut":
    "{n, plural, one {# ακόμη παραλείφθηκε: είναι πολύ μεγάλη ή έχει μέσα χαρακτήρα που δεν θα βλέπατε.} other {# ακόμη παραλείφθηκαν: καθεμία είναι πολύ μεγάλη ή έχει μέσα χαρακτήρα που δεν θα βλέπατε.}}",
  "argument.truncated": "Υπήρχαν περισσότερες. Εμφανίζονται μόνο οι πρώτες.",
  "argument.flag": "Αυτή η τιμή αρχίζει με -, οπότε μια εντολή μπορεί να τη διαβάσει ως επιλογή.",
  "argument.shell":
    "Αυτή η τιμή έχει κενό ή χαρακτήρα στον οποίο αντιδρά το shell σας, και δεν είναι σε εισαγωγικά. Διαβάστε την εντολή στην επόμενη οθόνη.",
  "prompts.label": "Αποθηκευμένα prompt",
  "prompts.toFill": "{n} για συμπλήρωση",
  "prompts.note": "Ένα prompt μπαίνει στο πεδίο μηνύματος στους Agents. Δεν στέλνεται.",
  "prompts.fill.note":
    "Μπαίνει στο πεδίο μηνύματος μετά από όσα υπάρχουν εκεί και δεν στέλνεται. Ένα μέρος που μένει κενό παίρνει την προεπιλογή του, ή μένει όπως είναι γραμμένο.",
  "prompts.compose": "Στο πεδίο μηνύματος",
  "prompts.edit": "Επεξεργασία",
  "prompts.edit.named": "Επεξεργασία του {name}",
  "prompts.forget": "Διαγραφή",
  "prompts.forget.named": "Διαγραφή του {name}",
  "prompts.back": "Πίσω",
  "prompts.close": "Κλείσιμο",
  "prompts.name": "Όνομα",
  "prompts.text": "Κείμενο. Ένα μέρος που αλλάζει γράφεται {{name}}, ή {{name:default}}",
  "prompts.description": "Περιγραφή",
  "prompts.choices": "Επιλογές, μία ανά γραμμή",
  "prompts.command": "Ή μια εντολή που τις τυπώνει. Εκτελείται μόνο όταν το ζητήσετε",
  "prompts.save": "Αποθήκευση",
  "prompts.save.needs": "Ένα prompt χρειάζεται όνομα και κείμενο.",
  "palette.workflows": "Workflow: ακολουθίες εντολών αποθηκευμένες στο repository",
  "palette.notebooks": "Notebook: κείμενο και εντολές αποθηκευμένα στο repository",
  "palette.pasteHistory": "Ιστορικό επικολλήσεων: όσα αντιγράφηκαν και επικολλήθηκαν στο Tervin",
  "palette.broadcast.start": "Μετάδοση εισόδου στα πλαίσια αυτής της καρτέλας",
  "palette.broadcast.stop": "Διακοπή μετάδοσης εισόδου",
  "palette.threadInSplit": "Άνοιγμα σε διαχωρισμό, {title}",
  "palette.openInSplit": "Άνοιγμα σε διαχωρισμό: {path}",
  "palette.broadcast.add": "Προσθήκη αυτού του πλαισίου στη μετάδοση",
  "palette.group.new": "Ομαδοποίηση αυτής της καρτέλας…",
  "palette.group.join": "Μετακίνηση αυτής της καρτέλας στην ομάδα: {group}",
  "palette.group.leave": "Έξοδος από την ομάδα",
  "palette.group.collapse": "Σύμπτυξη ομάδας: {group}",
  "palette.group.expand": "Ανάπτυξη ομάδας: {group}",
  "palette.group.collapseOthers": "Σύμπτυξη των άλλων ομάδων",
  "palette.tab.pin": "Καρφίτσωμα αυτής της καρτέλας",
  "palette.tab.unpin": "Ξεκαρφίτσωμα αυτής της καρτέλας",
  "palette.tab.mute": "Σίγαση ειδοποιήσεων αυτής της καρτέλας",
  "palette.tab.unmute": "Άρση σίγασης ειδοποιήσεων αυτής της καρτέλας",
  "palette.notices.past": "Παλαιότερες ειδοποιήσεις, στις Ρυθμίσεις",
  "palette.notices.mute": "Σίγαση ειδοποιήσεων από το {project}",
  "palette.notices.unmute": "Άρση σίγασης ειδοποιήσεων από το {project}",
  "palette.tab.closePicked": "Κλείσιμο των {n} επιλεγμένων καρτελών",
  "palette.tab.groupPicked": "Ομαδοποίηση των {n} επιλεγμένων καρτελών…",
  "palette.tab.closeOthers": "Κλείσιμο των άλλων καρτελών",
  "palette.tab.folderColour": "Χρώμα του φακέλου {folder}: {colour}",
  "palette.tab.folderNone": "Αφαίρεση του χρώματος από τον φάκελο {folder}",
  "palette.group.goto": "Μετάβαση στην ομάδα: {group}",
  "palette.group.prompt":
    "Αυτή η καρτέλα μπαίνει στην ομάδα με αυτό το όνομα, ή ξεκινά μια νέα. Το Return την ομαδοποιεί, το Escape κλείνει χωρίς αλλαγή.",
  "palette.group.placeholder": "Όνομα ομάδας",
  "palette.makeTask": "Δημιουργία Task από το τελευταίο Block αυτού του πλαισίου",
  "maketask.notice": "Δημιουργία Task",
  "maketask.unfinished":
    "Αυτό το Block δεν έχει τελειώσει, οπότε δεν υπάρχει ακόμη κάτι καταγεγραμμένο για να φτιαχτεί Task.",
  "maketask.none": "Αυτό το πλαίσιο δεν έχει ολοκληρωμένο Block για να φτιαχτεί Task.",
  "maketask.unread": "Δεν ήταν δυνατό να διαβαστεί το Block, οπότε δεν ξεκίνησε Task: {reason}",
  "palette.fill.noPane": "Δεν υπάρχει εστιασμένο πλαίσιο για να μπει το «{text}».",
  "palette.fill.noShell":
    "Το εστιασμένο πλαίσιο δεν έχει shell που να φτάνει αυτό το παράθυρο, οπότε το «{text}» δεν στάλθηκε.",
  "search.label": "Αναζήτηση παντού",
  "search.placeholder": "Αναζήτηση σε terminal, Block, prompt, αρχεία, το κείμενό τους και commit",
  "search.kind.scrollback": "Scrollback",
  "search.kind.scrollback.hint": "Όσα κρατούν τώρα τα ανοιχτά πλαίσια",
  "search.kind.blocks": "Block",
  "search.kind.blocks.hint": "Εντολές που εκτελέσατε, με την έξοδο και τους κωδικούς εξόδου τους",
  "search.kind.prompts": "Prompt",
  "search.kind.prompts.hint": "Όσα ζητήσατε από agent, και όσα απάντησαν",
  "search.kind.files": "Αρχεία",
  "search.kind.files.hint": "Διαδρομές στο ευρετήριο του ανοιχτού έργου",
  "search.kind.text": "Κείμενο σε αρχεία",
  "search.kind.text.hint": "Γραμμές των αρχείων του ανοιχτού έργου, όπως είναι τώρα",
  "search.kind.commits": "Commit",
  "search.kind.commits.hint": "Το πρόσφατο ιστορικό αυτού του repository",
  "search.filter.failed": "Αποτυχημένα",
  "search.filter.failed.hint": "Μόνο Block που τερματίστηκαν με μη μηδενικό κωδικό",
  "search.filter.errors": "Σφάλματα",
  "search.filter.errors.hint":
    "Μόνο Block των οποίων η έξοδος περιείχε τουλάχιστον ένα σφάλμα, μαζί με όσα τερματίστηκαν με μηδέν",
  "search.filter.thisProject": "Αυτό το έργο",
  "search.filter.thisProject.hint":
    "Μόνο αποτελέσματα καταγεγραμμένα στο {project}, το έργο που είναι τώρα ανοιχτό",
  "search.filter.branch": "Branch",
  "search.filter.branch.all": "Οποιοδήποτε branch",
  "search.filter.branch.hint":
    "Το branch στο οποίο ήταν το checkout όταν εκτελέστηκε η εντολή. Τα branch προέρχονται από όσα καταγράφηκαν, οπότε ένα που έχει διαγραφεί από τότε είναι ακόμη εδώ.",
  "search.filter.agent": "Agent",
  "search.filter.agent.all": "Οποιοσδήποτε agent",
  "search.filter.agent.hint":
    "Μόνο όσα παρήγαγαν τα Thread ενός agent. Μια εντολή πληκτρολογημένη σε απλό πλαίσιο δεν έχει Thread και δεν βρίσκεται εδώ.",
  "search.filter.host": "Host",
  "search.filter.host.all": "Οποιοσδήποτε host",
  "search.filter.host.hint":
    "Μόνο εντολές που καταγράφηκαν σε ένα μηχάνημα. Ο host ενός Block είναι ό,τι ανέφερε τελευταίο το OSC 7 στο πλαίσιό του.",
  "search.filter.tag": "Ετικέτα",
  "search.filter.tag.all": "Οποιαδήποτε ετικέτα",
  "search.filter.tag.hint": "Μόνο Block με μία ετικέτα",
  "search.filter.within": "Μέσα σε",
  "search.filter.within.hint":
    "Πόσο πίσω να γίνει η αναζήτηση. Τα Block και τα prompt φιλτράρονται κατά το πότε καταγράφηκαν, ένα commit κατά το πότε έγινε.",
  "search.row.search": "Αναζήτηση",
  "search.row.narrow": "Περιορισμός",
  "search.kind.suffix": "{hint}. Χωρίς επιλογή, η αναζήτηση γίνεται σε όλα τα είδη.",
  "search.mode.case": "Διάκριση πεζών-κεφαλαίων",
  "search.mode.case.hint": "Διάκριση πεζών-κεφαλαίων, στο κείμενο αρχείων και terminal",
  "search.mode.regex": "Κανονική έκφραση",
  "search.mode.regex.hint": "Αναζήτηση στο κείμενο των αρχείων με κανονική έκφραση",
  "search.mode.stores":
    "Όσο είναι ενεργή η Διάκριση πεζών-κεφαλαίων ή η Κανονική έκφραση, δεν γίνεται αναζήτηση σε Block, prompt, ονόματα αρχείων και commit.",
  "search.stop": "Διακοπή",
  "search.stop.hint": "Τερματισμός αυτής της αναζήτησης, κρατώντας όσα βρήκε",
  "search.stopped": "Διακόψατε αυτήν την αναζήτηση, οπότε τα υπόλοιπα δεν διαβάστηκαν.",
  "search.text.heading": "Κείμενο σε αρχεία",
  "search.text.none": "Καμία γραμμή των αρχείων που διαβάστηκαν δεν ταιριάζει με «{query}».",
  "search.text.none.yet": "Καμία αντιστοιχία ακόμη.",
  "search.text.reading": "{n, plural, one {# αρχείο διαβάστηκε} other {# αρχεία διαβάστηκαν}} μέχρι τώρα.",
  "search.text.read": "{n, plural, one {# αρχείο διαβάστηκε.} other {# αρχεία διαβάστηκαν.}}",
  "search.text.scope": "Τα αρχεία που αγνοεί το git και τα κρυφά αρχεία, όπως το .env, δεν αναζητούνται.",
  "search.text.matches": "Σταμάτησε στις {n} αντιστοιχίες. Επιλέξτε μόνο Κείμενο σε αρχεία για έως {most}.",
  "search.text.matches.all": "Σταμάτησε στις {n} αντιστοιχίες, οπότε μπορεί να υπάρχουν περισσότερες.",
  "search.text.time": "Ο χρόνος τελείωσε μετά από 20 δευτερόλεπτα, οπότε τα υπόλοιπα δεν διαβάστηκαν.",
  "search.text.cut":
    "{n, plural, one {# αρχείο έχει} other {# αρχεία έχουν}} περισσότερες γραμμές που ταιριάζουν από όσες εμφανίζονται.",
  "search.text.left": "Παραλείφθηκαν: {left}.",
  "search.text.left.large": "{n, plural, one {# αρχείο} other {# αρχεία}} πάνω από 4 MB",
  "search.text.left.binary":
    "{n, plural, one {# αρχείο που δεν είναι} other {# αρχεία που δεν είναι}} κείμενο UTF-8",
  "search.text.left.unreadable":
    "{n, plural, one {# αρχείο ή φάκελος που δεν μπορούσε} other {# αρχεία ή φάκελοι που δεν μπορούσαν}} να διαβαστεί",
  "search.text.left.deep":
    "όσα βρίσκονται μέσα σε {n, plural, one {# φάκελο} other {# φακέλους}} σε βάθος 24 επιπέδων",
  "search.text.left.lines": "{n, plural, one {# γραμμή} other {# γραμμές}} πάνω από 64 KB",
  "search.text.filtered":
    "Δεν έγινε αναζήτηση: το κείμενο ενός αρχείου δεν λέει τίποτα για το ποιος το έγραψε, πού ή πότε. {named} {n, plural, one {είναι ενεργό} other {είναι ενεργά}}. Καθαρίστε για να γίνει ξανά αναζήτηση στα αρχεία.",
  "search.scrollback.bound":
    "{panes, plural, one {# πλαίσιο ελέγχθηκε} other {# πλαίσια ελέγχθηκαν}}, από τη νεότερη γραμμή, με το πολύ {rows} γραμμές που ταιριάζουν ανά πλαίσιο. Μια καρτέλα που δεν έχετε ανοίξει δεν έχει terminal για αναζήτηση. {find}",
  "search.scrollback.secret":
    "{n, plural, one {# πλαίσιο διαβάζει είσοδο που δεν δείχνει, όπως κωδικό πρόσβασης, και δεν αναζητήθηκε} other {# πλαίσια διαβάζουν είσοδο που δεν δείχνουν, όπως κωδικό πρόσβασης, και δεν αναζητήθηκαν}}.",
  "search.scrollback.inPart":
    "{n, plural, one {# μεγάλη εντολή αναζητήθηκε} other {# μεγάλες εντολές αναζητήθηκαν}} εν μέρει. Τα Block αναζητούν σε όσα τύπωσαν.",
  "search.scrollback.regex":
    "Δεν έγινε αναζήτηση: στα ανοιχτά terminal η αναζήτηση γίνεται μόνο με απλό κείμενο, επειδή μια κανονική έκφραση θα μπορούσε να καθυστερήσει το παράθυρο. {find}",
  "search.scrollback.filtered":
    "Δεν έγινε αναζήτηση: ένα πλαίσιο περιέχει κείμενο και τίποτα για την προέλευσή του (ούτε branch, ούτε μηχάνημα, ούτε κατάσταση εξόδου, ούτε agent). {named} {n, plural, one {είναι ενεργό} other {είναι ενεργά}}. Καθαρίστε για να γίνει ξανά αναζήτηση στα ανοιχτά πλαίσια.",
  "search.scrollback.heading": "Scrollback σε όλα τα πλαίσια",
  "search.scrollback.none":
    "Κανένα πλαίσιο δεν έχει ακόμη terminal, οπότε δεν υπάρχει scrollback για αναζήτηση. Μια καρτέλα που δεν εμφανίστηκε ποτέ στην οθόνη δεν έχει ξεκινήσει shell.",
  "search.scrollback.empty":
    "Καμία γραμμή που διαβάστηκε στα ανοιχτά terminal δεν ταιριάζει με «{query}». Ό,τι τύπωσε μια εντολή σε πλαίσιο που έχει κλείσει βρίσκεται στα Block.",
  "search.scrollback.covered":
    "Αυτή η γραμμή βρίσκεται στην κάρτα μιας ολοκληρωμένης εντολής, που είναι εκτός θέας όσο αυτό που εκτελείται καταλαμβάνει όλο το πλαίσιο.",
  "search.scrollback.closed": "Αυτό το πλαίσιο έκλεισε, οπότε το scrollback του δεν υπάρχει πια.",
  "search.scrollback.gone":
    "Αυτή η γραμμή δεν βρίσκεται πια στο πλαίσιο: καθαρίστηκε ή βγήκε από όσα κρατά το πλαίσιο.",
  "search.scrollback.find": "Το {chord} αναζητά στο πλαίσιο μπροστά σας, σε όλο του.",
  "search.scrollback.findUnbound": "Η Αναζήτηση στο terminal ψάχνει όλο το πλαίσιο μπροστά σας.",
  "search.prompt.noThread": "Αυτό καταγράφηκε χωρίς Thread, οπότε δεν υπάρχει κάποιο για άνοιγμα.",
  "keys.label": "Αναφορά πληκτρολογίου",
  "keys.title": "Πλήκτρα",
  "keys.filter": "Φιλτράρισμα κατά ενέργεια ή πλήκτρα",
  "keys.filter.label": "Φιλτράρισμα συντομεύσεων πληκτρολογίου",
  "keys.line": "Όπου τίποτα δεν απαντά σε ένα πάτημα, η γραμμή λέει γιατί.",
  "keys.notBound": "Χωρίς συντόμευση",
  "keys.unbound":
    "Η συντόμευση αφαιρέθηκε στις Ρυθμίσεις, στο Πληκτρολόγιο. Επαναφέρετε εκεί τη γραμμή για να πάρετε πίσω την προεπιλογή.",
  "keys.unreadable":
    "Αποθηκευμένη με πλήκτρα που αυτή η έκδοση δεν μπορεί να διαβάσει. Οι Ρυθμίσεις, στο Πληκτρολόγιο, την εμφανίζουν.",
  "keys.footer":
    "Οι συνδυασμοί που ισχύουν για εσάς, μαζί με τις προεπιλογές. Ένας συνδυασμός στον οποίο το Tervin δεν απαντά φτάνει άθικτος στο πρόγραμμα του πλαισίου.",
  "keys.settings": "Άνοιγμα Ρυθμίσεων",
  "keys.close": "Κλείσιμο",
  "explorer.label": "Αρχεία",
  "explorer.root.none": "Χωρίς φάκελο",
  "explorer.dotfiles.show": "Κρυφά αρχεία",
  "explorer.dotfiles.hide": "Απόκρυψη κρυφών αρχείων",
  "explorer.dotfiles.show.why": "Εμφάνιση αρχείων με τελεία",
  "explorer.dotfiles.hide.why": "Απόκρυψη αρχείων με τελεία",
  "explorer.ignored.show": "Αγνοημένα",
  "explorer.ignored.hide": "Απόκρυψη αγνοημένων",
  "explorer.ignored.show.why": "Εμφάνιση εγγραφών που αγνοεί το git",
  "explorer.ignored.hide.why": "Απόκρυψη εγγραφών που αγνοεί το git",
  "explorer.ignored.mark": "αγνοείται",
  "explorer.reveal": "Εμφάνιση στο Finder",
  "explorer.reveal.why": "Εμφάνιση του {name} στο Finder",
  "explorer.reveal.outside": "{reason} Πατήστε ξανά για να εμφανιστεί παρ’ όλα αυτά.",
  "explorer.refresh": "Ανανέωση",
  "explorer.refresh.why": "Νέα ανάγνωση κάθε ανοιχτού φακέλου",
  "explorer.refresh.notice":
    "Νέα ανάγνωση κάθε ανοιχτού φακέλου. Δεν υπάρχει παρακολούθηση αλλαγών, οπότε γίνεται νέα ανάγνωση και όταν το παράθυρο παίρνει την εστίαση.",
  "explorer.reading": "Ανάγνωση…",
  "explorer.symlink": "{path} (symlink)",
  "explorer.search.placeholder": "Αναζήτηση αρχείων",
  "explorer.search.label": "Αναζήτηση αρχείων κατά όνομα, και ανοιχτών αρχείων κατά περιεχόμενο",
  "explorer.search.clear": "Καθαρισμός",
  "explorer.search.clear.why": "Καθαρισμός της αναζήτησης και εμφάνιση ξανά του δέντρου",
  "explorer.search.searching": "Αναζήτηση…",
  "explorer.search.paths": "Διαδρομές",
  "explorer.search.content": "Στα ανοιχτά αρχεία",
  "explorer.search.paths.none":
    "Καμία διαδρομή δεν ταιριάζει, σε {count} {n, plural, one {αρχείο} other {αρχεία}} στο ευρετήριο.",
  "explorer.search.paths.unindexed":
    "Καμία διαδρομή δεν ταιριάζει. Το ευρετήριο αρχείων δεν έχει δημιουργηθεί για αυτόν τον φάκελο.",
  "explorer.search.truncated":
    "Το ευρετήριο περιορίστηκε σε {count} εγγραφές και δεν έφτασε σε όλα τα αρχεία. Αναδομήστε το από τα Task.",
  "explorer.search.content.none":
    "Κανένα κείμενο δεν ταιριάζει, σε {n, plural, one {# ανοιχτό αρχείο} other {# ανοιχτά αρχεία}}.",
  "explorer.search.content.empty":
    "Δεν υπάρχουν ανοιχτά αρχεία, οπότε δεν υπάρχει κείμενο για αναζήτηση. Όποιο αρχείο ανοίγετε προστίθεται εδώ.",
  "explorer.search.content.refused": "Δεν έγινε αναζήτηση στο {name}. {reason}",
  "explorer.search.content.line": "γραμμή {line}",
  "explorer.search.content.more":
    "{n, plural, one {# ακόμη αντιστοιχία σε αυτό το αρχείο} other {# ακόμη αντιστοιχίες σε αυτό το αρχείο}}",
  "pane.copy.refused":
    "Το πρόχειρο αρνήθηκε την εγγραφή, οπότε δεν αντιγράφηκε τίποτα. Η επιλογή υπάρχει ακόμη, και το Command-C την αντιγράφει.",
  "pane.paste.elsewhere":
    "Δεν επικολλήθηκε τίποτα: το πλαίσιο ήταν σε άλλο σημείο όταν διαβάστηκε το πρόχειρο.",
  "pane.paste.refused":
    "Δεν ήταν δυνατό να διαβαστεί το πρόχειρο, οπότε δεν επικολλήθηκε τίποτα. Το Command-V το επικολλά.",
  "pane.copy.joined": "Αντιγραφή με ενωμένες γραμμές",
  "pane.copy.joined.done":
    "{n, plural, one {Αντιγράφηκε, με αφαίρεση # αλλαγής γραμμής.} other {Αντιγράφηκε, με αφαίρεση # αλλαγών γραμμής.}}",
  "pane.copy.joined.none":
    "Δεν αντιγράφηκε τίποτα: καμία επιλεγμένη γραμμή δεν είχε σπάσει στην άκρη του πλαισίου. Το Command-C αντιγράφει την επιλογή όπως είναι.",
  "cover.word": "[καλυμμένο]",
  "cover.spoken": "καλυμμένο",
  "cover.press": "Καλυμμένη τιμή. Πατήστε για να εμφανιστεί για 10 δευτερόλεπτα.",
  "cover.none": "Δεν υπάρχει καλυμμένη τιμή στην οθόνη αυτού του πλαισίου.",
  "cover.copy.title": "Να αντιγραφεί μια καλυμμένη τιμή;",
  "cover.copy.body":
    "Αυτό που αντιγράφετε ή αποθηκεύετε περιέχει μια τιμή που είναι καλυμμένη στην οθόνη, ή μια γραμμή που τα δικά σας μοτίβα δεν έχουν διαβάσει. Γράφεται όπως το τύπωσε το πρόγραμμα, όπου μπορούν να το διαβάσουν άλλα προγράμματα.",
  "cover.copy.yes": "Αντιγραφή",
  "cover.copy.no": "Χωρίς αντιγραφή",
  "cover.pattern.invalid":
    "Το μοτίβο {pattern} δεν είναι κανονική έκφραση που το Tervin μπορεί να διαβάσει, οπότε δεν καλύπτει τίποτα.",
  "cover.pattern.stopped":
    "Το μοτίβο {pattern} χρειάστηκε πάνω από 2 δευτερόλεπτα και διακόπηκε. Δεν καλύπτει τίποτα μέχρι να το αλλάξετε ή να επανεκκινήσετε το Tervin.",
  "cover.pattern.unavailable":
    "Δεν ήταν δυνατό να εκτελεστεί το μοτίβο {pattern}, οπότε δεν καλύπτει τίποτα μέχρι να το αλλάξετε ή να επανεκκινήσετε το Tervin.",
  "cover.settings.switch": "Κάλυψη κλειδιών, token και κωδικών πρόσβασης",
  "cover.settings.switch.hint":
    "Στο terminal, σε προγράμματα πλήρους οθόνης, στις κάρτες εντολών, στο Ιστορικό, στην αναζήτηση και στο αντιγραμμένο κείμενο. Ένα πάτημα εμφανίζει μία για 10 δευτερόλεπτα, και η αντιγραφή της ρωτά πρώτα.",
  "cover.settings.hint":
    "Αυτό αλλάζει μόνο ό,τι σχεδιάζεται και τίποτα άλλο. Το πρόγραμμα τύπωσε την τιμή, αυτή εξακολουθεί να καταγράφεται στο Ιστορικό, και agent και script τη διαβάζουν όπως πριν. Μια τιμή εντοπίζεται από τη μορφή της, οπότε ένα μοτίβο μπορεί να χάσει κάποια. Οι εγκρίσεις, τα Thread των agent, το Review και ο επεξεργαστής αρχείων δεν καλύπτονται.",
  "cover.settings.patterns":
    "Δικά σας μοτίβα · μία κανονική έκφραση ανά γραμμή, αποθηκευμένη ως απλό κείμενο, οπότε γράψτε τη μορφή μιας τιμής και όχι την τιμή",
  "dictation.off":
    "Η υπαγόρευση είναι ανενεργή, οπότε το μικρόφωνο δεν άνοιξε. Ενεργοποιήστε την στις Ρυθμίσεις, Εμφάνιση, Υπαγόρευση.",
  "dictation.nowhere":
    "Υπαγορεύστε από την επιφάνεια Terminal, στο πεδίο μηνύματος ή στην προτροπή ενός πλαισίου.",
  "dictation.noPrompt":
    "Αυτό το πλαίσιο δεν βρίσκεται σε προτροπή που το Tervin να βλέπει, και ένα πρόγραμμα διαβάζει τις λέξεις ως πλήκτρα, οπότε δεν πληκτρολογήθηκε τίποτα. Υπαγορεύστε στο πεδίο μηνύματος, διαβάστε το και πατήστε Πληκτρολόγηση.",
  "dictation.password":
    "Αυτό το πλαίσιο διαβάζει κάτι που δεν δείχνει, όπως κωδικό πρόσβασης. Το μικρόφωνο είναι κλειστό και δεν πληκτρολογήθηκε τίποτα.",
  "dictation.gone": "Δεν υπάρχει εκεί κάτι στο οποίο να υπαγορεύσετε, οπότε δεν πληκτρολογήθηκε τίποτα.",
  "dictation.paneGone":
    "Το πλαίσιο στο οποίο υπαγορεύατε τερματίστηκε. Το μικρόφωνο είναι κλειστό και οι λέξεις δεν διατηρήθηκαν.",
  "dictation.limit": "Το μικρόφωνο κλείνει μετά από δύο λεπτά. Πατήστε ξανά για να συνεχίσετε.",
  "dictation.microphone": "Το μικρόφωνο σταμάτησε μόνο του, όπως όταν βγάζετε ακουστικά.",
  "dictation.failed": "Το macOS σταμάτησε να ακούει: {reason}",
  "dictation.nothing": "Δεν ακούστηκαν λέξεις.",
  "dictation.unheard":
    "Αυτό το παράθυρο δεν μπορούσε να ακούσει τις απαντήσεις του αναγνωριστή, οπότε το μικρόφωνο δεν άνοιξε.",
  "dictation.stillOn":
    "Το Tervin δεν μπόρεσε να κλείσει το μικρόφωνο: {reason}. Κλείνει από μόνο του δύο λεπτά αφότου άνοιξε.",
  "dictation.mark.asking": "Άνοιγμα του μικροφώνου",
  "dictation.mark.on": "Μικρόφωνο ανοιχτό",
  "dictation.mark.closing": "Μικρόφωνο κλειστό, τελευταίες λέξεις",
  "dictation.mark.composer": "για το πεδίο μηνύματος",
  "dictation.mark.pane": "για την προτροπή αυτού του πλαισίου",
  "dictation.mark.stop": "Διακοπή",
  "dictation.mark.discard": "Απόρριψη",
  "dictation.mark.cancel": "Ακύρωση",
  "dictation.button": "Υπαγόρευση",
  "dictation.button.stop": "Διακοπή υπαγόρευσης",
  "dictation.settings": "Υπαγόρευση",
  "dictation.settings.hint":
    "Το macOS μετατρέπει την ομιλία σας σε κείμενο σε αυτόν τον Mac. Μια γλώσσα που μπορεί να αναγνωρίσει μόνο στέλνοντας τον ήχο στην Apple απορρίπτεται. Το Tervin δεν διατηρεί ήχο και δεν κατεβάζει τίποτα.",
  "dictation.settings.programs":
    "Το macOS σας ρωτά δύο φορές την πρώτη φορά. Μόλις επιτρέψει στο Tervin να χρησιμοποιεί το μικρόφωνο, μπορεί να το χρησιμοποιεί και ένα πρόγραμμα σε πλαίσιο, ακόμη και agent, και το macOS δεν ρωτά ξανά.",
  "dictation.settings.switch": "Προσφορά υπαγόρευσης",
  "dictation.settings.switch.hint":
    "Ένα πάτημα ανοίγει το μικρόφωνο, και ένα δεύτερο πάτημα, το Escape ή δύο λεπτά το κλείνουν. Οι λέξεις περιμένουν στο πεδίο μηνύματος ή στην προτροπή και δεν στέλνονται.",
  "dictation.settings.language": "Γλώσσα υπαγόρευσης",
  "dictation.settings.language.why":
    "Μόνο οι γλώσσες που αναγνωρίζει το macOS σε αυτόν τον Mac. Προσθέστε μία στις Ρυθμίσεις συστήματος, Πληκτρολόγιο, Υπαγόρευση.",
  "dictation.settings.own": "Η γλώσσα αυτού του Mac",
  "dictation.settings.absent": "{language} (όχι σε αυτόν τον Mac)",
  "dictation.settings.elsewhere":
    "{n, plural, one {Μία ακόμη γλώσσα παραλείπεται} other {# ακόμη γλώσσες παραλείπονται}}, επειδή το macOS θα έστελνε τον ήχο στην Apple.",
  "pane.mouse.keep": "Να μη δίνεται το ποντίκι σε προγράμματα εδώ",
  "pane.mouse.give": "Να χρησιμοποιούν τα προγράμματα εδώ το ποντίκι",
  "pane.mouse.kept":
    "Τα προγράμματα σε αυτό το πλαίσιο δεν παίρνουν πια το ποντίκι: το σύρσιμο επιλέγει κείμενο.",
  "pane.mouse.given": "Τα προγράμματα σε αυτό το πλαίσιο παίρνουν ξανά το ποντίκι όταν το ζητήσουν.",
  "pane.mouse.none": "Δεν υπάρχει εδώ terminal του οποίου το ποντίκι να μπορεί να αλλάξει.",
  "pane.duplicate.noCommand":
    "Δεν έγινε αντίγραφο. Το Tervin δεν έχει πια εντολή που να φτάνει στον host αυτού του πλαισίου, και ένα shell εδώ θα ήταν σε αυτό το μηχάνημα.",
  "pane.link.remoteFile":
    "Αυτό το αρχείο βρίσκεται στον host του πλαισίου. Το Tervin δεν άνοιξε τίποτα, αφού η ίδια διαδρομή σε αυτό το μηχάνημα είναι άλλο αρχείο.",
  "pane.attachScreen": "Να επιτραπεί σε agent να διαβάσει ή να παρακολουθήσει αυτήν την οθόνη μία φορά",
  "pane.attachScreen.noTerminal": "Αυτό το πλαίσιο δεν έχει ενεργό terminal για ανάγνωση.",
  "pane.attachScreen.done":
    "Μέσα σε πέντε λεπτά, ένας agent μπορεί να πάρει αυτήν την οθόνη μία φορά με tervin ctl read-screen, ή να παρακολουθήσει το πλαίσιο μία φορά για κείμενο με wait-text, στο οποίο απαντάται μόνο ναι ή όχι.",
  "pane.watchScreen.began":
    "Ένας agent παρακολουθεί ένα πλαίσιο που επισυνάψατε για κάποιο κείμενο. Το μενού του έχει Ανάκληση αυτής της οθόνης.",
  "pane.takeScreenBack": "Ανάκληση αυτής της οθόνης",
  "pane.takeScreenBack.done":
    "Κανένας agent δεν μπορεί τώρα να διαβάσει ή να παρακολουθήσει εκείνη την οθόνη.",
  "pane.takeScreenBack.late":
    "Δεν υπήρχε κάτι για ανάκληση: ένας agent την είχε ήδη χρησιμοποιήσει, ή είχαν περάσει πέντε λεπτά.",
  "explorer.copyPath": "Αντιγραφή διαδρομής",
  "explorer.menu.label": "Ενέργειες για το {name}",
  "explorer.menu.open": "Άνοιγμα",
  "explorer.menu.insert": "Εισαγωγή διαδρομής στο terminal",
  "explorer.menu.agent": "Επισύναψη σε prompt agent",
  "explorer.menu.file": "Νέο αρχείο",
  "explorer.menu.folder": "Νέος φάκελος",
  "explorer.menu.rename": "Μετονομασία",
  "explorer.menu.trash": "Μετακίνηση στον Κάδο",
  "explorer.new": "Νέο",
  "explorer.new.why": "Δημιουργία αρχείου ή φακέλου στο {name}.",
  "explorer.change.name": "Όνομα",
  "explorer.change.cancel": "Ακύρωση",
  "explorer.change.keep": "Διατήρηση",
  "explorer.change.file.title": "Νέο αρχείο στο",
  "explorer.change.file.go": "Δημιουργία αρχείου",
  "explorer.change.folder.title": "Νέος φάκελος στο",
  "explorer.change.folder.go": "Δημιουργία φακέλου",
  "explorer.change.rename.title": "Μετονομασία",
  "explorer.change.rename.go": "Μετονομασία",
  "explorer.change.trash.title": "Μετακίνηση στον Κάδο:",
  "explorer.change.trash.go": "Μετακίνηση στον Κάδο",
  "explorer.change.trash.folder": "και όλα όσα περιέχει.",
  "explorer.change.trash.unsaved":
    "{n, plural, one {Υπάρχει εδώ μια μη αποθηκευμένη αλλαγή, και φεύγει κι αυτή. Δεν βρίσκεται σε κανένα αρχείο, οπότε το Tervin δεν μπορεί να την επαναφέρει.} other {Υπάρχουν εδώ # μη αποθηκευμένες αλλαγές, και φεύγουν κι αυτές. Δεν βρίσκονται σε κανένα αρχείο, οπότε το Tervin δεν μπορεί να τις επαναφέρει.}}",
  "explorer.change.rename.unsaved":
    "{n, plural, one {Υπάρχει εδώ μια μη αποθηκευμένη αλλαγή. Πηγαίνει στο νέο όνομα μαζί με το αρχείο και εξακολουθεί να μην είναι αποθηκευμένη.} other {Υπάρχουν εδώ # μη αποθηκευμένες αλλαγές. Πηγαίνουν στο νέο όνομα μαζί με τα αρχεία τους και εξακολουθούν να μην είναι αποθηκευμένες.}}",
  "explorer.change.busy": "Ζητήθηκε, αναμονή απάντησης.",
  "explorer.change.needsName": "Πληκτρολογήστε πρώτα νέο όνομα.",
  "explorer.change.reads": "Το όνομα περιέχει κρυφό χαρακτήρα:",
  "explorer.change.editLeft":
    "Το Tervin κρατά ακόμη μια μη αποθηκευμένη αλλαγή κάτω από το {path}, όπου τώρα δεν υπάρχει αρχείο. Δημιουργήστε αρχείο με αυτό το όνομα και ανοίξτε το για να πάρετε πίσω την αλλαγή.",
  "explorer.change.editThere":
    "Δεν έγινε μετονομασία. Το Tervin κρατά ακόμη μια μη αποθηκευμένη αλλαγή με αυτό το όνομα, και αυτή θα την αντικαθιστούσε.",
  "explorer.menu.insert.nopane":
    "Δεν είναι ανοιχτό κανένα πλαίσιο, οπότε δεν υπάρχει πού να γραφτεί η διαδρομή.",
  "explorer.copyPath.why": "Αντιγραφή της διαδρομής του {name}.",
  "explorer.copyPath.done": "Αντιγράφηκε το {path}.",
  "explorer.copyPath.refused":
    "Το πρόχειρο αρνήθηκε την εγγραφή, οπότε δεν αντιγράφηκε τίποτα. Η διαδρομή βρίσκεται στην υπόδειξη αυτής της γραμμής.",
  "explorer.footer.click":
    "Ένα κλικ ανοίγει το αρχείο σε πίνακα: το markdown αποδοσμένο, μια εικόνα ή ένα PDF εμφανισμένο, οτιδήποτε άλλο ως δικό του κείμενο, με δυνατότητα επεξεργασίας όπου το Tervin μπορεί να το γράψει.",
  "explorer.footer.menu":
    "Δεξί κλικ σε μια γραμμή, ή πατήστε Shift-F10, για άνοιγμα, αντιγραφή, εισαγωγή, εμφάνιση, δημιουργία, μετονομασία ή μετακίνηση στον Κάδο. Η Εισαγωγή πληκτρολογεί τη διαδρομή στην προτροπή χωρίς Return.",
  "viewer.document": "Έγγραφο",
  "viewer.file": "Αρχείο",
  "viewer.picture": "Εικόνα",
  "viewer.bytes": " · {n} byte",
  "viewer.back": "Πίσω",
  "viewer.split": "Άνοιγμα σε διαχωρισμό",
  "viewer.split.why":
    "Εμφάνιση αυτού του αρχείου σε πλαίσιο δίπλα στο εστιασμένο. Μια μη αποθηκευμένη αλλαγή πηγαίνει μαζί του.",
  "viewer.save.otherView": "είναι ανοιχτό δύο φορές εδώ, και ο language server εργάζεται με το άλλο",
  "threadPane.name": "Συζήτηση",
  "threadPane.reading": "Ανάγνωση αυτού του Thread…",
  "threadPane.missing":
    "Αυτό το Thread δεν βρίσκεται εδώ. Διαγράφηκε, έφυγε από το ιστορικό λόγω ηλικίας ή καταγράφηκε από άλλο αντίγραφο του Tervin. Το πλαίσιο διατηρείται: κλείστε το όταν τελειώσετε.",
  "threadPane.unread": "Δεν ήταν δυνατό να διαβαστεί αυτό το Thread: {reason}",
  "threadPane.again": "Νέα ανάγνωση",
  "threadPane.deaf":
    "Αυτό το Thread δεν δέχεται τώρα μήνυμα: ο agent του δεν εκτελείται. Ό,τι πληκτρολογείτε διατηρείται εδώ, και δεν στέλνεται τίποτα.",
  "threadPane.astray":
    "Αυτό απευθύνεται στο «{title}», και αυτό το πλαίσιο στέλνει μόνο στο δικό του Thread. Στείλτε το από το πλαίσιο κάτω από τα terminal, ή αφαιρέστε το @όνομα.",
  "threadPane.notTerminal":
    "Αυτό το πλαίσιο δείχνει τη συζήτηση ενός agent, όχι terminal. Εστιάστε πρώτα σε terminal.",
  "threadPane.noFind": "Η Εύρεση λειτουργεί σε terminal ή αρχείο, και αυτό το πλαίσιο δείχνει συζήτηση.",
  "pagePane.name": "Ιστοσελίδα",
  "pagePane.bar": "Αυτή η σελίδα",
  "pagePane.back": "Πίσω",
  "pagePane.forward": "Εμπρός",
  "pagePane.reload": "Επαναφόρτωση",
  "pagePane.stop": "Διακοπή φόρτωσης",
  "pagePane.opening": "Άνοιγμα…",
  "pagePane.local": "Ιστοσελίδα σε αυτόν τον Mac",
  "pagePane.internet": "Σελίδα του διαδικτύου",
  "pagePane.keys": "Τα πλήκτρα πηγαίνουν στη σελίδα. Το ⌘L τα επαναφέρει",
  "pagePane.hidden":
    "Η σελίδα είναι κρυμμένη όσο κάτι βρίσκεται πάνω της, ή όσο μέρος αυτού του πλαισίου είναι εκτός θέας. Πατήστε Return εδώ για να πληκτρολογήσετε σε αυτήν όταν επιστρέψει.",
  "pagePane.gone": "Η σελίδα έκλεισε. Δεν διατηρήθηκε τίποτα από αυτήν.",
  "pagePane.again": "Νέο άνοιγμα",
  "pagePane.notKept":
    "Το Tervin δεν γράφει πού πήγατε στο διαδίκτυο, οπότε η διεύθυνση αυτής της σελίδας δεν υπάρχει πια εδώ. Εισαγάγετέ τη για να ανοίξετε ξανά τη σελίδα.",
  "pagePane.address": "Διεύθυνση",
  "pagePane.open": "Άνοιγμα",
  "pagePane.notTerminal": "Αυτό το πλαίσιο δείχνει ιστοσελίδα, όχι terminal. Εστιάστε πρώτα σε terminal.",
  "pagePane.noFind": "Η Εύρεση λειτουργεί σε terminal ή αρχείο, και αυτό το πλαίσιο δείχνει ιστοσελίδα.",
  "previews.split": "Άνοιγμα σε διαχωρισμό",
  "previews.split.why":
    "Νέο άνοιγμα αυτής της διεύθυνσης σε πλαίσιο δίπλα στο εστιασμένο. Αυτό το παράθυρο μένει.",
  "filePane.unsaved": "Μη αποθηκευμένο",
  "filePane.kept":
    "Το μη αποθηκευμένο κείμενο του {path} διατηρείται σε αυτό το παράθυρο μέχρι να τερματιστεί το Tervin. Ανοίξτε ξανά το αρχείο για να το αποθηκεύσετε.",
  "filePane.notTerminal": "Αυτό το πλαίσιο δείχνει αρχείο, όχι terminal. Εστιάστε πρώτα σε terminal.",
  "filePane.noFind":
    "Αυτό το αρχείο δεν είναι ανοιχτό σε επεξεργαστή, οπότε δεν υπάρχει κάτι για αναζήτηση εδώ.",
  "viewer.closeAll": "{n, plural, one {Κλείσιμο} other {Κλείσιμο και των #}}",
  "viewer.tabs.label": "Αρχεία ανοιχτά σε αυτόν τον πίνακα",
  "viewer.tabs.close": "Κλείσιμο του {name}",
  "viewer.changed.reloaded": "Αυτό το αρχείο άλλαξε στον δίσκο και ο πίνακας το φόρτωσε ξανά.",
  "viewer.changed.goneClean": "Αυτό το αρχείο δεν υπάρχει πια στον δίσκο. Αυτό είναι ό,τι περιείχε.",
  "viewer.changed.gone": "Αυτό το αρχείο δεν υπάρχει πια στον δίσκο. Η αλλαγή σας είναι ακόμη εδώ.",
  "viewer.changed.conflict": "Αυτό το αρχείο άλλαξε στον δίσκο ενώ το επεξεργαζόσασταν.",
  "viewer.changed.counts":
    "{added, plural, one {# γραμμή} other {# γραμμές}} προστέθηκαν και {removed, plural, one {# αφαιρέθηκε} other {# αφαιρέθηκαν}} στον δίσκο.",
  "viewer.changed.reading": "Ανάγνωση της έκδοσης στον δίσκο…",
  "viewer.changed.others":
    "{n, plural, one {# άλλο ανοιχτό αρχείο άλλαξε στον δίσκο} other {# άλλα ανοιχτά αρχεία άλλαξαν στον δίσκο}}: {names}.",
  "viewer.changed.notWatched":
    "Το Tervin δεν παρακολουθεί αυτό το αρχείο, οπότε δεν μπορεί να σας πει αν αλλάξει: {reason} Μια αποθήκευση εξακολουθεί να συγκρίνει ολόκληρο το αρχείο και εξακολουθεί να αρνείται να γράψει πάνω από την αλλαγή κάποιου άλλου.",
  "viewer.keepMine": "Διατήρηση της δικής μου",
  "viewer.keepMine.why":
    "Διατηρεί την αλλαγή σας και κάνει την έκδοση στον δίσκο αυτήν που θα αντικαθιστούσε μια αποθήκευση. Δεν γράφεται τίποτα μέχρι να πατήσετε Αποθήκευση.",
  "viewer.takeTheirs": "Λήψη της άλλης",
  "viewer.takeTheirs.why": "Αντικαθιστά την αλλαγή σας με την έκδοση στον δίσκο. Θα σας ζητηθεί επιβεβαίωση",
  "viewer.takeTheirs.ask":
    "Να ληφθεί η έκδοση στον δίσκο; Η αλλαγή σας χάνεται, και το Tervin δεν μπορεί να την επαναφέρει.",
  "viewer.takeTheirs.confirm": "Λήψη της άλλης",
  "viewer.takeTheirs.cancel": "Διατήρηση της δικής μου",
  "viewer.compare": "Σύγκριση",
  "viewer.compare.close": "Πίσω στο αρχείο",
  "viewer.compare.why": "Δείχνει την αλλαγή σας και την έκδοση στον δίσκο δίπλα δίπλα. Δεν γράφεται καμία.",
  "viewer.compare.mine": "Η αλλαγή σας",
  "viewer.compare.theirs": "Στον δίσκο",
  "viewer.reading": "Ανάγνωση…",
  "viewer.mode.label": "Πώς εμφανίζεται αυτό το αρχείο",
  "viewer.mode.edit": "Επεξεργασία",
  "viewer.mode.edit.why": "Οι χαρακτήρες του αρχείου, σε πλαίσιο όπου μπορείτε να πληκτρολογήσετε",
  "viewer.mode.preview": "Προεπισκόπηση",
  "viewer.mode.preview.why":
    "Το έγγραφο που σχηματίζουν αυτοί οι χαρακτήρες, μαζί με τη μη αποθηκευμένη αλλαγή σας",
  "viewer.discard.ask": "Να απορριφθεί αυτή η αλλαγή; Το Tervin δεν μπορεί να την επαναφέρει.",
  "viewer.discard.confirm": "Απόρριψη",
  "viewer.discard.cancel": "Διατήρηση",
  "viewer.discard": "Απόρριψη της αλλαγής",
  "viewer.discard.why": "Πετά αυτήν την αλλαγή. Θα σας ζητηθεί επιβεβαίωση",
  "viewer.state.edited": "Αυτή η αλλαγή δεν βρίσκεται ακόμη στο αρχείο.",
  "viewer.state.saved": "Το αρχείο ταιριάζει με όσα φαίνονται στην οθόνη.",
  "viewer.save": "Αποθήκευση",
  "viewer.saving": "Αποθήκευση…",
  "viewer.save.why": "Εγγραφή αυτού στο {path}, αντικαθιστώντας ό,τι υπάρχει εκεί",
  "viewer.save.nothing": "Δεν άλλαξε τίποτα ακόμη",
  "viewer.save.unformatted": "Δεν μορφοποιήθηκε: {why}",
  "viewer.autosave.done": "Αποθηκεύτηκε από μόνο του.",
  "viewer.autosave.held":
    "Δεν αποθηκεύεται από μόνο του, επειδή το αρχείο δεν είναι αυτό από το οποίο ξεκίνησε η αλλαγή ή η τελευταία αποθήκευση απορρίφθηκε. Πατήστε Αποθήκευση για να το δοκιμάσετε.",
  "viewer.picture.damaged":
    "Η εικόνα είναι κατεστραμμένη ή είναι είδους που αυτό το παράθυρο δεν μπορεί να σχεδιάσει.",
  "viewer.pdf.page": "Σελίδα {page} από {pages}",
  "viewer.pdf.previous": "Προηγούμενη σελίδα",
  "viewer.pdf.next": "Επόμενη σελίδα",
  "viewer.code.prompt": "Στην προτροπή",
  "viewer.code.prompt.why":
    "Το πληκτρολογεί στην προτροπή του εστιασμένου πλαισίου και κλείνει αυτόν τον πίνακα. Δεν στέλνεται Return μαζί του. Ισχύουν οι συντομεύσεις πλήκτρων του shell σας.",
  "viewer.code.noPane": "Δεν υπάρχει πλαίσιο όπου να πληκτρολογηθεί.",
  "viewer.code.password":
    "Το εστιασμένο πλαίσιο διαβάζει είσοδο που δεν εμφανίζει, όπως κωδικό πρόσβασης, οπότε δεν πληκτρολογήθηκε τίποτα εκεί.",
  "viewer.code.noPrompt":
    "Το Tervin δεν βλέπει προτροπή στο εστιασμένο πλαίσιο: ίσως ένα πρόγραμμα διαβάζει εκεί, ή το shell του δεν λέει πού είναι η προτροπή του. Δεν πληκτρολογήθηκε τίποτα.",
  "viewer.code.lines":
    "Αυτό το μπλοκ έχει περισσότερες από μία γραμμές, και ένα shell εκτελεί κάθε γραμμή που τελειώνει με αλλαγή γραμμής, οπότε δεν πληκτρολογήθηκε τίποτα. Επιλέξτε τη γραμμή που θέλετε και αντιγράψτε τη.",
  "viewer.diagram.alt":
    "Διάγραμμα σχεδιασμένο από το κείμενο Mermaid αυτού του αρχείου, που δείχνει η Επεξεργασία",
  "viewer.diagram.broken": "Δεν σχεδιάστηκε, οπότε εμφανίζεται το κείμενό του. {why}",
  "viewer.editable.label": "{name}, με δυνατότητα επεξεργασίας",
  "viewer.refused.copyPath": "Αντιγραφή διαδρομής",
  "viewer.refused.copyPath.why": "Αντιγράφει το {path} για να το ανοίξετε αλλού",
  "viewer.find": "Εύρεση",
  "viewer.vim.missing":
    "Τα πλήκτρα Vim είναι ενεργά στις Ρυθμίσεις και δεν φορτώθηκαν, οπότε αυτός ο επεξεργαστής δεν τα έχει.",
  "viewer.find.why": "Εύρεση και αντικατάσταση σε αυτό το αρχείο",
  "viewer.language.none": "Απλό κείμενο",
  "viewer.language.none.why":
    "Το Tervin δεν έχει γραμματική για αυτό το είδος αρχείου, οπότε δεν χρωματίζεται. Το αρχείο δεν αλλάζει σε καμία περίπτωση.",
  "viewer.language.why":
    "Αναλύθηκε ως {name}, με επιλογή από το όνομα του αρχείου. Το χρώμα είναι αυτή η ανάλυση και δεν ελέγχθηκε τίποτα άλλο.",
  "viewer.footer.editor":
    "Μια μη αποθηκευμένη αλλαγή διατηρείται όσο κοιτάτε άλλα αρχεία και όσο αυτός ο πίνακας είναι κλειστός, και επιστρέφει όταν επιστρέψει το αρχείο. Το χρώμα είναι ανάλυση: το όνομα του αρχείου διαλέγει μία γραμματική από σταθερό πίνακα, ένα όνομα χωρίς καταχώριση δεν χρωματίζεται, και το Tervin δεν ελέγχει αν το αρχείο μεταγλωττίζεται. Ό,τι λέει ένας language server που ενεργοποιήσατε βρίσκεται στη γραμμή πιο πάνω.",
  "viewer.footer.editor.press": "Δεν γράφεται τίποτα μέχρι να πατήσετε Αποθήκευση.",
  "viewer.footer.editor.autosave":
    "Μια αλλαγή γράφεται ένα δευτερόλεπτο αφότου σταματήσετε να πληκτρολογείτε, όσο αυτό το αρχείο είναι στην οθόνη. Όχι όπου το αρχείο άλλαξε στον δίσκο.",
  "viewer.footer.picture": "Διαβάστηκε όταν άνοιξε. Μια αλλαγή στο αρχείο εμφανίζεται όταν το ανοίξετε ξανά.",
  "viewer.footer.svg":
    "Η εικόνα που σχεδιάζει αυτό το κείμενο. Δεν εκτελείται κανένα script σε αυτήν, και δεν λαμβάνεται τίποτα από όσα κατονομάζει.",
  "viewer.footer.pdf":
    "Κάθε σελίδα σχεδιάζεται ως εικόνα. Οι σύνδεσμοι, οι σημειώσεις και τα πεδία φόρμας δεν σχεδιάζονται, τίποτα στο αρχείο δεν εκτελείται, και το κείμενό του δεν μπορεί να επιλεγεί εδώ.",
  "viewer.footer.rendered.edit": "τη μη αποθηκευμένη αλλαγή σας",
  "viewer.footer.rendered.file": "το ίδιο το κείμενο του αρχείου",
  "viewer.footer.rendered":
    "Αποδόθηκε από {from}. Η HTML εμφανίζεται όπως είναι γραμμένη και δεν σχεδιάζεται, οι εικόνες κατονομάζονται και δεν λαμβάνονται, και ένας σύνδεσμος ανοίγει μέσω του Tervin (στον browser σας, στον επεξεργαστή σας ή εδώ) και ποτέ σε αυτό το παράθυρο.",
  "viewer.footer.plain":
    "Τίποτα δεν χρωματίζεται κατά γλώσσα: σε ποια γλώσσα είναι ένα αρχείο θα ήταν εικασία από το όνομά του, και το Tervin δεν χρωματίζει εικασίες.",
  "viewer.footer.noEditor":
    " Δεν υπάρχει επεξεργαστής εδώ: η εγγραφή σε αυτό το αρχείο δεν ήταν δυνατή, και ο λόγος βρίσκεται πιο πάνω.",
  "viewer.noNewline": "Δεν υπάρχει αλλαγή γραμμής στο τέλος του αρχείου.",
  "lsp.label": "Language server",
  "lsp.off":
    "Τα σφάλματα, η πληροφορία στο πέρασμα του δείκτη και η μετάβαση στον ορισμό από το {server} είναι ανενεργά για αυτό το έργο.",
  "lsp.absent": "Δεν υπάρχουν εδώ σφάλματα, πληροφορία στο πέρασμα του δείκτη ή ορισμοί: {why}",
  "lsp.idle": "Το {server} είναι ενεργό για αυτό το έργο και δεν εκτελείται.",
  "lsp.starting": "Το {server} ξεκινά.",
  "lsp.stopped": "Το {server} σταμάτησε, οπότε τίποτα δεν ελέγχει αυτό το αρχείο: {why}",
  "lsp.waiting": "Το {server} εκτελείται και δεν έχει απαντήσει ακόμη για αυτό το κείμενο.",
  "lsp.busy": "Εργάζεται ακόμη: {what}.",
  "lsp.nothing": "Το {server} δεν ανέφερε τίποτα για αυτό το κείμενο.",
  "lsp.nothingYet": "Το {server} δεν έχει αναφέρει τίποτα για αυτό το κείμενο μέχρι τώρα.",
  "lsp.counts":
    "{server}: {errors, plural, one {# σφάλμα} other {# σφάλματα}}, {warnings, plural, one {# προειδοποίηση} other {# προειδοποιήσεις}}, {notes, plural, one {# σημείωση} other {# σημειώσεις}} σε αυτό το κείμενο.",
  "lsp.unnumbered":
    "Δεν λέει ποια αλλαγή αφορούν οι αναφορές του, οπότε μπορεί να αφορούν κάποια προηγούμενη.",
  "lsp.notRead": "Ο language server δεν έχει διαβάσει ακόμη αυτό το κείμενο. Δοκιμάστε ξανά σε λίγο.",
  "lsp.moved": "Το κείμενο άλλαξε όσο απαντούσε ο language server.",
  "lsp.said": "Το {server} λέει: {words}",
  "lsp.refused": "Το {server} ζήτησε από το Tervin να {what}. Το Tervin αρνήθηκε.",
  "lsp.severity.error": "Σφάλμα",
  "lsp.severity.warning": "Προειδοποίηση",
  "lsp.severity.information": "Σημείωση",
  "lsp.severity.hint": "Υπόδειξη",
  "lsp.list.show": "Εμφάνιση της λίστας",
  "lsp.list.hide": "Απόκρυψη της λίστας",
  "lsp.list.more": "{n, plural, one {# ακόμη δεν εμφανίζεται} other {# ακόμη δεν εμφανίζονται}}.",
  "lsp.describe": "Περιγραφή",
  "lsp.describe.why": "Τι λέει ο language server για το όνομα στον δρομέα",
  "lsp.describe.none": "Ο language server δεν έχει κάτι να πει για αυτό το σημείο.",
  "lsp.define": "Μετάβαση στον ορισμό",
  "lsp.define.why": "Ανοίγει το σημείο όπου ορίζεται το όνομα στον δρομέα ({key} στον επεξεργαστή)",
  "lsp.define.none": "Ο language server δεν βρήκε ορισμό για αυτό το σημείο.",
  "lsp.define.closed": "Δεν άνοιξε: {why}",
  "lsp.format.none": "Το Tervin δεν έχει language server για αυτό το είδος αρχείου.",
  "lsp.format.notRunning": "Το {server} δεν εκτελείται για αυτό το έργο.",
  "lsp.format.cannot": "Το {server} λέει ότι δεν μορφοποιεί.",
  "lsp.format.notYet": "Το Tervin δεν έχει αναζητήσει ακόμη τον language server αυτού του αρχείου.",
  "lsp.format.outside": "Το {server} ζήτησε να αλλάξει γραμμές που αυτό το αρχείο δεν έχει.",
  "lsp.format.large": "Μορφοποιημένο, θα ήταν μεγαλύτερο από όσα αποθηκεύει αυτός ο πίνακας.",
  "lsp.format.slow": "Το {server} δεν απάντησε εγκαίρως.",
  "lsp.look": "Νέος έλεγχος",
  "lsp.turnOn": "Ενεργοποίηση…",
  "lsp.turnOff": "Απενεργοποίηση",
  "lsp.turnOff.why": "Το σταματά και ξεχνά το «ναι» σας για αυτό το έργο",
  "lsp.again": "Νέα εκκίνηση",
  "lsp.consent.what":
    "Να ξεκινήσει το {server} για αυτό το έργο; Το Tervin το ξεκινά τώρα, και κάθε φορά που ανοίγετε εδώ ένα αρχείο που διαβάζει, μέχρι να το απενεργοποιήσετε.",
  "lsp.consent.program": "Πρόγραμμα",
  "lsp.consent.real": "Που είναι το",
  "lsp.consent.args": "Ορίσματα",
  "lsp.consent.noArgs": "κανένα",
  "lsp.consent.folder": "Φάκελος",
  "lsp.consent.can":
    "Εκτελείται με τα δικαιώματά σας: μπορεί να εκτελέσει τον κώδικα αυτού του έργου και να χρησιμοποιήσει το δίκτυο, και το Tervin δεν το παρακολουθεί ούτε το σταματά. Του δίνεται το κείμενο των αρχείων που ανοίγετε εδώ, μαζί με τις μη αποθηκευμένες αλλαγές.",
  "lsp.consent.yes": "Εκκίνηση για αυτό το έργο",
  "lsp.consent.no": "Όχι τώρα",
  "viewer.link.external": "Ανοίγει το {url} στον browser σας, ή στην εφαρμογή που διαλέξατε για αυτό",
  "viewer.link.here": "Ανοίγει το {path} εδώ",
  "viewer.link.anchor": "Μεταβαίνει σε εκείνο το σημείο του εγγράφου",
  "viewer.link.noOpener":
    "Δεν ήταν δυνατό να ανοίξει το {url}: αυτή η έκδοση δεν έχει τρόπο να ανοίγει συνδέσμους.",
  "review.count": "{n, plural, one {# σύνολο αλλαγών} other {# σύνολα αλλαγών}}",
  "review.files": "{n, plural, one {# αρχείο} other {# αρχεία}}",
  "review.filesChanged": "{n, plural, one {# αρχείο άλλαξε} other {# αρχεία άλλαξαν}}",
  "review.position": "Αρχείο {i} από {n}",
  "review.more": "{n, plural, one {Εμφάνιση # ακόμη αρχείου} other {Εμφάνιση # ακόμη αρχείων}}",
  "review.scopeWord.uncommitted": "Χωρίς commit",
  "review.refresh": "Ανανέωση",
  "review.refresh.busy": "Ανανέωση",
  "review.checkout.project": "Ο φάκελος του έργου σας",
  "review.notice.noChangeInScope": "Το {path} δεν έχει αλλαγή χωρίς commit. Το Review δείχνει ό,τι έχει.",
  "review.notice.worktreeGone":
    "Το δικό του αντίγραφο του repo εκείνου του agent δεν είναι πια ανοιχτό. Το Review δείχνει τον φάκελο του έργου.",
  "review.changedBy": "άλλαξε από {who}",
  "review.changedBy.none": "κανένας agent δεν ανέφερε ότι το άλλαξε",
  "review.empty.worktree":
    "Δεν υπάρχουν αλλαγές χωρίς commit στο {branch}. Η εργασία που εκείνος ο agent έκανε commit στο branch δεν εμφανίζεται εδώ.",
  "review.empty.committed":
    "Δεν υπάρχουν αλλαγές χωρίς commit στο {branch}. Όσα έκανε commit το branch του βρίσκονται πιο πάνω.",
  "review.empty.project":
    "Ούτε κάποιο αντίγραφο του repo που αναγράφεται εδώ έχει. Το αντίγραφο ενός Task δεν είναι σε αυτήν τη λίστα: εμφανίζεται όταν το Task είναι σε αξιολόγηση και επιλεγεί πιο πάνω. Το Tervin δεν κάνει ποτέ commit εκ μέρους σας.",
  "review.acceptFile": "Αποδοχή αρχείου",
  "review.rejectFile": "Απόρριψη αρχείου",
  "review.acceptHunk": "Αποδοχή hunk",
  "review.rejectHunk": "Απόρριψη hunk",
  "review.reject.hunk.confirm":
    "Να απορριφθεί αυτό το hunk του {path}; Δεν βρίσκεται σε κανένα commit ούτε στο index, οπότε το Tervin δεν μπορεί να το επαναφέρει.",
  "review.acceptAll": "{n, plural, one {Αποδοχή # αρχείου} other {Αποδοχή και των # αρχείων}}",
  "review.rejectAll": "Απόρριψη όλων",
  "review.reject.file.confirm":
    "Να απορριφθούν οι αλλαγές στο {path} που δεν έγιναν αποδεκτές; Δεν βρίσκονται σε κανένα commit ούτε στο index, οπότε το Tervin δεν μπορεί να τις επαναφέρει.",
  "review.reject.all.confirm":
    "Να απορριφθούν οι αλλαγές που δεν έγιναν αποδεκτές σε {n, plural, one {# αρχείο} other {# αρχεία}}; Δεν βρίσκονται σε κανένα commit ούτε στο index, οπότε το Tervin δεν μπορεί να τις επαναφέρει.",
  "review.reject.do": "Απόρριψη",
  "review.reject.cancel": "Ακύρωση",
  "review.applying": "Εφαρμογή",
  "review.applied": "Εφαρμόστηκαν {done} από {n, plural, one {# αρχείο} other {# αρχεία}}.",
  "review.failed": "Το {path} δεν εφαρμόστηκε: {reason}",
  "review.changedSince":
    "άλλαξε αφού το διάβασε το Review. Κοιτάξτε το ξανά πριν το αποδεχτείτε ή το απορρίψετε.",
  "review.nothingToAccept":
    "Τίποτα εδώ δεν μπορεί να γίνει αποδεκτό: κάθε αλλαγή είναι ήδη staged, ή βρίσκεται σε αρχείο που το Tervin δεν μπορεί να κάνει stage.",
  "review.accepted": "Κάθε αλλαγή σε αυτό το αρχείο είναι staged.",
  "review.cannot.untracked":
    "το git δεν παρακολουθεί ακόμη αυτό το αρχείο, οπότε το Tervin δεν μπορεί να το κάνει stage ή να το απορρίψει. Χρησιμοποιήστε git add, ή διαγράψτε το, σε ένα shell.",
  "review.cannot.outside":
    "Το Tervin δεν δημιούργησε αυτό το αντίγραφο του repo, οπότε δεν κάνει stage ούτε απορρίπτει τίποτα σε αυτό. Χρησιμοποιήστε git σε ένα shell.",
  "review.cannot.binary":
    "Το Tervin δεν μπορεί να κάνει stage ή να απορρίψει δυαδικό αρχείο. Χρησιμοποιήστε git σε ένα shell.",
  "review.cannot.unmerged": "Αυτό το αρχείο έχει σύγκρουση merge. Επιλύστε τη στις Συγκρούσεις, πιο πάνω.",
  "review.binary": "Το {path} είναι δυαδικό αρχείο. Το Tervin δείχνει ότι άλλαξε, όχι πώς.",
  "review.tests": "Τεστ: {passed} πέρασαν, {failed} απέτυχαν",
  "review.tests.skipped": ", {n} παραλείφθηκαν",
  "review.tests.from": "τελευταία εκτέλεση που κατέγραψε αυτός ο agent: {command}",
  "review.tests.show": "Εμφάνιση του αποτυχημένου τεστ",
  "review.attribution.noMerge": "Το Tervin δεν κάνει merge αυτά.",
  "review.attribution.fileLevel":
    "Η απόδοση γίνεται σε επίπεδο αρχείου: τα συμβάντα κατονομάζουν το αρχείο που άλλαξε, όχι τις γραμμές.",
  "review.attribution.fileLevel.overlap":
    "Η απόδοση γίνεται σε επίπεδο αρχείου: τα συμβάντα κατονομάζουν το αρχείο που άλλαξε, όχι τις γραμμές, οπότε είναι το ίδιο αρχείο και όχι απαραίτητα η ίδια περιοχή.",
  "connections.forwards.idle":
    "Η Εκκίνηση ανοίγει μία σύνδεση ssh που μεταφέρει κάθε προώθηση που δηλώνεται πιο πάνω.",
  "connections.shortcut.palette": "Συνδέσεις στην παλέτα εντολών",
  "palette.id.fixed": "Σταθερό: είναι το όνομα του αρχείου και αυτό που αποθηκεύει ο χώρος εργασίας.",
  "palette.id.new": "Το όνομα αρχείου που γράφει μια εξαγωγή, και αυτό που αποθηκεύει ο χώρος εργασίας.",
  "settings.acp.addedRunner":
    "Προστέθηκε το {name}. Βρέθηκε το {runner}. Η προσθήκη αυτού του προφίλ δεν εκτέλεσε το {package}.",
  "settings.acp.replaces":
    "Έχετε ήδη προφίλ στο οποίο ανήκει αυτό το όνομα, το {name}. Η Προσθήκη το αντικαθιστά, μαζί με την εντολή, το περιβάλλον και τις ρυθμίσεις του.",
  "settings.acp.thePackage": "το πακέτο που κατονομάζει",
  "settings.acp.unconfirmed": "Το Tervin δεν μπόρεσε να επιβεβαιώσει ότι η εντολή εκτελείται.",
  "settings.binding.noChord":
    "Καταγράψτε πρώτα έναν συνδυασμό ή ακολουθία: η συντόμευση δεν έχει με τι να ενεργοποιηθεί.",
  "settings.binding.pressChord": "Πατήστε τον συνδυασμό. Το Escape ακυρώνει.",
  "settings.binding.pressFirst": "Πατήστε τον πρώτο συνδυασμό της ακολουθίας. Το Escape ακυρώνει.",
  "settings.composer.emacs": "Emacs / readline",
  "settings.composer.emacs.note":
    "Τα πλήκτρα που δεν αναγνωρίζονται φτάνουν και πάλι στην πλατφόρμα, οπότε τα νεκρά πλήκτρα και η είσοδος IME εξακολουθούν να λειτουργούν.",
  "settings.composer.emacs.why": "C-a, C-e, C-k, C-u, C-w, C-y, M-b, M-f: αυτό που κάνει το shell σας.",
  "settings.composer.native": "Native",
  "settings.composer.native.note":
    "Δεν δεσμεύονται συντομεύσεις. Διαλέξτε λειτουργία αν τα χέρια σας περιμένουν κάποια.",
  "settings.composer.native.why": "Ακριβώς ό,τι κάνει κάθε άλλο πεδίο κειμένου σε αυτό το σύστημα.",
  "settings.composer.vim": "Vim",
  "settings.composer.vim.note":
    "Το Escape βγαίνει από τη λειτουργία εισαγωγής. Το πεδίο μηνύματος δείχνει NORMAL ή INSERT, επειδή μια αόρατη κατάσταση λειτουργίας είναι χειρότερη από καθόλου modal επεξεργασία.",
  "settings.composer.vim.why":
    "Λειτουργίες normal και insert, με τις κινήσεις και τους τελεστές που έχουν σημασία.",
};

export const READ: LanguageFile["READ"] = {};
