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
  "settings.discovered.found": "Βρέθηκε",
  "settings.discovered.runnerFound": "Βρέθηκε το {runner}",
  "settings.discovered.runnerFound.why":
    "Το Tervin βρήκε το {runner}, που φέρνει και εκτελεί το {name}. Δεν έχει ελέγξει ότι μπορεί.",
  "settings.discovered.runnerAbsent.why":
    "Το Tervin δεν βρήκε το {runner}, που φέρνει και εκτελεί το {name}. Η παρακάτω σημείωση λέει τι αναζητήθηκε.",
  "settings.tools.runner": "{runner}, για το {name}",
  "settings.discovered.foundNotReady": "Βρέθηκε, όχι έτοιμο",
  "settings.discovered.notFound": "Δεν βρέθηκε",
  "settings.discovered.unproven": "Δεν ήταν δυνατό να ελεγχθεί",
  "settings.discovered.checked": "Ελέγχθηκε {time}",
  "settings.label.announcing": "Εκφώνηση της εξόδου του terminal",
  "settings.label.notAnnouncing": "Η έξοδος του terminal δεν εκφωνείται",
  "settings.notice.fallbackCleared":
    "Η καταγραφή της υποβάθμισης καθαρίστηκε. Τα πλαίσια που ανοίγουν από εδώ και πέρα δοκιμάζουν ξανά WebGL. Τα ήδη ανοιχτά κρατούν τον renderer που προσάρτησαν.",
  "settings.notice.pasteHistoryEmptied": "Το ιστορικό επικολλήσεων άδειασε. Δεν θα διατηρηθεί τίποτα άλλο.",
  "settings.notice.rendererAutomatic":
    "Η επιλογή renderer επέστρεψε σε αυτόματη, και κάθε καταγραφή παλιότερης υποβάθμισης καθαρίστηκε.",
  "session.unread":
    "Το Tervin δεν μπόρεσε να διαβάσει την τελευταία σας συνεδρία. Διατηρείται όπως είναι, και οι καρτέλες αυτού του παραθύρου δεν αποθηκεύονται πάνω της. Για να την εγκαταλείψετε και να αποθηκεύετε ξανά, απενεργοποιήστε το Άνοιγμα ξανά της τελευταίας συνεδρίας στις Ρυθμίσεις, που διαγράφει την αποθηκευμένη συνεδρία κάθε παραθύρου, και μετά ενεργοποιήστε το.",
  "settings.notice.sessionDeleted": "Η αποθηκευμένη διάταξη και η έξοδος του terminal διαγράφηκαν.",
  "settings.notice.sessionNotDeleted":
    "Η αποθηκευμένη διάταξη και η έξοδος του terminal δεν διαγράφηκαν όλες, οπότε κάτι μπορεί να υπάρχει ακόμη σε αυτόν τον Mac. Το Tervin δοκιμάζει ξανά όποτε θα αποθήκευε. Ο λόγος: {reason}",
  "settings.notice.reopenNotStored":
    "Η ρύθμιση Άνοιγμα ξανά της τελευταίας συνεδρίας δεν μπόρεσε να αποθηκευτεί, οπότε η επόμενη εκκίνηση μπορεί να ακολουθήσει την προηγούμενη ρύθμιση. Αν ήταν ανενεργή, η εκκίνηση διαγράφει την αποθηκευμένη διάταξη και την έξοδο του terminal. Αλλάξτε τη ξανά για νέα προσπάθεια. Ο λόγος: {reason}",
  "settings.profile.loginShell": "το login shell σας",
  "settings.profile.needsName": "Ένα προφίλ terminal χρειάζεται όνομα. Είναι αυτό που δείχνει ο επιλογέας.",
  "settings.profile.unreadable":
    "Το Tervin δεν μπόρεσε να διαβάσει τα προφίλ terminal σας. Ο λόγος είναι στη στήλη ειδοποιήσεων. Δεν άλλαξε τίποτα εδώ.",
  "settings.renderer.auto": "Αυτόματο",
  "settings.renderer.auto.why": "WebGL, με υποβάθμιση από μόνο του αν μια εκτέλεση δεν το αντέξει.",
  "settings.renderer.dom.why":
    "Ο ενσωματωμένος renderer του xterm. Ο πιο αργός από τους δύο και αυτός χωρίς GPU στη διαδρομή.",
  "settings.renderer.none":
    "Κανένα πλαίσιο δεν έχει προσαρτήσει ακόμη renderer, οπότε δεν υπάρχει κάτι να αναφερθεί.",
  "settings.renderer.webgl.why": "Ο ταχύτερος, και αυτός που μπορεί να παρασύρει το παράθυρο.",
  "settings.newTab.terminal": "Terminal",
  "settings.newTab.worktree": "Git worktree",
  "settings.newTab.gone": "μια διάταξη που δεν υπάρχει πια",
  "settings.newTab.why":
    "Τι ανοίγει η Νέα καρτέλα. Το Νέο terminal και το κουμπί + ανοίγουν πάντα terminal. Μια διάταξη από αυτήν τη λίστα είναι μια που αποθηκεύσατε. Οι εντολές της πληκτρολογούνται ή σας εμφανίζονται πρώτα, όπως όταν την ανοίγετε εσείς.",
  "settings.folder.default": "Προεπιλογή",
  "settings.folder.focused": "Όπου εργάζεστε",
  "settings.folder.project": "Το ανοιχτό έργο",
  "settings.folder.home": "Ο προσωπικός σας φάκελος",
  "settings.folder.choose": "Επιλογή φακέλου…",
  "settings.folder.why":
    "Η Προεπιλογή είναι ο φάκελος του προεπιλεγμένου σας προφίλ terminal. Χωρίς αυτόν, μια καρτέλα και ένα πλαίσιο ξεκινούν όπου εργάζεστε, και ένα παράθυρο στο ανοιχτό έργο. Αν ένας φάκελος που διαλέγετε εδώ πάψει να υπάρχει, το terminal ξεκινά στο ανοιχτό έργο.",
  "settings.label.newTabOpens": "Η νέα καρτέλα ανοίγει",
  "settings.label.newWindowFolder": "Το νέο παράθυρο ξεκινά στο",
  "settings.label.newTabFolder": "Η νέα καρτέλα ξεκινά στο",
  "settings.label.newPaneFolder": "Το νέο πλαίσιο ξεκινά στο",
  "settings.newTerminal.tab": "Το κουμπί + και το Νέο terminal ανοίγουν νέα καρτέλα με shell.",
  "settings.newTerminal.pane": "Το κουμπί + και το Νέο terminal διαχωρίζουν το εστιασμένο πλαίσιο.",
  "settings.newTerminal.window": "Το κουμπί + και το Νέο terminal ανοίγουν άλλο παράθυρο με shell.",
  "settings.title.useAsDefault": "Χρήση ως προεπιλογή",
  "triggers.consent.given": "Το .tervin/ αυτού του έργου είναι εγκεκριμένο.",
  "triggers.consent.none": "Το .tervin/ αυτού του έργου δεν έχει εγκριθεί.",
  "triggers.consent.otherFiles":
    "Το .tervin/ αυτού του έργου είναι εγκεκριμένο, και αυτοί οι trigger διαβάστηκαν από άλλα αρχεία από τα εγκεκριμένα.",
  "triggers.consent.stale":
    "Το .tervin/ αυτού του έργου ήταν εγκεκριμένο και άλλαξε από τότε, οπότε η απάντηση δεν το καλύπτει πια.",
  "triggers.notOffered.highlight":
    "Η επισήμανση της γραμμής που ταίριαξε μέσα στο πλαίσιο δεν εκτελείται πουθενά σε αυτήν την έκδοση. Το σημάδι που αφήνει μια αντιστοιχία είναι η λεπτή γραμμή πάνω από τη σημείωση στο Block, που είναι η ενέργεια πιο πάνω.",
  "connections.field.arrangementName": "Όνομα σύνθεσης",
  "connections.field.connectionName": "Όνομα σύνδεσης",
  "connections.field.workingDirectory": "Φάκελος εργασίας",
  "connections.label.launchConfigurations": "Διαμορφώσεις εκκίνησης",
  "connections.label.savedConnections": "Αποθηκευμένες συνδέσεις",
  "connections.label.shells": "Shell",
  "connections.label.sshHosts": "Host SSH",
  "connections.label.tmux": "tmux",
  "connections.label.wsl": "WSL",
  "connections.placeholder.commandToTypeHere": "Εντολή προς πληκτρολόγηση εδώ (προαιρετική)",
  "connections.placeholder.name": "Όνομα",
  "connections.title.attachAsTabs":
    "Προσάρτηση σε λειτουργία ελέγχου: μια καρτέλα ανά παράθυρο tmux, ένας διαχωρισμός ανά πλαίσιο. Η σημείωση πιο πάνω λέει τι καλύπτει αυτό.",
  "connections.title.check": "Έλεγχος αν αυτός ο host απαντά στη θύρα SSH του",
  "connections.title.connectTime":
    "Χρόνος για να ανοίξει μια σύνδεση TCP στη θύρα SSH, όχι ο χρόνος μετ’ επιστροφής του SSH, που το SSH δεν αναφέρει",
  "connections.title.detach":
    "Αποσύνδεση της σύνδεσης σε λειτουργία ελέγχου αυτού του παραθύρου. Η συνεδρία και όλα όσα περιέχει συνεχίζουν να εκτελούνται κάτω από το tmux.",
  "connections.title.forgetArrangement": "Διαγραφή αυτής της σύνθεσης. Τίποτα ανοιχτό δεν επηρεάζεται.",
  "connections.title.forgetConnection":
    "Διαγραφή αυτής της αποθηκευμένης σύνδεσης. Ο ίδιος ο host δεν αγγίζεται.",
  "connections.title.launchArrangement": "Άνοιγμα αυτής της σύνθεσης δίπλα σε όσα είναι ήδη ανοιχτά",
  "connections.title.name": "Δώστε σε αυτήν τη σύνδεση ένα δικό σας όνομα, που το κρατά το Tervin",
  "connections.title.noAnswer":
    "Καμία απάντηση. Πίσω από firewall, σε αδράνεια ή απόν: από εδώ δεν διακρίνεται",
  "connections.title.refused": "Ο host απάντησε αλλά τίποτα δεν ακούει σε εκείνη τη θύρα",
  "connections.title.rename": "Αλλαγή του ονόματος αυτής της σύνδεσης",
  "connections.title.unresolved": "Το όνομα του host δεν αναλύθηκε",
  "host.lost": "Χωρίς σύνδεση με το {host}. Το Tervin δεν βλέπει τώρα εκείνο το shell.",
  "host.lost.heard":
    "Χωρίς σύνδεση με το {host}. Τελευταία φορά ακούστηκε στις {at}. Το Tervin δεν βλέπει τώρα εκείνο το shell.",
  "host.lost.task": "Η Επανασύνδεση βρίσκεται στην κάρτα του Task, στο Board.",
  "host.here.files": "Αυτά είναι αρχεία σε αυτόν τον Mac. Αυτό το πλαίσιο βρίσκεται στο {host}.",
  "host.here.git": "Αυτό είναι το Git σε αυτόν τον Mac. Το εστιασμένο πλαίσιο βρίσκεται στο {host}.",
  "host.here.review":
    "Το Review διαβάζει το checkout αυτού του Mac. Φέρτε ένα branch από το {host} για να το αξιολογήσετε εδώ.",
  "hostRead.open.files": "Ανάγνωση αρχείων στο {host}",
  "hostRead.open.git": "Ανάγνωση του Git στο {host}",
  "hostRead.open.review": "Εμφάνιση όσων άλλαξαν στο {host}",
  "hostRead.sheet": "Ανάγνωση στο {host}",
  "hostRead.sheet.asking": "Ανάγνωση του ssh config σας…",
  "hostRead.folder": "Φάκελος εκεί",
  "hostRead.start": "Κάθε script ξεκινά με",
  "hostRead.agree":
    "Δεν στάλθηκε τίποτα ακόμη. Πατώντας Συμφωνώ επιτρέπετε σε κάθε πάτημα εδώ να στέλνει ένα από αυτά στο {host}, μέχρι να κλείσει το Tervin.",
  "hostRead.press": "Συμφωνώ και ανάγνωση",
  "hostRead.back": "Εμφάνιση αυτού του Mac",
  "hostRead.files": "Αρχεία",
  "hostRead.changes": "Αλλαγές",
  "hostRead.search": "Αναζήτηση",
  "hostRead.says": "Τι απάντησε το {host} στις {at}. Τίποτα εκεί δεν παρακολουθείται.",
  "hostRead.asking": "Ερώτηση στο {host}…",
  "hostRead.busy": "Το Tervin διαβάζει ακόμη από το {host}. Πατήστε ξανά όταν πάρει την απάντησή του.",
  "hostRead.again": "Νέα ανάγνωση",
  "hostRead.readFolder": "Ανάγνωση του φακέλου",
  "hostRead.readStatus": "Ανάγνωση της κατάστασης Git",
  "hostRead.emptyFolder": "Αυτός ο φάκελος είναι άδειος.",
  "hostRead.clean": "Το Git εκεί δεν αναφέρει αλλαγμένο αρχείο.",
  "hostRead.unopened": "δεν είναι αρχείο που το Tervin μπορεί να διαβάσει",
  "hostRead.link": "σύνδεσμος",
  "hostRead.words": "Αναζήτηση στο {host}",
  "hostRead.inText": "Στο κείμενο",
  "hostRead.inNames": "Στα ονόματα",
  "hostRead.none": "Δεν βρέθηκε τίποτα στο {host}, στον φάκελο όπου άνοιξε αυτό το shell.",
  "hostRead.untrackedFolder": "Το Git εκεί δεν παρακολουθεί αυτόν τον φάκελο. Ανοίξτε τον στα Αρχεία.",
  "hostRead.outside":
    "Αυτό το αρχείο είναι έξω από το {folder}, όπου άνοιξε αυτό το shell, και το Git εκεί δεν το παρακολουθεί. Χρησιμοποιήστε το shell για να το διαβάσετε.",
  "hostRead.close": "Κλείσιμο",
  "hostRead.emptyFile": "Αυτό το αρχείο είναι άδειο.",
  "hostRead.noDiff": "Το Git εκεί δεν αναφέρει αλλαγή στο κείμενο αυτού του αρχείου.",
  "hostRead.binary": "Το {path} δεν είναι κείμενο, οπότε δεν υπάρχουν γραμμές να σχεδιαστούν.",
  "hostRead.unmerged": "Το {path} βρίσκεται σε σύγκρουση merge. Επιλύστε τη στο shell εκεί.",
  "host.link.localhost":
    "Σε αυτό το πλαίσιο το localhost είναι το {host}, όχι αυτός ο Mac, οπότε δεν άνοιξε τίποτα. Προωθήστε τη θύρα στις Συνδέσεις.",
  "host.reconnect": "Επανασύνδεση",
  "host.reconnecting": "Σύνδεση…",
  "keptShell.label": "Shell που μένουν σε host",
  "keptShell.hint":
    "Τα κρατά το tmux του ίδιου του host, οπότε επιζούν της σύνδεσης και του Tervin. Δεν φτάνει τίποτα εκεί μέχρι να πατήσετε Επανασύνδεση ή Τερματισμός. Εκείνο το tmux κρατά για λίγο ό,τι πληκτρολογείτε στο αρχείο καταγραφής μηνυμάτων του, ακόμη και έναν κωδικό πρόσβασης.",
  "connections.mosh": "Άνοιγμα με mosh",
  "tailscale.label": "Tailscale",
  "tailscale.hint":
    "Διαβάζεται με το δικό σας tailscale όταν πατήσετε, και όχι πριν. Ένα μηχάνημα ανοίγει μέσω ssh, όπως κάθε host.",
  "tailscale.ask": "Λίστα μηχανημάτων",
  "tailscale.asking": "Ερώτηση στο tailscale…",
  "tailscale.online": "Το Tailscale λέει: συνδεδεμένο",
  "tailscale.offline": "Το Tailscale λέει: εκτός σύνδεσης",
  "tailscale.unsaid": "Το Tailscale δεν είπε αν είναι συνδεδεμένο",
  "tailscale.byAddress": "Άνοιγμα με διεύθυνση",
  "tailscale.byAddress.why": "ssh στο {ip}, για όταν αυτός ο Mac δεν χρησιμοποιεί το DNS του Tailscale",
  "tailscale.none": "Το Tailscale δεν γνωρίζει άλλο μηχάνημα στο tailnet σας.",
  "tailscale.unreadable":
    "Δεν εμφανίζονται, επειδή το όνομα και η διεύθυνσή τους δεν ήταν δυνατό να διαβαστούν: {n}",
  "hostCopy.open": "Αντιγραφή αρχείων",
  "hostCopy.open.why": "Δείχνει πρώτα την εντολή. Πατάτε εσείς Return σε αυτήν.",
  "hostCopy.sheet": "Αντιγραφή αρχείων: {host}",
  "hostCopy.from": "Αρχείο από το {host}",
  "hostCopy.folder": "Φάκελος από το {host}",
  "hostCopy.to": "Προς το {host}",
  "hostCopy.remote.from":
    "Αρχείο στο {host}, ένα κάθε φορά. Χωρίς αρχικό / ξεκινά από τον προσωπικό σας φάκελο εκεί.",
  "hostCopy.remote.folder": "Φάκελος στο {host}. Χωρίς αρχικό / ξεκινά από τον προσωπικό σας φάκελο εκεί.",
  "hostCopy.leaveOut": "Παράλειψη συνδέσμων και άλλων πραγμάτων που δεν είναι αρχεία ή φάκελοι",
  "hostCopy.asks":
    "Η Εμφάνιση της εντολής ρωτά το {host} για τα ονόματα σε εκείνον τον φάκελο. Δεν αντιγράφεται τίποτα ακόμη.",
  "hostCopy.asking": "Ερώτηση στο {host} για τα ονόματα…",
  "hostCopy.names": "{n, plural, one {Ένα όνομα} other {# ονόματα}} προς αντιγραφή",
  "hostCopy.leftOut": "{n, plural, one {Ένα όνομα παραλείπεται} other {# ονόματα παραλείπονται}}",
  "hostCopy.remote.to":
    "Πού πηγαίνει στο {host}: φάκελος ή νέο όνομα. Κενό σημαίνει τον προσωπικό σας φάκελο εκεί.",
  "hostCopy.local.into": "Πού σε αυτόν τον Mac πηγαίνει ο νέος φάκελος",
  "hostCopy.local.what": "Αρχείο ή φάκελος σε αυτόν τον Mac",
  "hostCopy.name":
    "Όνομα του νέου φακέλου στον οποίο μπαίνει. Αν μείνει κενό, ονομάζεται από ό,τι αντιγράφεται και τον host.",
  "hostCopy.pick.file": "Επιλογή αρχείου",
  "hostCopy.pick.folder": "Επιλογή φακέλου",
  "hostCopy.show": "Εμφάνιση της εντολής",
  "hostCopy.agree":
    "Ανοίγει ένα πλαίσιο με αυτήν την εντολή σε αναμονή. Δεν αντιγράφεται τίποτα μέχρι να πατήσετε Return εκεί.",
  "hostCopy.press": "Άνοιγμα πλαισίου με αυτήν",
  "hostCopy.pane": "Αντιγραφή · {host}",
  "hostCopy.shell":
    "Το shell σας διαβάζει με δικό του τρόπο τα εισαγωγικά, την ανάστροφη κάθετο ή το &&, οπότε το Tervin δεν μπορεί να γράψει αυτήν την εντολή για αυτό.",
  "keptShell.open": "Άνοιγμα shell που μένει",
  "keptShell.open.why": "Το κρατά το tmux του ίδιου του host. Διαβάζετε τι κάνει εκεί πριν σταλεί οτιδήποτε.",
  "keptShell.sheet": "Άνοιγμα shell που μένει στο {host}",
  "keptShell.folder": "Φάκελος στο {host}",
  "keptShell.show": "Εμφάνιση του τι κάνει",
  "keptShell.reaches": "Φτάνει σε",
  "keptShell.key": "Κλειδί του host",
  "keptShell.options": "Επιλογές ssh",
  "keptShell.runs": "Εκτελείται εκεί",
  "keptShell.script": "Που διαβάζει",
  "keptShell.attach": "Μετά, και σε κάθε Επανασύνδεση",
  "keptShell.agree": "Πατώντας Άνοιγμα συμφωνείτε να μπει αυτό στο {host}.",
  "keptShell.press": "Άνοιγμα στο {host}",
  "keptShell.opening": "Άνοιγμα…",
  "keptShell.connected": "συνδεδεμένο",
  "keptShell.heard": "τελευταία φορά ακούστηκε {at}",
  "keptShell.unconfirmed": "Το Tervin δεν μπόρεσε να επιβεβαιώσει ότι δημιουργήθηκε",
  "keptShell.missing": "δεν υπήρχε πια στο {host} όταν ρωτήθηκε στις {at}. Δεν παρατηρήθηκε έξοδος",
  "keptShell.end": "Τερματισμός του shell στο {host}",
  "keptShell.end.sure": "Τερματισμός του και όσων εκτελούνται σε αυτό",
  "keptShell.keep": "Διατήρηση",
  "keptShell.forget": "Διαγραφή",
  "keptShell.forget.why":
    "Το βγάζει από αυτήν τη λίστα. Ένα shell που είναι ακόμη στον host δεν τερματίζεται.",
  "palette.placeholder.hex": "#rrggbb",
  "palette.title.terminalPalette": "Παλέτα terminal",
  "palette.title.textAndCursor": "Κείμενο και δρομέας",
  "palette.title.background": "Φόντο",
  "palette.background.label": "Πίσω από όλα στο terminal",
  "palette.background.hint":
    "Αν μείνει κενό, το terminal επιστρέφει στο φόντο, το κείμενο και τον δρομέα του θέματος του παραθύρου. Κείμενο πολύ κοντά του για να διαβαστεί σχεδιάζεται πιο ανοιχτό ή πιο σκούρο.",
  "palette.background.own":
    "Με αυτά σχεδιάζουν τον εαυτό τους τα προγράμματα, και πάνω σε αυτά σχεδιάζεται το terminal πίσω τους. Έξω από το terminal δεν αλλάζει τίποτα.",
  "palette.background.theme":
    "Με αυτά σχεδιάζουν τον εαυτό τους τα προγράμματα. Το φόντο πίσω τους είναι του θέματος του παραθύρου.",
  "settings.field.action": "Ενέργεια",
  "settings.field.argument": "Όρισμα",
  "settings.field.cursorStyle": "Στυλ δρομέα",
  "settings.field.dimInactivePanes": "Θάμπωμα ανενεργών πλαισίων",
  "settings.field.fontWeight": "Πάχος γραμματοσειράς terminal",
  "settings.field.fontWeightBold": "Πάχος έντονων στο terminal",
  "settings.field.letterSpacing": "Διάστιχο γραμμάτων terminal",
  "settings.field.minimumContrast": "Ελάχιστη αντίθεση",
  "settings.field.interfaceZoom": "Μέγεθος διεπαφής",
  "settings.label.focusFollowsMouse": "Το πλαίσιο κάτω από τον δείκτη παίρνει το πληκτρολόγιο",
  "settings.focusFollowsMouse.hint":
    "Όταν ο δείκτης μπαίνει σε αυτό, και όχι όσο κάτι είναι ανοιχτό πάνω από τα πλαίσια, κρατιέται ένα κουμπί ή πληκτρολογείτε σε πλαίσιο κειμένου.",
  "settings.label.tmuxKeys": "Πλήκτρα tmux",
  "settings.tmuxKeys.switch": "Χρήση των προεπιλεγμένων πλήκτρων του tmux πίσω από το Ctrl-b",
  "settings.tmuxKeys.hint":
    "Σε πλαίσιο terminal, το Ctrl-b περιμένει ένα δεύτερο πλήκτρο, όπως κάνει το tmux. Δύο φορές Ctrl-b στέλνει ένα στο πρόγραμμα. Οι δικές σας συντομεύσεις προηγούνται, και ο αριθμός μιας καρτέλας μετράει από το 1.",
  "settings.tmuxKeys.absent":
    "Το Tervin δεν έχει ενέργεια για αυτά τα πλήκτρα tmux. Μετά το Ctrl-b, το tmux θα ενεργούσε με αυτά και το Tervin στέλνει το πλήκτρο στο πρόγραμμα: {keys}",
  "settings.label.pasteOnClick": "Επικόλληση με κλικ",
  "settings.pasteOnClick.off": "Το δεξί κλικ ανοίγει το μενού του πλαισίου.",
  "settings.pasteOnClick.middle":
    "Το μεσαίο κλικ επικολλά όπως το Command-V, εκτός αν το πρόγραμμα στο πλαίσιο χρησιμοποιεί το ποντίκι.",
  "settings.pasteOnClick.right":
    "Το δεξί κλικ επικολλά όπως το Command-V, εκτός αν το πρόγραμμα στο πλαίσιο χρησιμοποιεί το ποντίκι. Το Control-κλικ ανοίγει το μενού του πλαισίου.",
  "settings.field.terminalPaddingX": "Κενό στα πλάγια του κειμένου terminal",
  "settings.field.terminalPaddingY": "Κενό πάνω και κάτω από το κείμενο terminal",
  "settings.terminalPadding.hint":
    "Από την άκρη του πλαισίου ως το κείμενο, σε κάθε πλαίσιο. Αριστερά υπάρχουν 3 px επιπλέον, όπου σχεδιάζεται το περίγραμμα μιας εντολής, και κάτω 2 px επιπλέον. Περισσότερο κενό αφήνει λιγότερες στήλες και γραμμές.",
  "settings.label.fullScreenPadding": "Περιθώριο γύρω από προγράμματα πλήρους οθόνης",
  "settings.label.compactCommands": "Συμπαγείς ολοκληρωμένες εντολές",
  "settings.fontWeight.hint":
    "Η γραμματοσειρά σχεδιάζει το πλησιέστερο πάχος που έχει. Η ενσωματωμένη JetBrains Mono έχει 400 και 500, και τα έντονά της φτιάχνονται από αυτά.",
  "settings.minimumContrast.hint":
    "Κείμενο terminal πιο κοντά στο φόντο του από αυτό σχεδιάζεται πιο ανοιχτό ή πιο σκούρο. Το 1 αφήνει κάθε χρώμα όπως το όρισε το πρόγραμμα. Το 4.5 είναι η συνηθισμένη τιμή για κυρίως κείμενο.",
  "settings.label.terminalImage": "Εικόνα πίσω από το terminal",
  "settings.terminalImage.hint":
    "Ένα PNG ή JPEG από αυτόν τον Mac, έως 20 MB. Το Tervin κρατά αντίγραφο στον δικό του φάκελο και το σχεδιάζει θαμπωμένο, πίσω από το terminal και πουθενά αλλού.",
  "settings.field.terminalImageStrength": "Ένταση εικόνας",
  "settings.terminalImage.limit":
    "Το {limit}% είναι το μέγιστο που επιτρέπει αυτή η εικόνα με την παλέτα {palette} πριν δυσκολεύει η ανάγνωση του κειμένου στα χρώματα του ίδιου του terminal. Ένα πλαίσιο του οποίου το προφίλ έχει άλλη παλέτα έχει δικό του όριο.",
  "settings.terminalImage.noRoom":
    "Δεν σχεδιάζεται με την παλέτα {palette}: σε οποιαδήποτε ένταση αυτή η εικόνα κάνει κάποιο από τα χρώματά της δυσανάγνωστο. Άλλη παλέτα ή εικόνα ίσως έχει περιθώριο.",
  "settings.terminalImage.failed": "Δεν σχεδιάστηκε, οπότε το terminal έχει το απλό του χρώμα. {why}",
  "settings.fullScreenPadding.hint":
    "Όταν είναι ενεργό, ένα πρόγραμμα όπως το vim ή το htop κρατά το κενό που ορίστηκε πιο πάνω. Όταν είναι ανενεργό, του δίνεται όλο το πλαίσιο, ό,τι κι αν έχει οριστεί. Το πλαίσιο αλλάζει μέγεθος καθώς το πρόγραμμα ανοίγει και κλείνει.",
  "settings.interfaceZoom.hint":
    "Όλο το παράθυρο, μαζί με το terminal. Τα Command-συν και Command-πλην αλλάζουν μόνο τη γραμματοσειρά του terminal.",
  "settings.interfaceZoom.failed": "Δεν ήταν δυνατό να αλλάξει το μέγεθος της διεπαφής: {reason}",
  "settings.field.keyVariable": "Όνομα μεταβλητής κλειδιού (προαιρετικό)",
  "settings.field.name": "Όνομα",
  "settings.field.endpointUrl": "Διεύθυνση",
  "settings.field.acpCommand": "Εντολή",
  "settings.placeholder.workspacePalette": "Παλέτα χώρου εργασίας",
  "settings.nav.appearance": "Εμφάνιση",
  "settings.nav.appearance.line":
    "Το παράθυρο, τα χρώματα και η γραμματοσειρά του terminal, και η συμπεριφορά ενός πλαισίου.",
  "settings.nav.approvals": "Εγκρίσεις",
  "settings.nav.approvals.line":
    "Το Tervin κρατά τον agent και σας ρωτά πρώτα όταν ζητά να εκτελέσει κάτι από αυτά. Κάθε απάντηση καταγράφεται στο Ιστορικό.",
  "settings.nav.providers": "Πάροχοι μοντέλων",
  "settings.nav.providers.line":
    "Ποιος πάροχος εξυπηρετεί κάθε agent, αν έχει οριστεί η μεταβλητή του κλειδιού του, και τι αναφέρει μια δοκιμή που πατάτε.",
  "providers.cli.manages": "Το {binary} διαχειρίζεται τη δική του σύνδεση. Το Tervin δεν τη διαβάζει.",
  "providers.cli.unread":
    "Το Tervin δεν έχει διαβάσει ακόμη το PATH του login shell σας, οπότε δεν αναζήτησε το {binary}.",
  "providers.cli.absent": "Το {binary} δεν βρίσκεται ούτε στο PATH του Tervin ούτε στου login shell σας.",
  "providers.cli.unproven": "Δεν ήταν δυνατό να ελεγχθεί αν είναι εγκατεστημένο το {binary}: {reason}.",
  "providers.variable.set": "Η {name} έχει οριστεί στο περιβάλλον του Tervin{namedBy}.",
  "providers.variable.notSet": "Η {name} δεν έχει οριστεί στο περιβάλλον του Tervin{namedBy}.",
  "providers.variable.namedBy": ", κατονομάζεται από το προφίλ {profiles}",
  "providers.result.answered":
    "Έγινε σύνδεση με το {host}, {models, plural, one {# μοντέλο} other {# μοντέλα}} στη λίστα, {time}.",
  "providers.result.answeredMore":
    "Έγινε σύνδεση με το {host}, {models, plural, one {# μοντέλο} other {# μοντέλα}} στη λίστα αυτής της απάντησης, {time}. Ο πάροχος λέει ότι υπάρχουν περισσότερα.",
  "providers.result.fromLoginShell": "Το κλειδί διαβάστηκε από το login shell σας.",
  "providers.result.refused": "Τίποτα δεν απαντά στο {host}. Ελέγχθηκε {time}.",
  "providers.result.undecided":
    "Δεν ήταν δυνατό να διαπιστωθεί τι υπάρχει στο {host}: {reason}. Ελέγχθηκε {time}.",
  "providers.result.signedIn": "Το {command} αναφέρει ότι έχετε συνδεθεί, {time}.",
  "providers.result.notSignedIn": "Το {command} αναφέρει ότι δεν έχετε συνδεθεί, {time}.",
  "providers.result.noKey": "Δεν έχει οριστεί κλειδί. Ούτε το {binary} βρέθηκε στο PATH.",
  "providers.result.unset":
    "Η {name} δεν έχει οριστεί στο περιβάλλον σας: ούτε του Tervin ούτε του login shell σας την έχει. Δεν στάλθηκε τίποτα.",
  "providers.result.unusable": "Η {name} {where} {reason}, οπότε δεν στάλθηκε τίποτα.",
  "providers.result.unusable.tervin": "στο περιβάλλον του Tervin",
  "providers.result.unusable.loginShell": "στο login shell σας",
  "providers.result.couldNotCheckVariable": "Δεν ήταν δυνατό να ελεγχθεί αν έχει οριστεί η {name}: {reason}.",
  "providers.result.couldNotCheckCli": "Δεν ήταν δυνατός ο έλεγχος με το {command}: {reason}.",
  "providers.reading": "Ανάγνωση των παρόχων από το Tervin.",
  "providers.error": "Δεν ήταν δυνατό να διαβαστούν οι πάροχοι: {error}",
  "providers.runtimes": "Εξυπηρετεί τα {ids}.",
  "providers.runtimes.none":
    "Κανένα runtime καταχωρισμένο σε αυτήν την έκδοση δεν εξυπηρετείται από το {name}.",
  "providers.ownConfiguration":
    "{names}: ο πάροχος επιλέγεται στη δική τους διαμόρφωση. Το Tervin δεν τη διαβάζει.",
  "providers.local.notRun": "Η ανακάλυψη δεν έχει εκτελεστεί ακόμη σε αυτό το παράθυρο.",
  "providers.local.checked": "Ελέγχθηκε {time}.",
  "providers.local.none": "Δεν έχει καταχωριστεί endpoint μοντέλου σε αυτήν την έκδοση.",
  "providers.local.answeredNamed":
    "Το {product} στο {address} απάντησε με {models, plural, one {# μοντέλο} other {# μοντέλα}}.",
  "providers.local.answered": "Το {address} απάντησε με {models, plural, one {# μοντέλο} other {# μοντέλα}}.",
  "providers.local.refused": "Δεν απαντούν: {names}.",
  "providers.local.undecided": "Δεν ήταν δυνατό να διαπιστωθεί τι υπάρχει στο {address}: {reason}.",
  "providers.local.unsetKey":
    "Η {variable} δεν έχει οριστεί στο περιβάλλον στο οποίο εκκινήθηκε το Tervin, οπότε τα αιτήματα προς το {address} δεν έχουν κλειδί.",
  "providers.button.request": "Δοκιμή: GET {host}{path} με {variable}",
  "providers.button.requestLoginShell":
    "Δοκιμή: GET {host}{path} με {variable}, διαβασμένη από το login shell σας αν το περιβάλλον του Tervin δεν την έχει",
  "providers.button.cli": "Δοκιμή: {command}",
  "providers.button.pending": "Αναμονή απάντησης στη δοκιμή του {name}.",
  "providers.refused": "Η δοκιμή δεν εκτελέστηκε: {error}",
  "settings.nav.isolation": "Προεπιλογές απομόνωσης",
  "settings.nav.isolation.line":
    "Τι απάντησε το docker, η βαθμίδα και το image από τα οποία ξεκινά μια εκκίνηση εδώ, και ένας έλεγχος που ξεκινά container μόνο όταν πατηθεί.",
  "settings.nav.integrations": "Ενσωματώσεις",
  "settings.nav.integrations.line":
    "Επιλογή μεταβλητών περιβάλλοντος και δοκιμή συνδέσεων με GitHub, Slack και επτά trackers.",
  "integrations.reading": "Ανάγνωση ενσωματώσεων…",
  "integrations.notTested": "Δεν δοκιμάστηκε",
  "integrations.connected": "Συνδεδεμένο",
  "integrations.noAnswer": "Καμία απάντηση",
  "integrations.failed": "Απέτυχε",
  "integrations.unsetSlack": "{variable}. Δεν έχει οριστεί webhook.",
  "integrations.untested": "{variable}, δεν δοκιμάστηκε",
  "integrations.sends": "Στέλνει: {fields}",
  "integrations.variable": "Όνομα μεταβλητής περιβάλλοντος για το {name}",
  "integrations.save": "Αποθήκευση",
  "integrations.saving": "Αποθήκευση…",
  "integrations.test": "Δοκιμή σύνδεσης: στέλνει σε {hosts}",
  "integrations.saveFirst": "Αποθηκεύστε τη {variable} για να τη δοκιμάσετε.",
  "integrations.testing": "Δοκιμή…",
  "integrations.board": "Συγχρονισμός board",
  "integrations.board.none": "{trackers}. Κανένα συνδεδεμένο.",
  "integrations.board.answered": "{name} απάντησε {time}",
  "integrations.board.rest": "Δεν είναι συνδεδεμένα: {trackers}",
  "integrations.board.scope":
    "Μια δοκιμή ζητά τον λογαριασμό σας και κρατά το όνομά του και την ώρα. Δεν διαβάζεται ούτε γράφεται κανένα issue.",
  "integrations.host": "Host του {name}",
  "integrations.hostFirst": "Αποθηκεύστε τον host του {name} για να το δοκιμάσετε.",
  "integrations.mcp": "Σύνδεσμοι MCP",
  "integrations.mcp.count": "{n} καταχωρισμένοι",
  "integrations.mcp.none":
    "Κανένας MCP server δεν κατονομάζεται σε κάποιο αρχείο διαμόρφωσης που διάβασε το Tervin.",
  "integrations.mcp.session": "{name}: {status} στο {thread}",
  "settings.nav.notifications": "Ειδοποιήσεις",
  "settings.nav.notifications.line":
    "Πότε σας περιμένει ένας agent, και τι επιτρέπει το macOS στο Tervin να στείλει.",
  "notices.how": "Πώς φτάνει μια ειδοποίηση του macOS",
  "notices.length": "Μια μεγάλη εντολή εκτελείται τουλάχιστον",
  "notices.length.line": "Οι συντομότερες τελειώνουν χωρίς ειδοποίηση, στο macOS και στο Slack.",
  "notices.seconds": "{n, plural, one {# δευτερόλεπτο} other {# δευτερόλεπτα}}",
  "notices.minutes": "{n, plural, one {# λεπτό} other {# λεπτά}}",
  "notices.sound.approval": "Ήχος όταν ένας agent χρειάζεται έγκριση",
  "notices.sound.password": "Ήχος όταν μια εντολή ζητά κωδικό πρόσβασης",
  "notices.sound.threadEnd": "Ήχος όταν τερματίζεται ένα Thread",
  "notices.sound.longCommand": "Ήχος όταν τελειώνει μια μεγάλη εντολή",
  "notices.sound.program": "Ήχος όταν ένα πρόγραμμα σας ειδοποιεί",
  "notices.dock": "Αναπήδηση του εικονιδίου στο Dock",
  "notices.dock.line": "Μία φορά για κάθε ειδοποίηση, όσο το Tervin είναι στο παρασκήνιο.",
  "notices.quiet": "Ώρες ησυχίας",
  "notices.quiet.line":
    "Οι ειδοποιήσεις του macOS περιμένουν και φτάνουν μαζί στο τέλος, χωρίς ήχο. Ό,τι σας περιμένει εξακολουθεί να εμφανίζεται στο Tervin. Το Slack δεν κρατείται.",
  "notices.quiet.from": "Οι ώρες ησυχίας αρχίζουν",
  "notices.quiet.until": "έως",
  "notices.quiet.to": "Οι ώρες ησυχίας τελειώνουν",
  "notices.past": "Παλαιότερες ειδοποιήσεις",
  "notices.past.line":
    "Οι τελευταίες είκοσι κάθε είδους από το άνοιγμα του Tervin. Η λίστα είναι μόνο στη μνήμη, οπότε ξεκινά άδεια σε κάθε εκκίνηση.",
  "notices.past.none": "Καμία ειδοποίηση από το άνοιγμα του Tervin.",
  "notices.past.muted": "σε σίγαση",
  "notices.past.gone": "Αυτό που αφορούσε εκείνη η ειδοποίηση δεν είναι πια ανοιχτό.",
  "notices.past.nowhere": "Εκείνη η ειδοποίηση δεν αφορούσε πλαίσιο ή Thread.",
  "notices.past.back": "Πίσω στις παλαιότερες ειδοποιήσεις",
  "notices.kind.approval": "Έγκριση",
  "notices.kind.password": "Κωδικός πρόσβασης",
  "notices.kind.threadEnd": "Thread",
  "notices.kind.longCommand": "Εντολή",
  "notices.kind.program": "Πρόγραμμα",
  "notices.which": "Ήχος ειδοποίησης",
  "notices.which.line":
    "Για τα είδη που είναι ενεργά πιο πάνω. Το Tervin παίζει το ίδιο κάθε ήχο εκτός από την προεπιλογή του macOS, και μια λειτουργία Focus δεν τους σιγεί. Οι ώρες ησυχίας, η σίγαση και ο διακόπτης ήχου στις Ρυθμίσεις συστήματος τους σιγούν όλους.",
  "notices.which.default": "Προεπιλογή macOS",
  "notices.which.own": "Δικό σας αρχείο",
  "notices.which.choose": "Επιλογή αρχείου",
  "notices.which.play": "Αναπαραγωγή",
  "notices.volume": "Ένταση ειδοποιήσεων",
  "notices.volume.line":
    "Ως ποσοστό της έντασης αυτού του Mac. Το macOS δεν δίνει στο Tervin ένταση για τον προεπιλεγμένο του ήχο.",
  "notices.mutes": "Έργα σε σίγαση",
  "notices.mutes.line":
    "Χωρίς banner του macOS, ήχο ή αναπήδηση από τον φάκελο ενός έργου ή τα Git worktree του. Ό,τι σας περιμένει εξακολουθεί να εμφανίζεται στο Tervin, και το Slack ακολουθεί τους δικούς του διακόπτες. Διατηρείται σε αυτόν τον Mac, ποτέ μέσα στο έργο.",
  "notices.mutes.none": "Κανένα έργο δεν είναι σε σίγαση.",
  "notices.mutes.add": "Σίγαση του {project}",
  "notices.mutes.remove": "Άρση σίγασης",
  "notices.mutes.removeNamed": "Άρση σίγασης του {project}",
  "notifications.slack": "Slack",
  "notifications.approval": "Ζητήθηκε έγκριση",
  "notifications.runFailed": "Αποτυχία run",
  "notifications.gateRefused": "Ένα gate αρνήθηκε εντολή",
  "notifications.threadEnd": "Τερματίστηκε Thread",
  "notifications.longCommand": "Τελείωσε μεγάλη εντολή",
  "notifications.program": "Ένα πρόγραμμα ζητά να σας ειδοποιήσει",
  "notifications.program.local": "Το κείμενο ενός προγράμματος μένει σε αυτόν τον Mac.",
  "notifications.noWebhook": "δεν έχει οριστεί webhook",
  "notifications.includeCommand": "Να περιλαμβάνεται το κείμενο της εντολής στις αναρτήσεις Slack",
  "notifications.includeCommand.line": "Τα ορίσματα εντολών μπορεί να περιέχουν μυστικά.",
  "notifications.sends": "Στέλνει στο hooks.slack.com: {fields}",
  "notifications.log": "Αρχείο παραδόσεων",
  "notifications.log.empty": "Δεν έχει σταλεί ακόμη τίποτα στο Slack.",
  "settings.nav.readouts": "Ενδείξεις",
  "settings.nav.readouts.line":
    "Κρυφές εκτός αν τις ενεργοποιήσετε. Κάθε μία είναι διαθέσιμη και από την παλέτα εντολών. Τα προβλήματα και οι εκκρεμείς αποφάσεις εμφανίζονται πάντα.",
  "settings.nav.agentTools": "Εργαλεία agent",
  "settings.nav.agentTools.line":
    "Οι agent που βρήκε το Tervin σε αυτό το μηχάνημα, και τα προφίλ που τους εκκινούν.",
  "settings.nav.advanced": "Για προχωρημένους",
  "settings.nav.advanced.line":
    "Το πληκτρολόγιο, το shell hook, οι ρόλοι, οι host, το Ledger, το macOS και τι είναι αυτή η έκδοση. Η εμφάνιση, τα πλήκτρα και ο ήχος των ειδοποιήσεων φυλάσσονται επίσης στο settings.toml στον φάκελο διαμόρφωσης του Tervin.",
  "settings.other": "Ρυθμίσεις από άλλο terminal",
  "settings.other.line":
    "Τι έχει ρυθμιστεί στο iTerm2, το Terminal ή το Alacritty, όπως εμφανίζεται πριν πάρετε κάτι από αυτά.",
  "settings.other.hint":
    "Ένα αρχείο διαβάζεται όταν πατήσετε κουμπί εδώ, και δεν γράφεται ποτέ. Λαμβάνονται μόνο οι γραμμές που σημειώνετε.",
  "settings.other.read": "Ανάγνωση",
  "settings.other.readNamed": "Ανάγνωση των ρυθμίσεων του {app}",
  "settings.other.choose": "Επιλογή αρχείου…",
  "settings.other.chooseNamed": "Επιλογή αρχείου ρυθμίσεων του {app}",
  "settings.other.none":
    "Δεν βρέθηκαν ρυθμίσεις του {app} στη συνηθισμένη τους θέση. Μπορείτε να διαλέξετε αρχείο.",
  "settings.other.partly": "{path}: {problem}",
  "settings.other.settings": "Ρυθμίσεις από το {app}",
  "settings.other.keys": "Πλήκτρα από το {app}",
  "settings.other.profiles": "Προφίλ από το {app}, καθένα προστίθεται ως προφίλ terminal",
  "settings.other.offer": "{to}, από {from}",
  "settings.other.same": "Ίδιο με τώρα.",
  "settings.other.twice": "Μια προηγούμενη γραμμή το ορίζει.",
  "settings.other.unnamed": "Χωρίς όνομα",
  "settings.other.colours": "Χρώματα",
  "settings.other.itsColours": "τα χρώματά του",
  "settings.other.colours.note": "Από το {app}.",
  "settings.other.colours.some": "Το αρχείο έχει {n} από τα 16 χρώματα. Τα υπόλοιπα είναι του Tervin.",
  "settings.other.colours.space": "Ορισμένα είναι σε άλλο χρωματικό χώρο και διαβάζονται ως sRGB.",
  "settings.other.colours.background": "Το φόντο μένει του Tervin.",
  "settings.other.profile": "Προφίλ terminal",
  "settings.other.profile.there": "Υπάρχει ήδη ένα τέτοιο προφίλ terminal.",
  "settings.other.profile.size":
    "Το μέγεθος γραμματοσειράς του είναι {size}, και ένα προφίλ terminal δέχεται ακέραιο από 9 έως 24.",
  "settings.other.command": "Εντολή",
  "settings.other.command.note":
    "Εκτελείται κάθε φορά που ανοίγει πλαίσιο από αυτό το προφίλ. Λαμβάνεται μόνο μαζί με το προφίλ.",
  "settings.other.command.there": "Το προφίλ υπάρχει ήδη.",
  "settings.other.key.unread": "Το Tervin δεν μπορεί να διαβάσει αυτό το πλήκτρο.",
  "settings.other.key.second":
    "Προηγείται άλλο πλήκτρο για την ίδια ενέργεια, και το Tervin έχει ένα για καθεμία.",
  "settings.other.key.chosen": "Διαλέξατε στο Tervin το πλήκτρο για εκείνη την ενέργεια.",
  "settings.other.key.yours": "Δώσατε στο Tervin αυτό το πλήκτρο στο {name}.",
  "settings.other.key.twice": "Μια προηγούμενη γραμμή έχει αυτό το πλήκτρο.",
  "settings.other.command.covered":
    "Μέρος του καλύπτεται από τη ρύθμιση Κλειδιά και κωδικοί στην οθόνη, οπότε δεν μπορεί να ληφθεί χωρίς να διαβαστεί.",
  "settings.other.key.took": "Στη θέση του πλήκτρου του Tervin για: {names}.",
  "settings.other.key.layer": "Παίρνει το πλήκτρο από: {names}.",
  "settings.other.key.tmux": "πλήκτρα tmux, που σταματούν με αυτό",
  "settings.other.left": "Δεν λήφθηκαν: {n}",
  "settings.other.leftList": "Όσα δεν λαμβάνει το Tervin από το {app}",
  "settings.other.take": "Λήψη των σημειωμένων",
  "settings.other.nothing": "Δεν είναι τίποτα σημειωμένο.",
  "settings.other.done": "Λήφθηκαν: {n}. Οι παλέτες και τα προφίλ terminal προστίθενται δίπλα στα δικά σας.",
  "settings.other.profiles.unread":
    "Τα προφίλ terminal σας δεν μπόρεσαν να διαβαστούν, οπότε δεν προστέθηκε κανένα.",
  "settings.other.profiles.refused": "Τα προφίλ terminal δεν αποθηκεύτηκαν.",
  "settings.sets": "Σύνολα ρυθμίσεων",
  "settings.sets.line":
    "Ονομασμένα αντίγραφα της εμφάνισης, των ρυθμίσεων terminal και των πλήκτρων σας, για εναλλαγή.",
  "settings.sets.hint":
    "Το καθένα βρίσκεται και στην παλέτα εντολών. Δεν περιλαμβάνονται σε ένα σύνολο: πόσα εξηγεί το Tervin, ο διακόπτης Ghostty, το αν τα terminal συνεχίζουν να εκτελούνται και οι agent τίθενται σε παύση, τα πλήκτρα που φτιάξατε εσείς, και οτιδήποτε φυλάει τι μπορεί να κάνει ένα πρόγραμμα ή ένας agent.",
  "settings.sets.name": "Όνομα",
  "settings.sets.save": "Αποθήκευση των ρυθμίσεων όπως είναι τώρα",
  "settings.sets.needsName": "Δώστε πρώτα όνομα στο σύνολο.",
  "settings.sets.nameTaken": "Υπάρχει ήδη σύνολο με το όνομα {name}.",
  "settings.sets.full": "Το Tervin κρατά το πολύ {n} σύνολα. Διαγράψτε πρώτα ένα.",
  "settings.sets.gone": "Δεν υπάρχει πια σύνολο με το όνομα {name}.",
  "settings.sets.saved": "Αποθηκεύτηκε ως {name}.",
  "settings.sets.none": "Κανένα σύνολο ακόμη.",
  "settings.sets.unread": "Τα σύνολα δεν μπόρεσαν να διαβαστούν.",
  "settings.sets.list": "Τα σύνολα ρυθμίσεών σας",
  "settings.sets.inUse": "Σε χρήση",
  "settings.sets.use": "Εναλλαγή",
  "settings.sets.useNamed": "Εναλλαγή σε {name}",
  "settings.sets.rename": "Μετονομασία",
  "settings.sets.renameNamed": "Μετονομασία του {name}",
  "settings.sets.renamed": "Το {name} είναι τώρα {next}.",
  "settings.sets.delete": "Διαγραφή",
  "settings.sets.deleteNamed": "Διαγραφή του {name}",
  "settings.sets.deleted": "Διαγράφηκε το {name}.",
  "settings.sets.same": "Τίποτα δεν διαφέρει από το {name}.",
  "settings.sets.used": "Έγινε εναλλαγή σε {name}. Ρυθμίσεις που άλλαξαν: {n}.",
  "settings.sets.history": "Το ιστορικό αλλαγών μπορεί να επαναφέρει ρυθμίσεις και πλήκτρα.",
  "settings.sets.palette": "Η παλέτα terminal του δεν υπάρχει πια, οπότε μένει η δική σας.",
  "settings.sets.key":
    "Το πλήκτρο για το {name} έμεινε όπως ήταν, επειδή κάτι άλλο έχει τώρα εκείνο το πλήκτρο.",
  "settings.changes.press": "Επαναφορά και των {n} που άλλαξαν με αυτό το πάτημα",
  "settings.changes.press.done": "Επαναφέρθηκαν όσα άλλαξαν μαζί: {n}.",
  "palette.settingsSet": "Χρήση των ρυθμίσεων {name}",
  "settings.ghostty": "Διαμόρφωση Ghostty",
  "settings.ghostty.switch": "Χρήση της διαμόρφωσής μου Ghostty",
  "settings.ghostty.hint":
    "Γραμματοσειρά, τα δεκαέξι χρώματα του θέματος, δρομέας, scrollback σε γραμμές, αντιγραφή, θάμπωμα και πλήκτρα, διαβασμένα από τα αρχεία του ίδιου του Ghostty, στα οποία το Tervin δεν γράφει ποτέ. Ό,τι ορίζετε στο Tervin υπερισχύει.",
  "settings.ghostty.none": "Δεν βρέθηκε διαμόρφωση Ghostty.",
  "settings.ghostty.again": "Νέα ανάγνωση",
  "settings.ghostty.values": "Ρυθμίσεις στη διαμόρφωση Ghostty σας",
  "settings.ghostty.keys": "Πλήκτρα από τη διαμόρφωση Ghostty σας",
  "settings.ghostty.from": "Από τη διαμόρφωση Ghostty σας: {line} ({at})",
  "settings.ghostty.inUse": "Από το Ghostty",
  "settings.ghostty.otherMode": "Δεν χρησιμοποιείται: είναι για το άλλο από το ανοιχτό και το σκούρο",
  "settings.ghostty.tervins": "Ορίστηκε στο Tervin, που υπερισχύει",
  "settings.ghostty.take": "Χρήση του Ghostty",
  "settings.ghostty.takeNamed": "Χρήση της τιμής του Ghostty για το {name}",
  "settings.ghostty.took": "Στη θέση του πλήκτρου του Tervin για: {names}",
  "settings.ghostty.unused": "Γραμμές που το Tervin δεν χρησιμοποιεί: {n}",
  "settings.ghostty.unusedList": "Γραμμές της διαμόρφωσης Ghostty σας που το Tervin δεν χρησιμοποιεί",
  "settings.ghostty.keyTaken":
    "Η διαμόρφωση Ghostty σας χρησιμοποιεί αυτό το πλήκτρο για το {name}. Καταγράψτε ένα εδώ για να το πάρετε πίσω.",
  "settings.theme": "Θέμα",
  "settings.theme.line": "Ισχύει για το παράθυρο γύρω από το terminal.",
  "settings.theme.system": "Συστήματος",
  "settings.theme.dark": "Σκούρο",
  "settings.theme.light": "Ανοιχτό",
  "settings.theme.unreadable":
    "Αυτό το μηχάνημα δεν απάντησε όταν το Tervin ρώτησε για την εμφάνισή του, οπότε το Συστήματος είναι σκούρο.",
  "settings.terminalColours": "Χρώματα terminal",
  "settings.terminalColours.line": "Το terminal κρατά τη δική του παλέτα.",
  "settings.terminalColours.follow": "Ακολουθεί το θέμα",
  "settings.terminalColours.dark": "Πάντα σκούρο",
  "settings.on": "Ενεργό",
  "settings.off": "Ανενεργό",
  "settings.rules.title": "Οι κανόνες σας",
  "settings.rules.readOnly":
    "Οι κανόνες που προσθέτετε εδώ απορρίπτουν μια εντολή όποτε τίθεται στο Tervin Rules: από agent που ελέγχει το Tervin, ένα βήμα workflow, έναν trigger ή το tervin ctl. Οι ενσωματωμένοι κανόνες έρχονται με το Tervin και δεν μπορούν να αφαιρεθούν. Όποιος ρωτά μπορεί να απενεργοποιηθεί.",
  "settings.rules.none": "Δεν έχουν διαμορφωθεί κανόνες.",
  "settings.rules.readAsGit": "και κάθε γραφή που το Tervin διαβάζει ως την ίδια εντολή git",
  "settings.rules.whose.builtIn": "Ενσωματωμένος",
  "settings.rules.whose.yours": "Δικός σας",
  "settings.rules.whose.project": "Του έργου {name}",
  "settings.rules.try.title": "Δοκιμή εντολής",
  "settings.rules.try.line":
    "Τι θα απαντούσε το Tervin Rules αν την εκτελούσατε εδώ. Τίποτα δεν εκτελείται, δεν κρατείται και δεν καταγράφεται. Ένας agent ρωτά το ίδιο με tervin ctl try-command.",
  "settings.rules.try.field": "Εντολή προς δοκιμή",
  "settings.rules.try.go": "Δοκιμή",
  "settings.rules.try.allow": "Θα εκτελούνταν",
  "settings.rules.try.ask": "Θα σας ρωτούσε",
  "settings.rules.try.deny": "Θα απορριπτόταν",
  "settings.rules.try.rule": "Αποφασίστηκε από τον κανόνα «{name}».",
  "settings.rules.try.check": "Ρωτήθηκε από τον έλεγχο {check} του Tervin.",
  "settings.rules.try.risk": "Το Tervin διαβάζει αυτήν τη γραμμή ως κίνδυνο {level}.",
  "settings.rules.try.expansion": "Οι κανόνες τη διάβασαν ως: {line}",
  "settings.rules.project.title": ".tervin/policy.yaml",
  "settings.rules.project.absent":
    "Δεν υπάρχει σε αυτό το έργο. Το Tervin δεν το γράφει ποτέ. Ένα αρχείο στο repository εδώ μπορεί να προσθέσει κανόνες που απορρίπτουν ή ρωτούν. Ένας κανόνας που επιτρέπει χρειάζεται την έγκρισή σας για το αρχείο.",
  "settings.rules.project.unusable": "Κανένας κανόνας του δεν ισχύει: {reason}",
  "settings.rules.project.inForce":
    "Οι κανόνες του που απορρίπτουν ή ρωτούν ισχύουν μέσα σε αυτό το έργο. Ένας κανόνας που επιτρέπει ισχύει μόνο όσο έχετε εγκρίνει αυτά ακριβώς τα byte. Οποιαδήποτε αλλαγή στο αρχείο αναιρεί την έγκριση.",
  "settings.rules.project.needsApproval":
    "Περιέχει {count, plural, one {# κανόνα} other {# κανόνες}} που επιτρέπουν χωρίς να ρωτήσουν. Δεν ισχύουν. Διαβάστε το αρχείο παρακάτω. Η έγκρισή του εγκρίνει μόνο αυτά τα byte.",
  "settings.rules.project.approved":
    "Εγκρίνατε αυτά τα byte, οπότε οι κανόνες του που επιτρέπουν ισχύουν εδώ.",
  "settings.rules.project.approve": "Έγκριση αυτού του αρχείου",
  "settings.rules.project.withdraw": "Ανάκληση έγκρισης",
  "settings.rules.remove": "Αφαίρεση",
  "settings.rules.add": "Προσθήκη κανόνα απόρριψης",
  "settings.rules.form.name": "Όνομα κανόνα",
  "settings.rules.form.match": "Ταιριάζει",
  "settings.rules.form.pattern": "Μοτίβο",
  "settings.rules.form.reason": "Λόγος που λέγεται στον agent",
  "settings.rules.form.reasonDefault": "Ταίριαξε ο κανόνας «name».",
  "settings.rules.form.effect":
    "Πάντα απόρριψη. Οι κανόνες που προστίθενται εδώ μόνο αρνούνται. Σε αυτήν την έκδοση δεν προστίθενται από το παράθυρο κανόνες που ρωτούν ή επιτρέπουν.",
  "settings.rules.kind.prefix": "Αρχίζει με",
  "settings.rules.kind.exact": "Ακριβώς",
  "settings.rules.kind.program": "Πρόγραμμα",
  "settings.rules.kind.regex": "Regex",
  "settings.rules.contract":
    "Μια αλλαγή εδώ αποφασίζει τι ερωτάται αφού γίνει. Ένα αίτημα που σας περιμένει ήδη εξακολουθεί να το απαντάτε εσείς, εκτός του ότι η έγκριση ενός που καλύπτει τώρα κανόνας απόρριψης το απορρίπτει. Ένα άλλο Tervin που είναι ήδη ανοιχτό διαβάζει την αλλαγή όταν ξεκινήσει την επόμενη φορά.",
  "settings.rules.category.deleting": "Διαγραφή αρχείων",
  "settings.rules.category.deleting.line":
    "rm με -r ή -f, find -delete και git clean, μέσα στο έργο ή έξω από αυτό.",
  "settings.rules.category.git": "Force push ή hard reset",
  "settings.rules.category.git.line":
    "Κάθε git push, επειδή η εντολή δεν λέει πάντα τι αντικαθιστά, και το git reset --hard.",
  "settings.rules.category.installing": "Εγκατάσταση πακέτων",
  "settings.rules.category.installing.line": "npm install, pip install, brew install και παρόμοιες εντολές.",
  "settings.rules.category.publishing": "Δημοσίευση πακέτων",
  "settings.rules.category.publishing.line": "npm publish, cargo publish, docker push και παρόμοιες εντολές.",
  "settings.rules.category.sudo": "Εντολές που χρησιμοποιούν sudo",
  "settings.rules.category.sudo.line": "sudo και doas, όταν η εντολή που εκτελούν είναι στη γραμμή.",
  "settings.rules.category.ssh": "Αλλαγή κλειδιών SSH",
  "settings.rules.category.ssh.line": "ssh-keygen και ssh-add.",
  "settings.rules.category.network": "Αιτήματα δικτύου",
  "settings.rules.category.network.line":
    "curl, wget, ssh, scp και παρόμοιες εντολές, προς οποιονδήποτε host.",
  "settings.rules.category.some": "Ορισμένα από αυτά είναι απενεργοποιημένα παρακάτω.",
  "settings.rules.switch": "Ερώτηση για: {name}",
  "settings.rules.off.title": "Να μην ρωτάει πια για αυτό;",
  "settings.rules.off.warning":
    "Το Tervin θα αφήνει να εκτελούνται αυτά χωρίς να σας ρωτά: {names}. Αυτό περιλαμβάνει agent, βήμα workflow, trigger και tervin ctl. Όσα αλλάζουν ίσως να μην μπορούν να αναιρεθούν.",
  "settings.rules.off.rest":
    "Οι κανόνες που απορρίπτουν εξακολουθούν να αρνούνται, και το Tervin εξακολουθεί να ρωτά για ό,τι άλλο θεωρεί επικίνδυνο στην ίδια γραμμή. Μπορείτε να το ενεργοποιήσετε ξανά εδώ.",
  "settings.rules.off.keep": "Να συνεχίσει να ρωτά",
  "settings.rules.off.confirm": "Να μην ρωτά πια",
  "settings.rules.unread":
    "Το Tervin δεν μπόρεσε να διαβάσει τους κανόνες του, οπότε δεν εμφανίζεται κανένας. Η μηχανή εξακολουθεί να εφαρμόζει το δικό της αντίγραφο. {reason}",
  "settings.rules.effect.allow": "Να επιτρέπεται",
  "settings.rules.effect.ask": "Ερώτηση κάθε φορά",
  "settings.rules.effect.classified": "Ερώτηση εκτός αν το έχετε εγκρίνει",
  "settings.rules.effect.deny": "Πάντα απόρριψη",
  "settings.rules.disabled": "Απενεργοποιημένος",
  "settings.observed.title": "Agent που ξεκίνησαν έξω από το Tervin",
  "settings.observed.line":
    "Μόνο παρατήρηση. Το Tervin καταγράφει τις εντολές τους αλλά δεν μπορεί να τους θέσει σε παύση ή να τους σταματήσει, οπότε αυτοί οι κανόνες δεν ισχύουν.",
  "settings.readout.tokens": "Χρήση token",
  "settings.readout.tokens.line": "Εμφανίζεται στην κεφαλίδα πλαισίου του agent στον οποίο ανήκει.",
  "settings.readout.cost": "Κόστος",
  "settings.readout.cost.line":
    "Εμφάνιση των χρημάτων που αναφέρει ένα runtime στην ένδειξη του terminal. Η Χρήση δείχνει επίσης χρονολογημένες εκτιμήσεις για τις αναφορές token που το επιτρέπουν.",
  "settings.readout.load": "Φορτίο μηχανήματος",
  "settings.readout.versions": "Εκδόσεις εργαλείων",
  "settings.readout.python": "Περιβάλλον Python",
  "settings.readout.python.line":
    "Δίπλα στο branch κάθε πλαισίου: το virtual environment ή conda environment που έχει ενεργό το shell του.",
  "settings.readout.node": "Έκδοση Node",
  "settings.readout.node.line":
    "Δίπλα στο branch κάθε πλαισίου: η έκδοση στον φάκελο του node που θα ξεκινούσε το shell του. Το Tervin δεν εκτελεί πρόγραμμα για αυτό, οπότε ένα node του οποίου ο φάκελος δεν κατονομάζει έκδοση δεν δείχνει τίποτα.",
  "settings.readout.kube": "Context του Kubernetes",
  "settings.readout.kube.line":
    "Δίπλα στο branch κάθε πλαισίου: το τρέχον context στο αρχείο που δίνει το shell του στο kubectl. Το Tervin ανοίγει αυτό το αρχείο μόνο για αυτό το όνομα.",
  "settings.tools.unread":
    "Το Tervin δεν μπόρεσε να ελέγξει ποια εργαλεία agent είναι εγκατεστημένα. {reason}",
  "settings.tools.checking": "Έλεγχος των εγκατεστημένων εργαλείων agent.",
  "settings.tools.none": "Το Tervin δεν γνωρίζει εργαλεία agent προς αναζήτηση.",
  "settings.hostPlugins.reading": "Ερώτηση στα claude, codex και muse για τα plugin που έχουν.",
  "settings.hostPlugins.unknotPane": "Ένας host που ξεκίνησε σε πλαίσιο δεν έχει TERVIN_AGENT.",
  "settings.hostPlugins.unread": "Το Tervin δεν μπόρεσε να ρωτήσει τους host ποια plugin έχουν. {reason}",
  "settings.hostPlugins.readAt": "Plugin, όπως τα ανέφερε κάθε host στις {time}.",
  "settings.hostPlugins.notInstalled": "Το {binary} δεν βρέθηκε στο PATH του login.",
  "settings.hostPlugins.unproven":
    "Δεν ήταν δυνατό να διαπιστωθεί αν είναι εγκατεστημένο το {binary}: {reason}",
  "settings.hostPlugins.failed": "Το `{command}` απέτυχε: {reason}",
  "settings.hostPlugins.timedOut": "Το `{command}` δεν απάντησε μέσα σε 10 s.",
  "settings.hostPlugins.noPlugins": "Το {binary} δεν αναφέρει plugin.",
  "settings.hostPlugins.cell": "{host} {version}",
  "settings.hostPlugins.cellDisabled": "{host} {version}, απενεργοποιημένο",
  "settings.hostPlugins.from": " από το {marketplace}",
  "settings.hostPlugins.skills": "Skill του {host}: {names}",
  "settings.hostPlugins.family": ", διαβάζεται ως {family}",
  "settings.hostPlugins.codexRemote":
    "Το Codex ρωτάται χωρίς τον απομακρυσμένο κατάλογό του, που μπορεί να πάρει λεπτά: ένα plugin που κρατά στην OpenAI δεν εμφανίζεται.",
  "settings.hostPlugins.museSkills": "Τα skill του Muse σε αυτό το έργο: {names}",
  "settings.hostPlugins.museSkillsNone": "Το Muse δεν αναφέρει skill σε αυτό το έργο.",
  "settings.hostPlugins.museSaid": "Το Muse λέει: {said}",
  "settings.hostPlugins.held": "Το Muse το κρατά μέχρι να το εγκρίνετε.",
  "settings.hostPlugins.activate": "Ενεργοποίηση στο Muse",
  "settings.hostPlugins.museMarketplaces":
    "Το Muse δεν είπε ποια marketplace έχει, οπότε δεν προσφέρεται εγκατάσταση σε αυτό.",
  "settings.hostPlugins.museTrust":
    "Το Muse κρατά τα hook και τους MCP server του plugin μέχρι να τους εγκρίνετε. Το Tervin τους εμφανίζει πρώτα εδώ.",
  "settings.hostPlugins.museActivate":
    "Κάθε γραμμή έγκρισης επιτρέπει στο Muse να εκτελέσει ένα από τα πράγματα που αναγράφονται πιο πάνω. Η γραμμή πριν από αυτήν σταματά την εκτέλεση αν εκείνο έχει αλλάξει από τότε.",
  "settings.hostPlugins.disabled": "Απενεργοποιημένο",
  "settings.hostPlugins.install": "Εγκατάσταση στο {host}",
  "settings.hostPlugins.consent":
    "Η Εκτέλεση πληκτρολογεί αυτές τις γραμμές στο εστιασμένο πλαίσιο μία μία, και καθεμία τίθεται πρώτα στο Tervin Rules. Δεν στέλνεται τίποτα πριν πατήσετε Εκτέλεση.",
  "settings.hostPlugins.codexTrust":
    "Το Codex κρατά τα hook του plugin ως μη έμπιστα μέχρι να τα εμπιστευτείτε στο codex. Το Tervin δεν το παρακάμπτει ποτέ.",
  "settings.hostPlugins.run": "Εκτέλεση",
  "settings.hostPlugins.cancel": "Ακύρωση",
  "settings.hostPlugins.noPane": "Δεν υπάρχει πλαίσιο όπου να εκτελεστεί.",
  "settings.diagnostics": "Διαγνωστικά",
  "settings.diagnostics.line":
    "Αρχεία καταγραφής, ο daemon, το ευρετήριο διαδρομών και οι εκδόσεις εργαλείων.",
  "settings.diagnostics.open": "Άνοιγμα διαγνωστικών",
  "settings.skills": "Skill του έργου",
  "settings.skills.none":
    "Το Tervin γράφει στο .tervin/skills/ μόνο όταν προάγετε μια εγκεκριμένη σημείωση σε skill στα Διαγνωστικά, και δεν υπάρχει κανένα σε αυτό το έργο.",
  "settings.skills.some":
    "{n, plural, one {# skill} other {# skill}} στο .tervin/skills/: {names}. Το Tervin προσθέτει ένα μόνο όταν προάγετε μια εγκεκριμένη σημείωση.",
  "settings.skills.reading": "Ανάγνωση του .tervin/skills/…",
  "settings.skills.open": "Άνοιγμα Διαγνωστικών",
  "settings.warden": "Warden",
  "settings.warden.reading": "Αναζήτηση του Warden CLI…",
  "settings.warden.line": "CLI {cli} · αποθήκη {store}",
  "settings.warden.notFound": "Δεν βρέθηκε",
  "settings.warden.check": "Έλεγχος έκδοσης",
  "settings.decisions": "Ιστορικό αποφάσεων",
  "settings.decisions.line":
    "Κάθε Επιτρέπεται μία φορά, Απόρριψη και εντολή που παρατηρήθηκε, με τον έλεγχο σφραγίδας και την εξαγωγή.",
  "settings.decisions.open": "Άνοιγμα στο Ιστορικό",
  "settings.field.scope": "Εύρος",
  "settings.field.scrollbackLinesPerPane": "Γραμμές scrollback ανά πλαίσιο",
  "settings.field.settings": "Ρυθμίσεις",
  "template.newBranch": "Το όνομα του νέου branch. Δεν πρέπει να υπάρχει ήδη.",
  "template.base":
    "Το branch από το οποίο θα ξεκινήσει. Κενό σημαίνει το commit που είναι τώρα στο checkout.",
  "template.pickFolder": "Επιλογή φακέλου…",
  "template.worktree.makes": "Το Άνοιγμα δημιουργεί Git worktree στο",
  "template.worktree.on": "στο νέο branch",
  "template.worktree.from": "ξεκινώντας από",
  "template.worktree.head": "το commit που είναι τώρα στο checkout",
  "template.worktree.stays": "Το Tervin δεν το αφαιρεί ποτέ.",
  "template.worktree.leftUnopened":
    "Το worktree στο {path} δημιουργήθηκε και υπάρχει ακόμη. Δεν άνοιξε τίποτα σε αυτό και δεν εκτελέστηκε εντολή, επειδή η αξιολόγησή του έκλεισε ή άλλαξε πρώτα το έργο.",
  "template.worktree.elsewhere":
    "Δεν εκτελέστηκε εντολή. Στο νέο worktree, το {path} οδηγεί σε άλλο φάκελο από αυτόν που είδατε. Κάθε εντολή προσφέρεται στο terminal της.",
  "template.offered": "Δεν εκτελέστηκε. Προσφέρεται στο terminal της, και πατάτε εσείς Return.",
  "template.noShell": "Το shell της δεν ξεκίνησε.",
  "template.worktree.dirs":
    "Ένα πλαίσιο του οποίου ο φάκελος δεν υπάρχει σε εκείνο το commit ανοίγει στη ρίζα του worktree.",
  "template.asksFirst":
    "Αυτή η διάταξη ρωτά πριν ανοίξει. Με τις απαντήσεις σας μέσα, όλα όσα θα άνοιγε και θα εκτελούσε εμφανίζονται πρώτα εδώ.",
  "template.startsNothing": "Δεν ξεκινά καμία εντολή.",
  "template.starts":
    "Κάθε εντολή πιο πάνω, εκτός όπου λέει διαφορετικά, εκτελείται στο δικό της terminal, αφού τη διαβάσει το Tervin Rules. Μια καρτέλα που ανοίγει πίσω από άλλη ξεκινά τις εντολές της όταν πάτε πρώτη φορά σε αυτήν.",
  "template.open": "Άνοιγμα",
  "template.openAndStart": "Άνοιγμα και εκτέλεση {n, plural, one {# εντολής} other {# εντολών}}",
  "template.review": "Έλεγχος",
  "template.back": "Πίσω",
  "template.cancel": "Ακύρωση",
  "template.window": "Παράθυρο {n}",
  "template.windows": "{n} παράθυρα",
  "template.asks": "ζητά {names}",
  "template.in": "στο",
  "template.runs": "Ανοίγει",
  "template.notStarted": "Το {command} δεν εκτελέστηκε στο {title}. {reason}",
  "template.chosenGone":
    "Η διάταξη που ανοίγει η Νέα καρτέλα δεν υπάρχει πια, οπότε αυτό είναι terminal. Οι Ρυθμίσεις, Εμφάνιση λένε τι ανοίγει η Νέα καρτέλα.",
  "template.opensIn": "Ανοίγει στο",
  "template.opensIn.saved": "Τους ίδιους φακέλους",
  "template.opensIn.folder": "Φάκελο που διαλέγετε",
  "template.opensIn.worktree": "Νέο Git worktree",
  "template.kind.text": "Ερώτηση για κείμενο",
  "template.kind.folder": "Ερώτηση για φάκελο",
  "template.kind.branch": "Ερώτηση για branch",
  "template.kind.host": "Ερώτηση για host",
  "template.kind.none": "Όχι ερώτηση",
  "template.everyWindow": "Σε κάθε παράθυρο, όχι μόνο σε αυτό",
  "template.editorHint":
    "Γράψτε {example} σε μια εντολή για να ερωτηθείτε. Μια διάταξη που ρωτά σας δείχνει κάθε εντολή με τις απαντήσεις σας μέσα, και τις εκτελεί όταν πατήσετε Άνοιγμα.",
  "commandFile.title": "Να εκτελεστεί αυτό το αρχείο;",
  "commandFile.where": "Αρχείο",
  "commandFile.target": "Οδηγεί σε",
  "commandFile.internet": "Το macOS σήμανε αυτό το αρχείο ως προερχόμενο από το διαδίκτυο.",
  "commandFile.internetFrom":
    "Το macOS σήμανε αυτό το αρχείο ως προερχόμενο από το διαδίκτυο, και το έφερε το {app}.",
  "commandFile.hiddenText":
    "Το κείμενο περιέχει χαρακτήρες που δεν σχεδιάζουν τίποτα ή αλλάζουν τη σειρά όσων διαβάζονται ({marks}). Ο καθένας κατονομάζεται στη θέση του.",
  "commandFile.hiddenName":
    "Η διαδρομή του αρχείου περιέχει χαρακτήρες που δεν σχεδιάζουν τίποτα ή αλλάζουν τη σειρά όσων διαβάζονται ({marks}), οπότε δεν εκτελείται από εδώ.",
  "commandFile.what": "Η Εκτέλεση ανοίγει νέα καρτέλα στο {cwd} και υποβάλλει",
  "commandFile.run": "Εκτέλεση",
  "commandFile.cancel": "Ακύρωση",
  "commandFile.close": "Κλείσιμο",
  "commandFile.notRun": "Το {path} δεν εκτελέστηκε. {reason}",
  "commandFile.tabEnded": "Το shell της νέας καρτέλας τερματίστηκε πρώτα.",
  "commandFile.remote":
    "Το προεπιλεγμένο προφίλ terminal σας ανοίγει shell σε άλλο μηχάνημα, και το αρχείο είναι σε αυτό.",
  "commandFile.denied": "Ένα αίτημα για όσα περιέχει δεν εγκρίθηκε.",
  "commandFile.typed": "Η νέα του καρτέλα δεν είχε πια άδεια προτροπή.",
  "commandFile.noPrompt":
    "Το shell της νέας καρτέλας δεν έδειξε άδεια προτροπή μέσα σε 20 δευτερόλεπτα. Ίσως ρωτά κάτι, ή κρατά μια γραμμή που αρχίσατε.",
  "settings.app.editor": "Άνοιγμα αρχείων σε",
  "settings.app.editor.line":
    "Πού ανοίγει ένα πάτημα στη διαδρομή αρχείου σε πλαίσιο, στη γραμμή που κατονομάζει η έξοδος, και στη στήλη όπου ο επεξεργαστής δέχεται.",
  "settings.app.editor.panel": "Πίνακας αρχείων του Tervin",
  "settings.app.editor.own": "Δική μου εντολή",
  "settings.app.editor.missing":
    "Δεν βρέθηκε πρόγραμμα που ανοίγει αρχεία για: {names}. Μια εφαρμογή μπορεί να είναι εγκατεστημένη χωρίς το εργαλείο γραμμής εντολών της.",
  "settings.app.editor.unproven": "Δεν ήταν δυνατό να ελεγχθούν: {names}. {reason}",
  "settings.app.editor.gone":
    "Έχει επιλεγεί το {name} και δεν βρέθηκε για αυτό πρόγραμμα που ανοίγει αρχεία, οπότε τα αρχεία ανοίγουν στον πίνακα αρχείων του Tervin.",
  "settings.app.editor.command": "Η εντολή σας",
  "settings.app.editor.command.line":
    "Ένα πρόγραμμα και τα ορίσματά του, που ξεκινά απευθείας και ποτέ μέσω shell. Γράψτε {file}, {line} και {column} όπου μπαίνουν. Χωρίς {file}, το αρχείο είναι το τελευταίο όρισμα.",
  "settings.app.editor.save": "Χρήση αυτής της εντολής",
  "settings.app.web": "Άνοιγμα διευθύνσεων web σε",
  "settings.app.web.line":
    "Διαλέξτε εφαρμογή για έναν ιστότοπο: github.com, *.example.com για κάθε ιστότοπο κάτω από αυτόν, ή github.com/acme για ένα μέρος. Υπερισχύει ο πιο ακριβής κανόνας. Χωρίς κανόνα, το ανοίγει ο προεπιλεγμένος browser σας.",
  "settings.app.web.site": "Ιστότοπος",
  "settings.app.web.add": "Επιλογή εφαρμογής…",
  "settings.app.web.opens": "Ανοίγει στο {name}.",
  "settings.app.web.gone":
    "Το {name} δεν βρίσκεται πια στο {app}. Ένα πάτημα σε διεύθυνση το λέει και προσφέρει τον προεπιλεγμένο browser σας.",
  "settings.app.web.remove": "Αφαίρεση",
  "settings.app.web.removeWhat": "Αφαίρεση του κανόνα για το {site}",
  "link.layout.unreadable":
    "Ένας σύνδεσμος κατονόμασε μια αποθηκευμένη διάταξη που δεν ήταν δυνατό να διαβαστεί. Δεν άνοιξε τίποτα.",
  "link.busy":
    "Ένας σύνδεσμος δεν άνοιξε, επειδή ήταν ανοιχτό κάτι άλλο. Κλείστε το και χρησιμοποιήστε ξανά τον σύνδεσμο.",
  "settings.app.login": "Εκκίνηση στη σύνδεση",
  "settings.app.login.line":
    "Το macOS ανοίγει το Tervin όταν συνδέεστε. Ανενεργό μέχρι να το ενεργοποιήσετε.",
  "settings.app.dock.stored": "Η απόκρυψη αποθηκεύτηκε, και η επόμενη εκκίνηση τη δοκιμάζει ξανά.",
  "settings.app.dock.keep": "Διατήρηση του εικονιδίου",
  "settings.app.icon": "Εικονίδιο εφαρμογής",
  "settings.app.icon.line":
    "Το εικονίδιο στο Dock όσο εκτελείται το Tervin. Το Finder, και το Dock όσο το Tervin είναι κλειστό, κρατούν το τυπικό εικονίδιο, επειδή είναι μέρος της υπογεγραμμένης εφαρμογής.",
  "settings.app.icon.standard": "Τυπικό",
  "settings.app.icon.light": "Ανοιχτό",
  "settings.app.icon.grey": "Γκρι",
  "settings.app.icon.mono": "Ασπρόμαυρο",
  "settings.app.dock": "Απόκρυψη του εικονιδίου στο Dock",
  "settings.app.dock.line":
    "Το Tervin φεύγει από το Dock και τον εναλλάκτη εφαρμογών, και τα μενού του φεύγουν από τη γραμμή μενού. Το στοιχείο του στη γραμμή μενού επαναφέρει το παράθυρο, όπως και το νέο άνοιγμα του Tervin από το Finder ή το Spotlight.",
  "pane.link.openInEditor": "Άνοιγμα στον επεξεργαστή μου",
  "settings.search": "Αναζήτηση ρυθμίσεων",
  "settings.search.results": "Ρυθμίσεις που βρέθηκαν",
  "settings.search.none":
    "Καμία ρύθμιση δεν ταιριάζει. Η αναζήτηση έγινε στα ονόματα και τις εξηγήσεις αυτής της σελίδας.",
  "settings.search.one": "1 ρύθμιση. Το Return την ανοίγει.",
  "settings.search.count": "{count} ρυθμίσεις. Το Return ανοίγει την πρώτη.",
  "settings.field.terminalFont": "Γραμματοσειρά terminal",
  "settings.field.terminalFontSize": "Μέγεθος γραμματοσειράς terminal",
  "settings.field.terminalLineHeight": "Ύψος γραμμής terminal",
  "settings.label.accessibility": "Προσβασιμότητα",
  "settings.label.adapters": "Adapter",
  "settings.label.addAModelEndpoint": "Προσθήκη endpoint μοντέλου",
  "settings.label.addAnAcpAgent": "Προσθήκη ACP agent",
  "settings.label.agentProfiles": "Προφίλ agent",
  "settings.label.keepRunning": "Να συνεχίζει να εκτελείται όταν κλείσει το Tervin",
  "settings.label.secretAddress": "Μυστικά μέσω τοπικής διεύθυνσης",
  "settings.label.mcpFile": "MCP server για ACP agent",
  "settings.label.routingRules": "Οι κανόνες δρομολόγησής σας",
  "settings.label.aliasesAndFunctions": "Alias και συναρτήσεις",
  "settings.label.allowExternalControl": "Να επιτρέπεται ο εξωτερικός έλεγχος",
  "settings.label.audibleBell": "Ηχητικό καμπανάκι",
  "settings.label.auditLog": "Αρχείο ελέγχου",
  "settings.label.blinkingCursor": "Δρομέας που αναβοσβήνει",
  "settings.label.bypasspermissions": "bypassPermissions",
  "settings.label.chrome": "Chrome",
  "settings.label.clipboardWritesFromPrograms": "Εγγραφές στο πρόχειρο από προγράμματα",
  "settings.label.completion": "Συμπλήρωση",
  "settings.label.copyOnSelect": "Αντιγραφή με την επιλογή",
  "settings.label.cursor": "Δρομέας",
  "settings.label.discoveredRuntimes": "Runtime που ανακαλύφθηκαν",
  "settings.label.lookAgain": "Νέος έλεγχος",
  "settings.lookAgain.why":
    "Η ανακάλυψη εκτελέστηκε όταν άνοιξε αυτό το παράθυρο. Ένας agent που ξεκίνησε από τότε δεν είναι ακόμη σε αυτήν τη λίστα.",
  "settings.lookAgain.busy": "Έλεγχος…",
  "settings.lookAgain.found":
    "Έγινε νέος έλεγχος: {observed} βρέθηκαν, {absent} δεν βρέθηκαν, {unproven} δεν ήταν δυνατό να ελεγχθούν. {names}",
  "settings.label.externalControl": "Εξωτερικός έλεγχος",
  "settings.label.agentTeams": "Άνοιγμα των ομάδων agent του Claude ως διαχωρισμών",
  "settings.label.ctlMode": "Σε ποιον απαντά ο εξωτερικός έλεγχος",
  "settings.ctlMode.spawned": "Σε προγράμματα που ξεκίνησαν σε πλαίσιο του Tervin",
  "settings.ctlMode.sameUser": "Σε οποιοδήποτε πρόγραμμα εκτελείται ως εσείς",
  "settings.label.flagCompletionFromHelp": "Συμπλήρωση flag από το --help",
  "settings.label.followTheSystemLight": "Ακολούθηση της ρύθμισης ανοιχτού/σκούρου του συστήματος",
  "settings.label.foundOnThisMachine": "Βρέθηκαν σε αυτό το μηχάνημα",
  "settings.label.globalHotkey": "Καθολική συντόμευση",
  "settings.label.quickTerminalHotkey": "Γρήγορο terminal",
  "settings.label.howMuchTervinExplains": "Πόσα εξηγεί το Tervin",
  "settings.label.editorVim": "Πλήκτρα Vim στον επεξεργαστή αρχείων",
  "settings.label.fileAutosave": "Τα αρχεία να αποθηκεύονται από μόνα τους",
  "settings.label.formatOnSave": "Μορφοποίηση με την αποθήκευση",
  "settings.label.jumpToTheBottom": "Μετάβαση στο τέλος όταν πληκτρολογείτε",
  "settings.label.keyboard": "Πληκτρολόγιο",
  "settings.label.keyboardHintBar": "Γραμμή υποδείξεων πληκτρολογίου",
  "settings.label.layout": "Διάταξη",
  "settings.label.ligaturesInTheInterface": "Ligature στη διεπαφή",
  "settings.label.emojiWidths": "Πλάτος emoji",
  "settings.label.localFirst": "Τοπικά πρώτα",
  "settings.label.mcpServer": "MCP server",
  "settings.label.knowledge": "Γνώση του έργου μέσω MCP",
  "settings.label.serveKnowledge":
    "Να επιτρέπεται στους agent να προτείνουν και να διαβάζουν σημειώσεις του έργου",
  "settings.label.passages": "Αρχεία του έργου μέσω MCP",
  "settings.label.servePassages":
    "Να επιτρέπεται στους agent να αναζητούν στα αρχεία ενός έργου και να διαβάζουν τις γραμμές που βρέθηκαν",
  "settings.label.mcpServers": "MCP server",
  "settings.label.orphanBindings": "Αλλαγές σε ενέργειες που δεν υπάρχουν πια",
  "settings.label.paneSupervisor": "Επόπτης πλαισίων",
  "settings.label.pasteHistory": "Ιστορικό επικολλήσεων",
  "settings.label.policyRules": "Κανόνες πολιτικής",
  "settings.label.projectInstructions": "Τι λέει ήδη αυτό το έργο στους agent",
  "settings.label.promptEditing": "Επεξεργασία prompt",
  "settings.label.reopenLastSession": "Άνοιγμα ξανά της τελευταίας συνεδρίας",
  "settings.label.retentionWindow": "Χρονικό διάστημα διατήρησης",
  "settings.label.runHelp": "Εκτέλεση της εντολής με --help όταν το shell δεν προσφέρει τίποτα",
  "settings.label.sealCheck": "Έλεγχος σφραγίδας",
  "settings.label.serveTheLedgerOver": "Διάθεση του Ledger μέσω MCP",
  "settings.label.shellIntegration": "Ενσωμάτωση shell",
  "settings.label.show": "Εμφάνιση",
  "settings.label.signature": "Υπογραφή",
  "settings.label.terminalFont": "Γραμματοσειρά terminal",
  "settings.label.terminalPalette": "Παλέτα terminal",
  "settings.label.terminalProfiles": "Προφίλ terminal",
  "settings.label.terminalRenderer": "Renderer terminal",
  "settings.label.translucency": "Αδιαφάνεια παραθύρου και θόλωμα φόντου · δεν προσφέρεται",
  "settings.label.unclassified": "Μηνύματα που το Tervin δεν μπόρεσε να ταξινομήσει",
  "settings.label.visualBell": "Οπτικό καμπανάκι",
  "settings.label.whatThisTabReports": "Τι αναφέρει αυτή η καρτέλα",
  "settings.label.yourBindings": "Οι συντομεύσεις σας",
  "settings.placeholder.acpCommand": "gemini --acp",
  "settings.placeholder.endpointUrl": "http://127.0.0.1:1234",
  "settings.placeholder.keyVariable": "OPENAI_API_KEY",
  "settings.placeholder.name": "Όνομα",
  "settings.placeholder.work": "~/work",
  "settings.placeholder.workspace": "workspace",
  "settings.placeholder.workspaceFont": "γραμματοσειρά χώρου εργασίας",
  "settings.placeholder.yourLoginShell": "το login shell σας",
  "settings.title.tervinGates":
    "Αυτό το runtime ρωτά το Tervin πριν ενεργήσει, οπότε αποφασίζει το Tervin Rules.",
  "triggers.field.commandToRun": "Εντολή προς εκτέλεση",
  "triggers.field.pattern": "Μοτίβο",
  "triggers.field.promptForTheThread": "Prompt για το Thread",
  "triggers.field.sampleOutput": "Δείγμα εξόδου",
  "triggers.field.triggerName": "Όνομα trigger",
  "triggers.label.thisProjectSOwn": "Οι trigger του ίδιου του έργου",
  "triggers.label.yourTriggers": "Οι trigger σας",
  "triggers.placeholder.command": "cargo check --message-format short",
  "triggers.placeholder.prompt": "Αυτό το build απέτυχε. Βρείτε γιατί.",
  "triggers.placeholder.sample": "error[E0308]: mismatched types",
  "triggers.title.offInFile": "Το αρχείο στο repository απενεργοποίησε αυτόν τον trigger.",
  "settings.section.appearance": "Πόσα εξηγεί το Tervin για τον εαυτό του, και πώς δείχνει όσο το κάνει.",
  "settings.section.keys":
    "Ο συνδυασμός που ισχύει για κάθε ενέργεια, και όσους κρατά το terminal για τον εαυτό του.",
  "settings.section.shell":
    "Το hook που μετατρέπει ό,τι πληκτρολογείτε σε Block, και ποια shell εδώ το έχουν.",
  "settings.label.variables": "Σύνολα μεταβλητών",
  "settings.section.variables":
    "Ονομασμένα σύνολα μεταβλητών με τα οποία ανοίγει μια καρτέλα terminal, με τα μυστικά στο Keychain σας.",
  "settings.variables.hint":
    "Ανοίξτε ένα από εδώ ή από την παλέτα εντολών. Ξεκινά ό,τι ξεκινά το Νέο terminal, το προεπιλεγμένο προφίλ terminal σας, με το σύνολο. Ένα πλαίσιο που διαχωρίζετε από αυτό δεν παίρνει το σύνολο.",
  "settings.variables.whoReads":
    "Κάθε πρόγραμμα που εκτελείτε σε εκείνη την καρτέλα μπορεί να διαβάσει όλα αυτά, και τα μυστικά, και άλλα δικά σας προγράμματα μπορούν να τα αναζητήσουν όσο εκτελείται. Μια εντολή που τυπώνει ένα το βάζει στην έξοδο του πλαισίου, που το Tervin καταγράφει. Οι μεταβλητές φυλάσσονται στο variables.toml όπως τις πληκτρολογείτε. Ένα μυστικό φυλάσσεται στο Keychain σας και δεν εμφανίζεται ποτέ ξανά.",
  "settings.variables.new": "Νέο σύνολο",
  "settings.variables.name": "Όνομα",
  "settings.variables.plain":
    "Μεταβλητές, NAME=value σε κάθε γραμμή. Όχι για κωδικούς πρόσβασης: αυτές είναι σε αρχείο",
  "settings.variables.line": "Η γραμμή {n} δεν είναι NAME=value.",
  "settings.variables.twice": "Η γραμμή {n} κατονομάζει μεταβλητή που υπάρχει ήδη.",
  "settings.variables.secret": "Όνομα μεταβλητής του μυστικού",
  "settings.variables.secretName": "{name} (μυστικό)",
  "settings.variables.value": "Τιμή",
  "settings.variables.replace": "Νέα τιμή, ή κενό για να μείνει αυτή που έχει",
  "settings.variables.addSecret": "Προσθήκη μυστικού",
  "settings.variables.takeOut": "Αφαίρεση",
  "settings.variables.save": "Αποθήκευση",
  "settings.variables.cancel": "Ακύρωση",
  "settings.variables.open": "Άνοιγμα καρτέλας",
  "settings.variables.open.named": "Άνοιγμα καρτέλας με {name}",
  "settings.variables.edit": "Επεξεργασία",
  "settings.variables.edit.named": "Επεξεργασία του {name}",
  "settings.variables.delete": "Διαγραφή",
  "settings.variables.delete.named": "Διαγραφή του {name} και των μυστικών του",
  "settings.section.terminals": "Ένας αποθηκευμένος τρόπος να ανοίγει terminal: shell, host SSH ή tmux.",
  "settings.section.ledger":
    "Ως πού φτάνει ο καθαρισμός κατά την εκκίνηση, τι μπορεί να σας πει ένας έλεγχος σφραγίδας, και πού μπορεί να αντιγραφεί ένα ίχνος.",
  "settings.section.agents":
    "Βρέθηκαν σε αυτό το μηχάνημα κατά την εκκίνηση και δεν διαμορφώθηκαν με το χέρι, και οτιδήποτε μιλά ACP μπορεί να προστεθεί χωρίς νέα έκδοση.",
  "launch.skills.named":
    "κατονομάζεται στο prompt. Ο host το φορτώνει, το Tervin δεν στέλνει κανένα αρχείο του",
  "thread.skills.toggle": "Skill",
  "thread.skills.reading": "Ανάγνωση των φακέλων skill…",
  "thread.skills.unread": "Οι φάκελοι skill δεν ήταν δυνατό να διαβαστούν: {reason}",
  "thread.skills.unconfirmed":
    "Το Tervin δεν έχει επιβεβαιώσει από πού φορτώνει skill αυτός ο host, οπότε δεν δηλώνει κανένα.",
  "thread.skills.outside":
    "Οι φάκελοι skill του έργου διαβάστηκαν στο {project}, όχι στον φάκελο αυτού του Thread, οπότε εδώ αντιστοιχίζονται μόνο τα δικά σας.",
  "thread.skills.none": "Δεν βρέθηκε skill εκεί όπου αυτός ο host τεκμηριώνεται ότι κοιτάζει.",
  "thread.skills.found": "βρέθηκε στον δίσκο σε {dirs}",
  "thread.skills.reported": "αναφέρθηκε από τον host, και βρέθηκε στον δίσκο σε {dirs}",
  "thread.skills.reportedMany":
    "αναφέρθηκε από τον host με το όνομα. {n} φάκελοι έχουν αυτό το όνομα, και δεν είπε ποιος",
  "thread.skills.reportedOnly": "αναφέρθηκε από τον host, δεν βρέθηκε στον δίσκο",
  "thread.skills.elsewhere": "όχι σε φάκελο που διαβάζει αυτός ο host",
  "settings.nav.agentSkills": "Skill",
  "settings.section.agentSkills":
    "Φάκελοι skill που βρέθηκαν εκεί όπου κάθε host τεκμηριώνεται ότι κοιτάζει, διαβάζονται και δεν εκτελούνται ποτέ.",
  "settings.agentSkills.hint":
    "Κάθε γραμμή κατονομάζει τον φάκελο όπου βρέθηκε και τους host που τεκμηριώνονται ότι τον διαβάζουν. Ότι βρέθηκε εκεί δεν σημαίνει ότι φορτώθηκε: ρωτήστε τον host ποιο χρησιμοποίησε.",
  "settings.agentSkills.reading": "Ανάγνωση των φακέλων skill…",
  "settings.agentSkills.asWritten": "Ο φάκελος και το frontmatter του, όπως είναι γραμμένα",
  "settings.agentSkills.unread": "Οι φάκελοι skill δεν ήταν δυνατό να διαβαστούν: {reason}",
  "settings.agentSkills.user": "Δικά σας, στο ~/{dir}",
  "settings.agentSkills.project": "Αυτού του έργου, στο {dir}",
  "settings.agentSkills.readBy": "τεκμηριώνεται ότι διαβάζεται από {hosts}",
  "settings.agentSkills.readByNone":
    "κανένας host που το Tervin έχει επιβεβαιώσει δεν διαβάζει αυτόν τον φάκελο",
  "settings.agentSkills.projectNotOffered":
    "Δεν προσφέρεται σε Role: η συγκατάθεση για τα skill ενός έργου δεν έχει υλοποιηθεί. Ένας host μπορεί να το φορτώσει από το έργο ό,τι κι αν αποφασιστεί εδώ.",
  "settings.agentSkills.scripts":
    "{n, plural, one {# script. Το Tervin δεν το εκτελεί.} other {# script. Το Tervin δεν εκτελεί κανένα.}}",
  "settings.agentSkills.other": "Άλλο skill με όνομα {name} βρίσκεται στο {folder}.",
  "settings.agentSkills.problems": "Δεν αναγράφονται ως skill",
  "settings.agentSkills.partial":
    "Αυτή η λίστα είναι μερική: ένας φάκελος παρακάτω περιέχει περισσότερα από όσα διαβάζει το Tervin, ή δεν ήταν δυνατό να διαβαστεί.",
  "settings.agentSkills.searched": "Αναζητήθηκε σε",
  "settings.agentSkills.state.absent": "δεν υπάρχει",
  "settings.agentSkills.state.read": "διαβάστηκε",
  "settings.agentSkills.state.partial": "διαβάστηκε εν μέρει, πέρα από το όριο του Tervin",
  "settings.agentSkills.state.unreadable": "δεν ήταν δυνατό να διαβαστεί: {detail}",
  "settings.agentSkills.state.inside_project":
    "μέσα σε αυτό το έργο, οπότε διαβάστηκε μία φορά, ως του έργου",
  "settings.section.bridge":
    "Τι περνά ανάμεσα στο Tervin και ένα runtime, και τι λέει κάθε adapter ότι δεν μπορεί να μεταφέρει.",
  "settings.section.hosts":
    "Οι συνδέσεις SSH που έχουν δηλωθεί στο Tervin, με επεξεργασία εδώ και εναλλαγή από το ⌘K.",
  "settings.section.triggers":
    "Τι ξεκινά χωρίς να πληκτρολογηθεί. Καθένα περνά και πάλι από το Tervin Rules.",
  "settings.section.rules": "Πώς ταξινομείται ο κίνδυνος, τι απαντά η πολιτική και η καταγραφή και των δύο.",
  "settings.section.macos": "Τι κάνει το Tervin με native τρόπο σε αυτό το μηχάνημα, και τι δεν κάνει.",
  "settings.section.roles":
    "Ως τι μπορεί να εκκινηθεί ένα Task, ορισμένα ανά έργο, και τι θα κόστιζε η διαγραφή ενός.",
  "settings.section.boardRules":
    "Όταν ένα Task μεταβαίνει σε μια κατάσταση, μεταφέρετέ το σε άλλη. Ένας κανόνας δεν εκκινεί ούτε τερματίζει ποτέ Task.",
  "settings.section.routines":
    "Σε μια ώρα τις ημέρες που διαλέγετε, εκκίνηση των Task που είναι έτοιμα για agent.",
  "settings.section.checks":
    "Οι εντολές που εκτελεί αυτό το έργο στο branch ενός Task όταν τελειώνει ο agent του.",
  "settings.section.reviewers":
    "Προγράμματα στα οποία το Review μπορεί να δώσει ένα σύνολο αλλαγών, όπως τα κατονομάζει το αρχείο αξιολογητών σας, που το Tervin μόνο διαβάζει.",
  "settings.section.reviewVoice":
    "Η αποθήκη του ίδιου του αξιολογητή κώδικα: τι έχει καταγράψει και τους κανόνες που προτείνει από τα σχόλιά σας.",
  "settings.changes": "Ιστορικό αλλαγών",
  "settings.changes.line":
    "Οι τελευταίες αλλαγές στις συνηθισμένες σας ρυθμίσεις, και ένας τρόπος να επαναφέρετε μία.",
  "settings.changes.covers":
    "Οι τελευταίες {n} αλλαγές στην εμφάνιση, τη διάταξη, τις ενδείξεις, το πόσα εξηγεί το Tervin και τις συντομεύσεις πληκτρολογίου, που διατηρούνται σε αυτό το μηχάνημα.",
  "settings.changes.leftOut":
    "Δεν καταγράφονται και δεν επαναφέρονται από εδώ: κανόνες και εγκρίσεις, εγγραφές στο πρόχειρο, ιστορικό επικολλήσεων, άνοιγμα ξανά της τελευταίας συνεδρίας, trigger, ειδοποιήσεις, agent και οι άδειές τους, εξωτερικός έλεγχος, σύνδεσμοι, token, προφίλ terminal, οι δικές σας συντομεύσεις και παλέτες, οι δύο συντομεύσεις που εγκρίνουν αίτημα ή αλλάζουν τη λειτουργία ενός agent, και το αν είναι ανοιχτή η εξερεύνηση αρχείων. Αλλάξτε τα εκεί όπου ορίζονται.",
  "settings.changes.none": "Δεν έχουν καταγραφεί αλλαγές ακόμη.",
  "settings.changes.unread":
    "Το ιστορικό αλλαγών δεν ήταν δυνατό να διαβαστεί, οπότε οι αλλαγές δεν καταγράφονται σε αυτό το παράθυρο.",
  "settings.changes.list": "Πρόσφατες αλλαγές",
  "settings.changes.fromTo": "από {before} σε {after}",
  "settings.changes.putBack": "Επαναφορά",
  "settings.changes.putBackNamed": "Επαναφορά του {name} σε {value}",
  "settings.changes.movedOn": "Άλλαξε ξανά από τότε. Τώρα είναι {value}.",
  "settings.changes.done": "Το {name} επέστρεψε σε {value}.",
  "settings.changes.refused.movedOn": "Το {name} άλλαξε ξανά από τότε, σε {value}. Δεν άλλαξε τίποτα.",
  "settings.changes.refused.palette": "Η παλέτα {value} δεν είναι πια εγκατεστημένη. Δεν άλλαξε τίποτα.",
  "settings.changes.refused.chord":
    "Το {value} εκτελεί τώρα {rivals}. Αλλάξτε πρώτα εκείνη τη συντόμευση, στο Πληκτρολόγιο. Δεν άλλαξε τίποτα.",
  "settings.changes.chord": "Συντόμευση: {name}",
  "settings.changes.chord.none": "χωρίς συντόμευση",
  "settings.changes.chord.default": "η προεπιλογή ({value})",
  "settings.changes.empty": "κενό",
  "settings.changes.unset": "δεν έχει οριστεί στο Tervin",
  "settings.changes.name.gridLigatures": "Ligature στο πλέγμα του terminal",
  "settings.changes.name.inlineSuggestions": "Προτάσεις μέσα στη γραμμή",
  "settings.changes.name.commandColours": "Χρώματα εντολών",
  "settings.changes.name.hideSecrets": "Κλειδιά και κωδικοί στην οθόνη",
  "settings.changes.name.shellSuggestions": "Προτάσεις από τις συμπληρώσεις του shell",
  "settings.changes.name.completions": "Πότε εμφανίζονται οι συμπληρώσεις",
  "settings.changes.name.suggestionAcceptKey": "Πλήκτρο που δέχεται μια πρόταση",
  "settings.changes.name.graphemes": "Emoji που μετριούνται ανά συστάδα γραφημάτων",
  "settings.changes.name.blocksEnabled": "Block",
  "settings.changes.name.wordSeparators": "Χαρακτήρες που τελειώνουν μια λέξη",
  "settings.changes.name.optionAsMeta": "Option ως Meta",
  "settings.changes.name.tabBarPosition": "Θέση καρτελών",
  "settings.changes.name.explorerSide": "Πλευρά εξερεύνησης αρχείων",
  "settings.changes.name.explorerShowHidden": "Κρυφά αρχεία στην εξερεύνηση",
  "settings.changes.name.explorerShowIgnored": "Αγνοημένα αρχεία στην εξερεύνηση",
  "settings.changes.name.newButtonAction": "Τι ανοίγουν το Νέο terminal και το κουμπί +",
  "settings.section.about": "Τι είναι αυτή η έκδοση, πού κρατά τα δεδομένα σας και πού φτάνει στο δίκτυο.",
  "settings.group.show": "Εμφάνιση: {name}",
  "settings.group.hide": "Απόκρυψη: {name}",
  "settings.group.showLabel": "Εμφάνιση",
  "settings.advanced.more": "Περισσότερες προχωρημένες ρυθμίσεις",
  "settings.fold.terminal": "Γραμματοσειρά terminal και άλλα",
  "settings.fold.terminal.line":
    "Παλέτα, γραμματοσειρά και μέγεθος, δρομέας, scrollback, ligature, renderer, συνεδρία, ιστορικό επικολλήσεων, προσβασιμότητα, διάταξη και επεξεργασία prompt.",
  "settings.fold.approvals": "Περισσότερες ρυθμίσεις εγκρίσεων",
  "settings.fold.approvals.line":
    "Πόσα εξηγεί το Tervin, εγγραφές στο πρόχειρο από προγράμματα, κανόνες πολιτικής και το αρχείο ελέγχου.",
  "settings.group.hideLabel": "Απόκρυψη",
  "settings.retention.hint":
    "Καθαρίζει κατά την εκκίνηση τις απομαγνητοφωνήσεις των agent, την αποθηκευμένη έξοδο και το αρχείο ελέγχου. Το μηδέν το απενεργοποιεί. Το Ledger εξαιρείται: η βάση δεδομένων αρνείται να διαγράψει σφραγισμένο run.",
  "settings.retention.never": "Δεν καθαρίζει ποτέ",
  "settings.retention.days": "{n, plural, one {# ημέρα} other {# ημέρες}}",
  "settings.retention.unread":
    "Το Tervin δεν μπόρεσε να το διαβάσει. Από ένα χρονικό διάστημα που δεν μπορεί να διαβάσει δεν διαγράφεται τίποτα.",
  "settings.retention.open": "Άνοιγμα Ιστορικού",
  "settings.retention.route":
    "Κλείνει τις Ρυθμίσεις και ανοίγει το Ιστορικό, όπου το χρονικό διάστημα ορίζεται δίπλα στις απομαγνητοφωνήσεις που καθαρίζει.",
  "settings.seal.hint":
    "Κατονομάζει την πρώτη γραμμή που δεν συμφωνεί με την προηγούμενη, ή μια τελευταία γραμμή που δεν είναι το καταγεγραμμένο τέλος. Η αλλοίωση φαίνεται, αλλά δεν υπογράφεται: ό,τι μπορεί να γράψει σε αυτήν τη βάση δεδομένων μπορεί και να ξανασφραγίσει κάθε γραμμή της.",
  "settings.seal.unread": "Η διάσχιση δεν ολοκληρώθηκε: {reason}. Δεν άλλαξε τίποτα στη σφραγίδα.",
  "settings.export.hint":
    "Καμία διαδρομή δεν εξάγει ολόκληρο το Ledger. Ένα ίχνος μπορεί να αντιγραφεί στα Run, ως Markdown ή ως ανυπόγραφη δήλωση in-toto. Η σφραγίδα κάνει την αλλοίωση ορατή, και η λέξη «απόδειξη» είναι η μία με την οποία δεν πρέπει να περιγράφεται.",
  "settings.export.control": "Εξαγωγή",
  "settings.aboutKeyboard.hint":
    "Οι συνδυασμοί που ισχύουν. Η ενότητα Πληκτρολόγιο έχει κάθε ενέργεια και εκεί αλλάζουν.",
  "settings.signature.refused":
    "Χωρίς υπογραφή, με απόφαση. Το checksum κάνει τη δουλειά που θα έκανε μια υπογραφή.",
  "settings.signature.why":
    "Ένα Developer ID κοστίζει 99 $ τον χρόνο, οπότε κάθε έκδοση δημοσιεύει ένα checksum και οι διαδρομές εγκατάστασης αρνούνται μια λήψη που δεν ταιριάζει. Το SECURITY.md λέει τι προστατεύει αυτό και τι όχι.",
  "settings.phone": "Τηλέφωνο",
  "settings.phone.line":
    "Αρνηθείτε έναν agent που περιμένει από το δικό σας τηλέφωνο, που δεν μπορεί ποτέ να επιτρέψει.",
  "settings.phone.switch": "Να μπορεί το τηλέφωνό μου να αρνείται αιτήματα",
  "settings.phone.hint":
    "Μια σελίδα στο τηλέφωνό σας εμφανίζει τους agent που περιμένουν και μπορεί να τους αρνηθεί. Λέει τι είδους ενέργεια και πόσο επικίνδυνη, και ποτέ την εντολή, τον τίτλο ή το έργο. Το να επιτρέψετε μένει σε αυτόν τον Mac.",
  "settings.phone.needs":
    "Λειτουργεί όσο το Tervin είναι ανοιχτό και αυτός ο Mac ξύπνιος, μέσω του δικού σας Tailscale. Με ενεργό το https του Tailscale, το όνομα αυτού του Mac είναι δημόσιο στα αρχεία καταγραφής πιστοποιητικών.",
  "settings.phone.open": "Ανοιχτό μόνο σε αυτόν τον Mac, στη θύρα {port}.",
  "settings.phone.run":
    "Εκτελέστε το εσείς, μία φορά. Το Tervin δεν το εκτελεί. Παίρνει τη θέση οποιουδήποτε εξυπηρετεί τώρα το Tailscale σε εκείνη τη διεύθυνση:",
  "settings.phone.end":
    "Για να το τερματίσετε, εκτελέστε {line}. Η απενεργοποίηση αυτού του διακόπτη δεν το κάνει.",
  "settings.phone.address": "Μετά ανοίξτε αυτό στο τηλέφωνό σας:",
  "settings.phone.never":
    "Δεν έχει συνδεθεί ακόμη κανένα τηλέφωνο, οπότε το Tervin δεν μπορεί να πει αν το δικό σας μπορεί να φτάσει αυτόν τον Mac.",
  "settings.phone.seen": "Συνδέθηκε τελευταία φορά {time}, οπότε μπορούσε τότε να φτάσει αυτόν τον Mac.",
  "settings.phone.pair": "Σύζευξη τηλεφώνου",
  "settings.phone.code":
    "Πληκτρολογήστε αυτόν τον κωδικό στο τηλέφωνό σας μέσα σε δύο λεπτά. Λειτουργεί μία φορά.",
  "settings.phone.yours": "Είναι δικό σας;",
  "settings.phone.asking":
    "Ένα τηλέφωνο που αποκαλεί τον εαυτό του {name} γνώριζε τον κωδικό και δημιούργησε passkey.",
  "settings.phone.login":
    "Η κεφαλίδα του Tailscale λέει {login}. Και άλλο πρόγραμμα σε αυτόν τον Mac μπορεί να το γράψει, οπότε δεν αποτελεί απόδειξη.",
  "settings.phone.yes": "Ναι, σύζευξη",
  "settings.phone.no": "Όχι",
  "settings.phone.paired": "{name}, συζεύχθηκε {time}. Πρέπει να συζευχθεί ξανά μετά από 30 ημέρες.",
  "settings.phone.forget": "Διαγραφή αυτού του τηλεφώνου",
  "settings.phone.lost":
    "Αν το χάσατε, αφαιρέστε το και από τον λογαριασμό σας Tailscale. Το Tervin δεν μπορεί να το κάνει. Μέχρι να πατήσετε Διαγραφή, το passkey του λειτουργεί και στις άλλες συσκευές σας που το μοιράζονται.",
  "settings.newer": "Έλεγχος για νεότερη έκδοση",
  "settings.newer.hint":
    "Ρωτά το api.github.com για την τελευταία έκδοση του Tervin, μία φορά την ημέρα όσο το Tervin είναι ανοιχτό και με το Έλεγχος τώρα. Δεν στέλνεται τίποτα για εσάς, αυτόν τον Mac ή αυτήν την έκδοση. Το GitHub βλέπει τη διεύθυνση δικτύου σας.",
  "settings.newer.check": "Έλεγχος τώρα",
  "settings.newer.checking": "Έλεγχος…",
  "settings.newer.notChecked": "Δεν έχει ελεγχθεί ακόμη.",
  "settings.newer.newer": "Δημοσιεύτηκε το Tervin {latest}. Αυτή η έκδοση λέει {build}.",
  "settings.newer.same":
    "Δεν υπάρχει νεότερη έκδοση. Η τελευταία είναι η {latest}, που είναι αυτή που λέει ότι είναι αυτή η έκδοση.",
  "settings.newer.ahead":
    "Δεν υπάρχει νεότερη έκδοση. Αυτή η έκδοση λέει {build}, που είναι πιο μπροστά από την τελευταία έκδοση, {latest}.",
  "settings.newer.failed": "Δεν ήταν δυνατός ο έλεγχος. {reason}",
  "settings.newer.asked": "Ρωτήθηκε {time}.",
  "settings.newer.numbers":
    "Συγκρίνονται μόνο οι αριθμοί έκδοσης. Ένα build από τον πηγαίο κώδικα μπορεί να περιέχει άλλον κώδικα από αυτόν που λέει ο αριθμός του.",
  "settings.newer.steps": "Το Tervin δεν την εγκαθιστά. Για να τη φτιάξετε, στο checkout σας του Tervin:",
  "settings.newer.releases":
    "Μετά τερματίστε το Tervin και ανοίξτε το νέο build. Οι εκδόσεις βρίσκονται στο https://github.com/QuintinBotes/tervin/releases.",
  "settings.newer.stops":
    "Τα Thread δεν συνεχίζουν όταν τερματίζεται το Tervin: οι agent που ξεκίνησε σε αυτόν τον Mac χάνουν τη σύνδεσή τους με αυτό, και ένας που το αγνοεί μπορεί να συνεχίσει να εκτελείται. Οι προωθήσεις θυρών, τα gate, τα sidecar, οι αξιολογήσεις και τα run συνεργατών που ξεκίνησε διακόπτονται, και τα shell στα πλαίσιά του συνεχίζουν, εκτός αν η διατήρηση των terminal σε εκτέλεση είναι ανενεργή. Ένα νέο build ίσως να μην μπορεί να χρησιμοποιήσει τη διεργασία που τα κρατά. Τότε τα κατονομάζει και ρωτά πριν τερματίσει κάποιο.",
  "settings.localFirst.hint":
    "Το Tervin στέλνει ως περιεχόμενο ενός γύρου μόνο το prompt σας και τα συνημμένα που διαλέγετε.",
  "settings.auditLog.hint":
    "Καταγράφει τι ζητήθηκε, τι αποφασίστηκε, από ποιον και τι εκτελέστηκε. Οι εγγραφές που είναι παλιότερες από τη ρύθμιση ιστορικού διαγράφονται.",
  "settings.policyRules.hint":
    "Το Tervin κατέχει τις εγκρίσεις, όποιος agent κι αν ενεργεί. Μια έγκριση συνδέεται με την ακριβή ενέργεια: η έγκριση του `rm -rf build` δεν εγκρίνει ποτέ το `rm -rf /`.",
  "settings.label.boardRules": "Κανόνες Board",
  "settings.boardRules.hint":
    "Το πολύ 10 μετακινήσεις ανά κανόνα μετά από μία αλλαγή. Ένας κανόνας που το ξεπερνά απενεργοποιείται μόνος του και το λέει εδώ.",
  "settings.label.routines": "Ρουτίνες",
  "settings.routines.hint":
    "Όσο το Tervin είναι ανοιχτό, μια ενεργή ρουτίνα εκκινεί τα Task αυτού του έργου που είναι έτοιμα για agent, το πολύ 10 σε κάθε ενεργοποίηση, χωρίς να πατήσει κανείς. Το καθένα μπορεί να χρησιμοποιήσει token επί πληρωμή. Ό,τι χρειάζεται την έγκρισή σας σας περιμένει.",
  "routines.unread":
    "Το Tervin δεν μπόρεσε να διαβάσει τις ρουτίνες αυτού του έργου, οπότε δεν εμφανίζεται καμία. {problem}",
  "routines.unreadable":
    "Η {name} δεν ενεργοποιείται ποτέ: το πρόγραμμά της δεν ήταν δυνατό να διαβαστεί. {why}",
  "routines.line": "{name}: στις {at}, {days}, εκκίνηση των Task που είναι έτοιμα για agent με {agent}.",
  "routines.name": "Όνομα",
  "routines.at": "Ώρα, 24ωρο",
  "routines.days": "Ημέρες",
  "routines.agent": "Agent",
  "routines.unmet": "{agent}: {why}",
  "routines.change": "Αλλαγή",
  "routines.change.off":
    "Μια αλλαγή αποθηκεύεται απενεργοποιημένη. Ενεργοποιήστε την ξανά από τη γραμμή της.",
  "routines.change.named": "Αλλαγή της {name}",
  "roles.level.ask": "ρωτά πριν από αλλαγές",
  "roles.level.plan": "μόνο πλάνο",
  "settings.label.checks": "Έλεγχοι",
  "settings.checks.hint":
    "Εκτελούνται με αυτήν τη σειρά στο worktree ενός Task κάθε φορά που τελειώνει ο agent του, μέχρι τον πρώτο που δεν περνά. Το Rules διαβάζει πρώτα κάθε εντολή, και όποια χρειάζεται έγκριση σας περιμένει.",
  "settings.checks.noproject":
    "Το ανοιχτό έργο δεν έχει διαβαστεί ακόμη, οπότε δεν μπορούν να διαβαστούν οι έλεγχοί του.",
  "settings.roleForm.instructions":
    "Συντίθεται στο prompt εκκίνησης στο οποίο συναινείτε. Το σφραγισμένο prompt του Ledger είναι η καταγραφή του τι εκτελέστηκε.",
  "settings.roleForm.skillsNoneLeft": "Δεν βρέθηκε άλλο δικό σας skill για προσθήκη.",
  "settings.roleForm.skillsProject":
    "Τα skill ενός έργου δεν προσφέρονται: η συγκατάθεση για τα byte τους δεν έχει υλοποιηθεί.",
  "settings.roleForm.skillsLaunch":
    "Μια εκκίνηση κατονομάζει το καθένα στο prompt της όπου ο host τεκμηριώνεται ότι το διαβάζει, και λέει γιατί όχι όπου δεν το διαβάζει.",
  "settings.roles.hint":
    "Ως τι εκκινείται ένα Task: ένα όνομα, ένα πλακίδιο, ένα χρώμα έμφασης και το κείμενό του. Ορίζεται ανά έργο, και μια εκκίνηση καταγράφει αυτό που διαλέγετε.",
  "settings.roleForm.hint":
    "Το σχήμα του πλακιδίου είναι ένα από τα πέντε του σχεδιασμού και το χρώμα του είναι το χρώμα έμφασης του Role. Σχεδιάζεται δίπλα στο όνομα, οπότε δεν είναι ποτέ το μόνο που λέει ποιο Role είναι.",
  "settings.roles.held":
    "Το κρατούν {live, plural, one {# Task στο board} other {# Task στο board}} και {archived, plural, one {# αρχειοθετημένο Task} other {# αρχειοθετημένα Task}}, όπως μετρήθηκαν όταν διαβάστηκε αυτή η λίστα.",
  "settings.roles.unassign":
    "Η διαγραφή του το αποδεσμεύει από {live, plural, one {# Task στο board} other {# Task στο board}} και {archived, plural, one {# αρχειοθετημένο Task} other {# αρχειοθετημένα Task}}. Καθένα κρατά το branch, την κατάσταση και το ιστορικό του.",
  "settings.roles.unassigned":
    "Το {name} δεν υπάρχει πια. Αποδεσμεύτηκε από {live, plural, one {# Task στο board} other {# Task στο board}} και {archived, plural, one {# αρχειοθετημένο Task} other {# αρχειοθετημένα Task}}.",
  "settings.roles.recount":
    "Η λίστα έλεγε {live} στο board και {archived} αρχειοθετημένα. Αυτοί είναι οι αριθμοί που μέτρησε η διαγραφή.",
  "settings.roles.unbound":
    "Ορίστηκε πριν τα Role γίνουν ανά έργο, οπότε προσφέρεται σε κάθε έργο και Task σε οποιοδήποτε από αυτά μπορεί να το έχουν. Η αποθήκευσή του εδώ το δεσμεύει με αυτό το έργο.",
  "settings.clipboard.hint":
    "Ένα πρόγραμμα σε πλαίσιο μπορεί να ζητήσει το πρόχειρο με OSC 52, και μέσω SSH εκείνο το πρόγραμμα βρίσκεται σε άλλο μηχάνημα. Η Ερώτηση κατονομάζει τον host και την πρώτη γραμμή στη στήλη ειδοποιήσεων. Σκόπιμα δεν υπάρχει εδώ Επιτρέπεται: θα κάλυπτε κάθε πλαίσιο και host μαζί. Μια μόνιμη άδεια απαντάται για ένα κατονομασμένο μηχάνημα, παρακάτω. Ο host είναι ό,τι ανέφερε το shell μέσω OSC 7, οπότε μια συνεδρία ssh χωρίς ενσωμάτωση shell απομνημονεύεται ως αυτό το μηχάνημα και όχι ως ο εαυτός της.",
  "settings.label.clipboardReadsFromPrograms": "Αναγνώσεις του προχείρου από προγράμματα",
  "settings.clipboardReads.hint":
    "Το Tervin ρωτά κάθε φορά, με το μέγεθος και όχι το κείμενο. Μετά από ένα όχι, ένα πλαίσιο δεν μπορεί να ρωτήσει για ένα λεπτό. Ένας host μπορεί να ρωτά αφού του το επιτρέψετε. Το όνομά του είναι αυτό του απομακρυσμένου shell, και ένα ssh που ξεκίνησε ένα script δεν εντοπίζεται.",
  "settings.clipboardReads.asks": "μπορεί να ρωτά",
  "settings.acpAgent.hint":
    "Κάθε agent που μιλά το Agent Client Protocol παίρνει εδώ πραγματικό gate αδειών, επειδή ρωτά το Tervin πριν ενεργήσει. Δώστε την εντολή που τον ξεκινά σε λειτουργία ACP.",
  "settings.registry.read": "Ανάγνωση του μητρώου ACP από το cdn.agentclientprotocol.com",
  "settings.registry.reading": "Ανάγνωση του μητρώου ACP…",
  "settings.registry.head":
    "Διαβάστηκε {time} από {url}. Δημοσιεύεται από το έργο ACP. Η ανάγνωση αυτής της λίστας δεν εκτελεί ούτε επαληθεύει τις εγγραφές της.",
  "settings.registry.empty": "Το μητρώο δεν αναγράφει agent.",
  "settings.registry.unreadable":
    "{n, plural, one {Μία εγγραφή δεν ήταν δυνατό να διαβαστεί, ή ήταν πολύ μεγάλη, και δεν εμφανίζεται.} other {# εγγραφές δεν ήταν δυνατό να διαβαστούν, ή ήταν πολύ μεγάλες, και δεν εμφανίζονται.}}",
  "settings.registry.version": "Δημοσιευμένη έκδοση",
  "settings.registry.choose": "Επιλέξτε {kind}",
  "settings.registry.chooseFor": "Επιλέξτε {kind} για το {name}",
  "settings.registry.noDistribution": "Το μητρώο δεν κατονομάζει τρόπο εκκίνησής του.",
  "settings.registry.unknownKind": "Το Tervin δεν μπορεί να διαβάσει αυτήν τη διανομή:",
  "settings.registry.command": "Δημοσιευμένη εντολή:",
  "settings.registry.npx":
    "Όταν εκκινείται, αυτή η εντολή βάζει το npm να φέρει το {package} και να το εκτελέσει με τα δικαιώματά σας. Το `-y` παραλείπει την επιβεβαίωση του ίδιου του npm, επειδή η είσοδος του agent είναι το πρωτόκολλο. Το npm μπορεί να εκτελέσει ένα αντίγραφο που υπάρχει ήδη σε αυτό το μηχάνημα αντί να φέρει ένα.",
  "settings.registry.uvx":
    "Όταν εκκινείται, αυτή η εντολή βάζει το uv να φέρει το {package} και να το εκτελέσει με τα δικαιώματά σας. Το uv μπορεί να εκτελέσει ένα αντίγραφο που υπάρχει ήδη σε αυτό το μηχάνημα αντί να φέρει ένα.",
  "settings.registry.needsEnv":
    "Αυτή η εγγραφή χρειάζεται μεταβλητές περιβάλλοντος που η φόρμα Προσθήκης δεν μπορεί να μεταφέρει. Ρυθμίστε την στο agents.toml.",
  "settings.registry.notTypable":
    "Η εντολή αυτής της εγγραφής δεν μπορεί να πληκτρολογηθεί στο πεδίο γραμμής εντολών χωρίς να αλλάξει. Ρυθμίστε την στο agents.toml.",
  "settings.registry.notPinned":
    "Αυτή η εγγραφή δεν κατονομάζει μία έκδοση ενός πακέτου, οπότε το Tervin δεν μπορεί να πει τι θα εκτελούσε η εντολή της. Ρυθμίστε την στο agents.toml.",
  "settings.registry.archive": "Δημοσιευμένο αρχείο συμπίεσης:",
  "settings.registry.noArchive":
    "Το μητρώο δεν δημοσιεύει αρχείο συμπίεσης για αυτήν την πλατφόρμα, {platform}.",
  "settings.registry.digest": "Το SHA-256 που δημοσίευσε το μητρώο:",
  "settings.registry.noDigest": "Το μητρώο δεν δημοσίευσε SHA-256 για αυτό.",
  "settings.registry.install":
    "Εγκαταστήστε το και πληκτρολογήστε εδώ τη διαδρομή του. Το Tervin δεν κατεβάζει τίποτα.",
  "settings.modelEndpoint.hint":
    "Οτιδήποτε μιλά τη διάλεκτο OpenAI σε διεύθυνση που το Tervin δεν ελέγχει ήδη. Ένα μοντέλο απαντά ερωτήσεις και μεταφέρει πλαίσιο αναφοράς ανάμεσα σε agent. Δεν μπορεί να εκτελεί εντολές ή να επεξεργάζεται αρχεία.",
  "settings.unclassified.hint":
    "Ό,τι έστειλε ένα runtime και κανένας adapter δεν μπόρεσε να μοντελοποιήσει διατηρείται και μετριέται εδώ, δεν απορρίπτεται. Το αποθηκευμένο μήνυμα είναι ό,τι είδε το Tervin, όχι ό,τι κατάλαβε από αυτό.",
  "settings.externalControl.hint":
    "Ανενεργό από προεπιλογή. Ενεργό, το Tervin εξυπηρετεί ένα τοπικό socket για το tervin ctl (λίστα πλαισίων, ανάγνωση Block, εισαγωγή κειμένου σε προτροπή, αίτημα καρτέλας, λίστα κρατημένων αιτημάτων άδειας και άρνηση ενός) και απαντά δύο ρήματα AppleScript, new tab και run workflow. Ανενεργό, δεν υπάρχει socket και και τα δύο ρήματα αρνούνται με λόγια που κατονομάζουν αυτόν τον διακόπτη. Κείμενο που μπαίνει σε προτροπή πληκτρολογείται χωρίς Return και χωρίς χαρακτήρα ελέγχου. Μια εντολή που στέλνεται με --submit περνά από το Tervin Rules ως εξωτερικός δράστης, σας τίθεται εδώ αν χρειάζεται έγκριση, και καταλήγει στο αρχείο ελέγχου σε κάθε περίπτωση. Οι τρεις ιδιότητες του λεξικού μόνο για ανάγνωση (πλήθος πλαισίων, ρίζα έργου, έκδοση) απαντούν σε κάθε περίπτωση και δεν μπορούν να ενεργήσουν. Οτιδήποτε εκτελείται ως ο χρήστης σας μπορεί να φτάσει το socket όσο είναι ενεργό. Η παρακάτω επιλογή αποφασίζει σε ποια από αυτά τα προγράμματα απαντά.",
  "settings.ctlMode.spawned.why":
    "Μόνο σε πρόγραμμα που ξεκίνησε σε πλαίσιο του Tervin, με έλεγχο σε κάθε αίτημα, μαζί με τα new tab και run workflow. Αυτό είναι περιορισμός, όχι όριο ασφαλείας: ένα πρόγραμμα που εκτελείται ως εσείς μπορεί και πάλι να πληκτρολογήσει σε πλαίσιο.",
  "settings.ctlMode.sameUser.why":
    "Το Tervin απαντά σε κάθε πρόγραμμα που εκτελείτε, οπουδήποτε σε αυτόν τον Mac, όπως έκανε πριν υπάρξει αυτή η επιλογή, μαζί με τα new tab και run workflow. Μόνο ένα sidecar και τα προγράμματα που ξεκινά μπορούν να ενεργούν με το όνομά του.",
  "settings.agentTeams.why":
    "Ανενεργό από προεπιλογή. Ενεργό, στο claude που ξεκινά σε προτροπή σε νέο πλαίσιο λέγεται ότι εκτελείται μέσα σε tmux και του δίνεται το υποκατάστατο του Tervin για αυτό, ώστε κάθε μέλος μιας ομάδας agent να ανοίγει ως διαχωρισμός, το πολύ τέσσερα. Εγκρίνετε κάθε μέλος πριν ξεκινήσει, μία φορά το καθένα, ό,τι κι αν επιτρέπουν οι κανόνες σας. Κάθε άλλη κλήση tmux εκτελεί το δικό σας tmux. Το Claude Code ανοίγει πλαίσια μόνο με ενεργές τις ομάδες agent και το teammateMode ορισμένο σε auto στις ρυθμίσεις του. Όσο αυτό είναι ενεργό, οι εικόνες, οι ειδοποιήσεις και οι αντιγραφές του τυλίγονται για tmux και ίσως να μη φτάνουν στο Tervin. Σε ένα shell σε άλλο μηχάνημα ή σε container δεν δίνεται τίποτα από αυτά.",
  "settings.agentTeams.needs":
    "Ο εξωτερικός έλεγχος είναι ανενεργός, οπότε το claude κρατά την ομάδα του στο δικό του παράθυρο μέχρι να τον ενεργοποιήσετε.",
  "settings.mcpServer.hint":
    "Ανενεργό από προεπιλογή. Ενεργό, ένας agent που εκτελεί το `tervin mcp` μπορεί να διαβάσει τι έχει εκτελεστεί σε αυτό το μηχάνημα, τι έκανε τελευταία κάθε Thread agent, και να ελέγξει ότι οι σφραγίδες του Ledger συμφωνούν ακόμη. Δεν κάνει τίποτα στο μηχάνημά σας, και δεν υπάρχει διαδρομή από client προς shell. Δεν στέλνει έξοδο εντολών, περιεχόμενα αρχείων ή περιβάλλον, και κάθε απάντηση καταγράφεται στο Ledger ως εξωτερικό εργαλείο, ποτέ ως εσείς.",
  "settings.knowledge.hint":
    "Ανενεργό από προεπιλογή, και μόνο όσο ο παραπάνω server είναι ενεργός. Ενεργό, ένας agent που εκτελεί το `tervin mcp` μπορεί να προτείνει μια σημείωση για το έργο του και να διαβάσει τις σημειώσεις που εγκρίνατε. Δεν μπορεί να εγκρίνει μία μέσω του Tervin: το κάνετε εσείς στα Διαγνωστικά, και σε κανέναν agent δεν εμφανίζεται μια σημείωση πριν το κάνετε. Ένας agent που εκκινείται σε Worktree εκτελείται ως εσείς και θα μπορούσε να σημειώσει μία ως εγκεκριμένη στα αρχεία του ίδιου του Tervin, οπότε αυτή η υπόσχεση ισχύει απέναντι σε agent σε Container ή gVisor, εφόσον καμία προσάρτηση που αποθηκεύσατε για το έργο δεν φτάνει στον φάκελο δεδομένων του Tervin. Δεν στέλνει περιεχόμενα αρχείων, και κάθε απάντηση καταγράφεται στο Ledger ως εξωτερικό εργαλείο, ποτέ ως εσείς.",
  "settings.passages.hint":
    "Ανενεργό από προεπιλογή, και μόνο όσο και οι δύο παραπάνω διακόπτες είναι ενεργοί. Ενεργό, ένας agent που εκτελεί το `tervin mcp` μπορεί να αναζητήσει στο κείμενο ενός έργου για το οποίο ενεργοποιήσατε την αναζήτηση στα Διαγνωστικά, και του δίνονται οι γραμμές που βρίσκει: έως 20 αποσπάσματα αρχείου κάθε φορά, όπως ήταν στην τελευταία ευρετηρίαση. Αυτό είναι περιεχόμενο αρχείων, που πηγαίνει σε όποιον agent εκτελεί τον server, γι’ αυτό έχει δικό του διακόπτη. Ανενεργό, η αναζήτηση απαντά χωρίς κείμενο. Κάθε αναζήτηση καταγράφεται στο Ledger ως εξωτερικό εργαλείο, με τις λέξεις της και πόσα αποσπάσματα έφυγαν.",
  "settings.completions.key":
    "Το Tervin ρωτά ένα shell τι συμπληρώνει τη γραμμή όταν πατάτε ⌘E, και σε καμία άλλη στιγμή. Κάθε Tab ανήκει στο shell σας.",
  "settings.completions.tab":
    "Το Tab περιμένει έως ένα δευτερόλεπτο όσο το Tervin ρωτά ένα shell που ξεκινά σε αυτόν τον φάκελο, χωρίς δίκτυο. Δύο απαντήσεις ή περισσότερες ανοίγουν το μενού. Διαφορετικά το shell σας παίρνει το Tab. Ένα ακόμη Tab μέσα στο μενού το δίνει στο shell σας, του οποίου η διαμόρφωση μπορεί να γνωρίζει περισσότερα. Τα script συμπλήρωσής σας εκτελούνται σε κάθε τέτοιο Tab, και άλλη μία φορά όταν το πάρει το shell σας.",
  "settings.completions.typing":
    "Όταν σταματάτε να πληκτρολογείτε μέσα σε μια λέξη, το Tervin ρωτά ένα shell που ξεκινά σε αυτόν τον φάκελο, χωρίς δίκτυο, και εμφανίζει τις απαντήσεις κάτω από τη γραμμή. Τα script συμπλήρωσής σας εκτελούνται χωρίς πάτημα πλήκτρου, και μπορούν να εκτελέσουν προγράμματα εκεί. Το ↓ μπαίνει στη λίστα και το Escape την κλείνει. Το Return εκτελεί τη γραμμή σας, εκτός αν σημειώσατε μια γραμμή της λίστας.",
  "settings.completions.where":
    "Το Tab και η πληκτρολόγηση μένουν ανέγγιχτα σε προγράμματα πλήρους οθόνης, σε ερωτήσεις κωδικού πρόσβασης, σε άλλο μηχάνημα, και όπου υπάρχει κείμενο μετά τον δρομέα ή το shell σας σχεδίασε κάτι κάτω από τη γραμμή.",
  "settings.completion.hint": "Όσα το Tervin δεν μπόρεσε να ζητήσει από το shell σας.",
  "settings.mcpSessions.hint":
    "Server που ανέφερε μια συνεδρία ενώ εκτελούνταν, με την κατάσταση που ανέφερε. Δεν διαβάζονται από το mcp.json: ένας server που διαμορφώθηκε και δεν ξεκίνησε ποτέ δεν βρίσκεται στη γέφυρα.",
  "settings.adapters.hint":
    "Μία γραμμή ανά runtime, και η υποστήριξη MCP που δηλώνει ο adapter του: ισχυρισμός του adapter, όχι παρατήρηση.",
  "settings.bypass.refused":
    "Σκόπιμα απών. Ένας τρόπος με ένα κλικ να απενεργοποιηθεί κάθε έλεγχος δεν συμβιβάζεται με το να σας λέμε ότι οι ενέργειές σας μπορούν να ελεγχθούν.",
  "settings.bypass.why":
    "Το Tervin το αφαιρεί από τη λίστα λειτουργιών κάθε agent, το λέει σε εκείνη τη συνεδρία, και το αρνείται με κάθε γραφή: bypass-permissions, bypass_all.",
  "settings.discoveredRuntimes.hint":
    "Κάθε agent που αναγνωρίζει το Tervin, είτε έχει βαθύ adapter είτε όχι.",
  "settings.breaker.none": "Κανένα προς χρήση",
  "settings.breaker.link":
    "Το Tervin ρωτά το `cb` μόνο όπου είναι ανοιχτή μια συνεδρία circuit-breaker, και τότε η άρνησή του ισχύει ό,τι κι αν επιτρέπουν οι κανόνες σας. Το plugin δεν βάζει το `cb` σε κανένα PATH: συνδέστε με link το bin/cb του circuit-breaker σε φάκελο του PATH, αλλιώς κάθε ενέργεια σε ανοιχτή συνεδρία απορρίπτεται.",
  "settings.breaker.evals":
    "Τα δικά του eval βαθμολόγησαν το σκέλος με το plugin χειρότερα σε τρεις από τις πέντε περιπτώσεις και καλύτερα σε καμία (μέση διαφορά -0.147), χωρίς νέα βαθμολόγηση από τότε.",
  "settings.foundAgents.hint":
    "Διαβάζονται από τα alias του shell σας και τους φακέλους διαμόρφωσης, και τίποτα δεν υιοθετείται αυτόματα.",
  "settings.agentProfiles.hint":
    "Ένα προφίλ ανά εγκατάσταση ή λογαριασμό, και καθορίζει πλήρως ποιος λογαριασμός εκτελείται: τα alias του shell δεν ισχύουν, και ένα CLAUDE_CONFIG_DIR του περιβάλλοντος καθαρίζεται, δεν κληρονομείται ποτέ.",
  "settings.keepRunning.hint":
    "Ανενεργό μέχρι να το ενεργοποιήσετε. Ένα νέο Thread Codex που ξεκινάτε σε δικό του worktree συνεχίζει τότε αφού τερματίσετε το Tervin, μέχρι να το ανοίξετε ξανά ή να περάσει μία ημέρα. Κάθε άλλο Thread τερματίζεται με το Tervin, όπως τώρα.",
  "settings.keepRunning.asks":
    "Όσο το Tervin είναι κλειστό δεν απαντά σε τίποτα: ό,τι ζητά ο agent περιμένει, και σας τίθεται όταν ανοίξετε το Tervin. Όσα κάνει το Codex χωρίς να ρωτήσει συνεχίζονται χωρίς να παρακολουθεί κανείς: εντολές που επιτρέπει το sandbox του, και εργαλεία από τους δικούς σας MCP server, που εκτελούνται έξω από εκείνο το sandbox.",
  "settings.keepRunning.risk":
    "Ο κίνδυνος: οποιοδήποτε πρόγραμμα εκτελείται ως εσείς μπορεί να είναι σε θέση να φτάσει τον agent όσο το Tervin είναι κλειστό, και να εγκρίνει όσα ζητά. Οι έλεγχοι του Tervin το δυσκολεύουν και δεν το αποτρέπουν.",
  "settings.keepRunning.limits":
    "Το Tervin δεν έχει παρατηρηθεί να το κάνει αυτό με πραγματικό γύρο Codex, ούτε μετά από ενημέρωση εγκατεστημένης εφαρμογής. Ένα νεότερο Tervin που μπαίνει στη θέση αυτού συνεχίζει με τον agent. Ένα σε άλλο φάκελο δεν μπορεί ούτε να συνεχίσει με αυτόν ούτε να τον σταματήσει. Μην ανοίξετε παλιότερο όσο διατηρείται ένας agent: ίσως μπορεί μόνο να τον σταματήσει, ή να μη γνωρίζει ότι υπάρχει.",
  "settings.keepRunning.switch": "Να συνεχίζει να εκτελείται το {name} όταν κλείσει το Tervin",
  "settings.keepRunning.secret":
    "Αυτό το προφίλ χρησιμοποιεί μυστικό μέσω τοπικής διεύθυνσης, και εκείνη η διεύθυνση κλείνει μαζί με το Tervin.",
  "settings.keepRunning.none":
    "Κανένα από τα προφίλ agent σας δεν μπορεί να διατηρηθεί: μόνο το Codex μπορεί, μέσω του app-server του.",
  "settings.secretAddress.hint":
    "Επιτρέπει σε έναν agent να διαβάζει από έναν ιστότοπο με μυστικό, χωρίς το Tervin να του παραδίδει το μυστικό. Κάθε μυστικό είναι για έναν ιστότοπο. Ανενεργό μέχρι να ορίσετε ένα εδώ.",
  "settings.secretAddress.route":
    "Στο {profile} δίνεται ένα υποκατάστατο ως {name}, και μια διεύθυνση σε αυτόν τον Mac ως {address_env}. Τα αιτήματα προς εκείνη τη διεύθυνση πηγαίνουν στο {host}.",
  "settings.secretAddress.profile": "Προφίλ agent",
  "settings.secretAddress.name": "Μεταβλητή του μυστικού",
  "settings.secretAddress.host": "Ιστότοπος όπου πηγαίνει",
  "settings.secretAddress.address": "Μεταβλητή για τη διεύθυνση",
  "settings.secretAddress.value": "Το ίδιο το μυστικό",
  "settings.secretAddress.valueFor": "Το ίδιο το μυστικό, για το {host}",
  "settings.secretAddress.add": "Προσθήκη μυστικού",
  "settings.secretAddress.row": "{host}, για {profile}",
  "settings.secretAddress.last": "Τελευταία χρήση: {method} στις {time} από {thread}. {outcome}.",
  "settings.secretAddress.noOutcome": "Καμία απάντηση ακόμη",
  "settings.secretAddress.unused": "Δεν χρησιμοποιήθηκε από το άνοιγμα του Tervin.",
  "settings.secretAddress.allows":
    "Το Tervin θα στέλνει το μυστικό μόνο στο {host}, μέσω HTTPS, ως Authorization: Bearer, και μόνο για ανάγνωση (GET και HEAD). Ορισμένοι ιστότοποι αλλάζουν πράγματα με μια ανάγνωση, και το Tervin δεν μπορεί να το καταλάβει.",
  "settings.secretAddress.hold": "Διατήρηση μέχρι να κλείσει το Tervin",
  "settings.secretAddress.held":
    "Το Tervin κρατά το μυστικό στη μνήμη. {n, plural, one {Ένα Thread} other {# Thread}} μπορεί να το χρησιμοποιήσει τώρα.",
  "settings.secretAddress.forget": "Διαγραφή του μυστικού",
  "settings.secretAddress.remove": "Αφαίρεση",
  "settings.secretAddress.partial":
    "Το Tervin δίνει ένα υποκατάστατο με κάθε όνομα. Ένα αντίγραφο της τιμής αλλού μπορεί και πάλι να βρεθεί, και ένας agent μπορεί να καταχραστεί όσα επιτρέπει το μυστικό. Μόνο ένα Thread που ξεκινάτε από το πεδίο μηνύματος ή συνεχίζετε μπορεί να το χρησιμοποιήσει. Η αλλαγή του προφίλ διαγράφει τα μυστικά του. Η προσθήκη άλλου όχι.",
  "settings.mcp.hint":
    "Το Tervin τα παραδίδει σε agent που μιλούν ACP όταν ξεκινά μια συνεδρία. Το Claude Code και το Codex διαβάζουν τη δική τους διαμόρφωση και κάνουν τη δική τους σύνδεση. Δεν ρωτάται ούτε ανοίγει τίποτα εδώ μέχρι να το ζητήσετε.",
  "settings.mcp.none": "Δεν υπάρχουν server στο {path}.",
  "settings.mcp.kind": "Είδος",
  "settings.mcp.kind.stdio": "πρόγραμμα",
  "settings.mcp.kind.http": "HTTP",
  "settings.mcp.kind.sse": "SSE, το παλιότερο είδος",
  "settings.mcp.off": "ανενεργός στο mcp.json",
  "settings.mcp.tokenFrom": "Το token του διαβάζεται από τη {name}.",
  "settings.mcp.check": "Έλεγχος",
  "settings.mcp.checkFor": "Έλεγχος του {name}",
  "settings.mcp.checking": "Ερώτηση στο {name}…",
  "settings.mcp.answers": "Το {name} απαντά, και δεν ζητά σύνδεση.",
  "settings.mcp.answersSignedIn": "Το {name} απαντά με τη σύνδεσή σας.",
  "settings.mcp.isOlder": "Το {name} μιλά το παλιότερο είδος SSE και το mcp.json λέει HTTP.",
  "settings.mcp.setOlder": "Καταγραφή του ως SSE",
  "settings.mcp.olderSet": "Το {name} καταγράφηκε ως SSE.",
  "settings.mcp.signedInAt": "Συνδεθήκατε με {issuer}, {time}.",
  "settings.mcp.again": "Η σύνδεση απορρίφθηκε. Πατήστε Έλεγχος για να συνδεθείτε ξανά.",
  "settings.mcp.unsaved":
    "Το Keychain σας δεν δέχτηκε το ανανεωμένο token. Λειτουργεί μέχρι να κλείσει το Tervin, και μετά συνδέεστε ξανά.",
  "settings.mcp.signOut": "Αποσύνδεση",
  "settings.mcp.signOutOf": "Αποσύνδεση από το {name}",
  "settings.mcp.signingOut": "Αποσύνδεση…",
  "settings.mcp.signedOut.yes": "Τα token διαγράφηκαν εδώ και τερματίστηκαν στην υπηρεσία.",
  "settings.mcp.signedOut.notOffered":
    "Τα token διαγράφηκαν εδώ. Η υπηρεσία δεν προσφέρει τρόπο να τερματιστούν, οπότε λήγουν από μόνα τους.",
  "settings.mcp.signedOut.failed": "Τα token διαγράφηκαν εδώ. Η υπηρεσία δεν επιβεβαίωσε ότι τα τερμάτισε.",
  "settings.mcp.signedOut.nothing": "Δεν διατηρούνταν token.",
  "settings.mcp.left": "Συνδεδεμένοι, και όχι πια στο mcp.json:",
  "settings.mcp.remove": "Αφαίρεση",
  "settings.mcp.removeNamed": "Αφαίρεση του {name}",
  "settings.mcp.removing": "Αφαίρεση του {name}…",
  "settings.mcp.removed":
    "Το {name} δεν είναι πια στο mcp.json. Ένας agent που εκτελείται τώρα το κρατά μέχρι να τερματιστεί.",
  "settings.mcp.saving": "Εγγραφή του mcp.json…",
  "settings.mcp.waiting": "Σας περιμένουμε στον browser. Αυτό λήγει μετά από πέντε λεπτά.",
  "settings.mcp.cancel": "Ακύρωση της σύνδεσης",
  "settings.mcp.signedIn": "Συνδεθήκατε στο {name}. Ένας agent το έχει από την επόμενη συνεδρία του.",
  "settings.mcp.sheet.title": "Σύνδεση στο {name}",
  "settings.mcp.sheet.server": "Το token πηγαίνει σε",
  "settings.mcp.sheet.issuer": "Σύνδεση από",
  "settings.mcp.sheet.opens": "Ο browser σας ανοίγει",
  "settings.mcp.sheet.exchanges": "Ανταλλαγή στο",
  "settings.mcp.sheet.registers": "Το Tervin εγγράφεται στο",
  "settings.mcp.sheet.scopes": "Ζητά",
  "settings.mcp.sheet.noScopes": "τίποτα με όνομα, οπότε αποφασίζει η υπηρεσία",
  "settings.mcp.sheet.kept":
    "Ο server κατονόμασε αυτές τις διευθύνσεις, και κανείς εδώ δεν έχει ελέγξει ποιος βρίσκεται πίσω τους. Το token φυλάσσεται στο Keychain σας. Σε έναν agent δίνεται μια διεύθυνση σε αυτόν τον Mac αντί για το token, και μπορεί να χρησιμοποιεί όσα επιτρέπει η σύνδεση.",
  "settings.mcp.sheet.needsId":
    "Αναγνωριστικό client, που χρειάζεται αυτή η υπηρεσία. Καταχωρίστε εκεί το http://127.0.0.1/callback, με οποιαδήποτε θύρα",
  "settings.mcp.sheet.ownId": "Αναγνωριστικό client, αν έχετε δικό σας",
  "settings.mcp.sheet.idFirst": "Δώστε πρώτα αναγνωριστικό client.",
  "settings.mcp.sheet.signIn": "Άνοιγμα του browser και σύνδεση",
  "settings.mcp.close": "Κλείσιμο",
  "settings.mcp.addOne": "Προσθήκη server…",
  "settings.mcp.form": "Προσθήκη MCP server",
  "settings.mcp.add": "Προσθήκη στο mcp.json",
  "settings.mcp.added": "Το {name} είναι στο mcp.json. Ένας agent το έχει από την επόμενη συνεδρία του.",
  "settings.mcp.name": "Όνομα",
  "settings.mcp.command": "Πρόγραμμα",
  "settings.mcp.args": "Ορίσματα, ένα ανά γραμμή",
  "settings.mcp.envFrom": "Μεταβλητές που του δίνονται, με το όνομα",
  "settings.mcp.url": "Διεύθυνση",
  "settings.mcp.tokenEnv": "Μεταβλητή που περιέχει το token του, αν χρειάζεται",
  "settings.mcp.willRun":
    "Ένας agent που μιλά ACP ξεκινά αυτό το πρόγραμμα με τη δική σας πρόσβαση, από την επόμενη συνεδρία του.",
  "settings.mcp.willReach":
    "Ένας agent που μιλά ACP μπορεί να χρησιμοποιεί αυτόν τον server από την επόμενη συνεδρία του, αν δέχεται server μέσω HTTP. Σε όποιον δεν μπορεί λέγεται ότι παραλείφθηκε.",
  "settings.mcp.hidden":
    "Εκείνη η εγγραφή περιέχει κάτι που αυτά τα πεδία δεν μπορούν να δείξουν, όπως κρυφό χαρακτήρα ή κενό όρισμα, οπότε δεν συμπληρώθηκε.",
  "settings.mcp.choose": "Επιλογή από λίστα…",
  "settings.mcp.unreviewed":
    "Κανείς στο Tervin δεν έχει αξιολογήσει κάποιον από αυτούς τους server. Η Χρήση συμπληρώνει τη φόρμα, και δεν προστίθεται τίποτα μέχρι να πατήσετε Προσθήκη εκεί.",
  "settings.mcp.from.app": "Γραμμένοι μέσα στο Tervin, καθένας από τη σελίδα του εκδότη του:",
  "settings.mcp.from.files":
    "Κατονομάζονται στα αρχεία των άλλων εργαλείων σας. Η Χρήση δείχνει εκείνη τη μία εγγραφή, χωρίς τις τιμές των μεταβλητών και των κεφαλίδων της:",
  "settings.mcp.from.noFiles": "Τα αρχεία των άλλων εργαλείων σας δεν κατονομάζουν server.",
  "settings.mcp.from.registry":
    "Από μητρώο του οποίου τη διεύθυνση πληκτρολογείτε. Το Tervin δεν προτείνει κανένα. Η ανάγνωση στέλνει το αίτημα και τις λέξεις που αναζητάτε, και τίποτα άλλο.",
  "settings.mcp.publisher": "Από {name}:",
  "settings.mcp.use": "Χρήση",
  "settings.mcp.useNamed": "Χρήση του {name}",
  "settings.mcp.registry.address": "Διεύθυνση του μητρώου",
  "settings.mcp.registry.words": "Αναζήτηση για, αν θέλετε",
  "settings.mcp.registry.read": "Ανάγνωση αυτού του μητρώου",
  "settings.mcp.registry.reading": "Ανάγνωση του μητρώου…",
  "settings.mcp.registry.head": "{n, plural, one {Ένας server} other {# server}}, όπως αναγράφονται στο",
  "settings.mcp.registry.more":
    "Το μητρώο έχει περισσότερα από αυτήν τη σελίδα. Αναζητήστε για να τα περιορίσετε.",
  "settings.mcp.registry.noWay":
    "Τίποτα εδώ που το Tervin να μπορεί να καταγράψει ως ένα πρόγραμμα ή διεύθυνση.",
  "settings.routing.rules": "{n, plural, one {# κανόνας} other {# κανόνες}}",
  "settings.routing.off": "{n} ανενεργοί",
  "settings.routing.default": "προεπιλογή {runtime}",
  "settings.routing.refused":
    "Αυτό είναι ό,τι έχει φορτώσει το Tervin, και όχι ό,τι λέει τώρα το αρχείο, που δεν μπορεί να χρησιμοποιηθεί: {problem}",
  "settings.routing.open": "Άνοιγμα του αρχείου",
  "settings.routing.outside":
    "{reason} Είναι το {path}. Πατήστε ξανά Άνοιγμα του αρχείου για να το ανοίξετε.",
  "settings.projectInstructions.hint":
    "Αρχεία οδηγιών που υπάρχουν ήδη σε αυτό το repository, μαζί με το αν το runtime που διαλέγετε θα τηρήσει το καθένα.",
  "settings.terminalProfileForm.hint":
    "Αφήστε το πρόγραμμα κενό για να χρησιμοποιηθεί το login shell σας. Τα ορίσματα χρειάζονται πρόγραμμα στο οποίο να περαστούν.",
  "settings.terminalProfiles.hint":
    "Ένα προφίλ ανά ονομασμένο terminal: πρόγραμμα, ορίσματα, φάκελος, περιβάλλον, εμφάνιση. Ένα θέμα που ορίζεται εδώ χρωματίζει μόνο εκείνο το πλαίσιο και αφήνει το πλαίσιο του παραθύρου όπως είναι.",
  "settings.helpCompletion.hint":
    "Ανάλυση του --help για εντολές για τις οποίες το shell σας δεν έχει συμπληρώσεις. Ανενεργό από προεπιλογή, επειδή εκτελεί το πρόγραμμα για να διαβάσει τα flag του.",
  "settings.aliases.hint":
    "Διαβάζονται από το shell σας ώστε ένα alias να αναπτύσσεται πριν ταξινομηθεί ο κίνδυνός του, και να βλέπετε τι θα εκτελεστεί στην πραγματικότητα.",
  "settings.supervisor.hint":
    "Ποια διεργασία κατέχει τα pseudo-terminal των πλαισίων σας: μια δική της διεργασία στο παρασκήνιο, που λέγεται daemon, ή αυτό το παράθυρο όπου εκείνη δεν μπορούσε να χρησιμοποιηθεί. Ο daemon κρατά τα πλαίσια σε εκτέλεση ακόμη και αν το παράθυρο καταρρεύσει, κάθε πλαίσιο λέει με δικά του στοιχεία αν επέστρεψε η συνεδρία του, και ένα πλαίσιο του οποίου ο daemon έφυγε δεν αναφέρεται ποτέ ως τερματισμένο: κανείς δεν παρατήρησε να τερματίζεται.",
  "settings.pauseAgents": "Παύση αδρανών agent",
  "settings.pauseAgents.hint":
    "Για agent σε πλαίσιο που λέει πότε τελειώνει ο γύρος του, όπως κάνει το Claude Code. Ποτέ όσο εργάζεται ή σας περιμένει. Τότε αυτός και οι MCP server του δεν κάνουν τίποτα μέχρι να πάτε εκεί ή να πληκτρολογήσετε.",
  "settings.pauseAgents.never": "Ποτέ",
  "settings.pauseAgents.after": "{n} λεπτά",
  "settings.keepTerminals": "Terminal που συνεχίζουν να εκτελούνται",
  "settings.label.keepTerminals": "Να συνεχίζουν να εκτελούνται τα terminal όταν τερματίζεται το Tervin",
  "settings.keepTerminals.hint":
    "Τα κρατά μια διεργασία του ίδιου του Tervin, οπότε συνεχίζουν όταν τερματίζετε, ενημερώνετε ή καταρρέει. Ξεκινά με το Tervin και ποτέ κατά τη σύνδεση. Αν τίποτα δεν συνδεθεί σε αυτήν για επτά ημέρες, τερματίζεται μαζί με τα terminal που περιέχει.",
  "settings.keepTerminals.next":
    "Ισχύει από την επόμενη εκκίνηση. Ανενεργό, τα νέα terminal τερματίζονται με το Tervin, και όσα διατηρούνται ήδη μένουν μέχρι να τα σταματήσετε.",
  "settings.keepTerminals.needsRestore":
    "Το Άνοιγμα ξανά της τελευταίας συνεδρίας είναι ανενεργό, οπότε κανένα πλαίσιο δεν θα επέστρεφε σε αυτά.",
  "settings.keepTerminals.none": "Δεν διατηρείται κανένα terminal.",
  "settings.keepTerminals.attach": "Οποιοδήποτε άλλο terminal μπορεί να τα δείξει: tervin attach.",
  "settings.label.attachPrefix": "Πλήκτρο προθέματος του tervin attach",
  "settings.attachPrefix.hint":
    "Όπως ctrl+a. Αν μείνει κενό, είναι αυτό στο tmux.conf σας, διαφορετικά Ctrl-b. Ένα πλήκτρο που δίνεται με --prefix υπερισχύει και των δύο.",
  "settings.keepTerminals.unnamed": "Terminal",
  "settings.keepTerminals.tab": "καρτέλα {n}",
  "settings.keepTerminals.notShown": "όχι σε αυτό το παράθυρο",
  "settings.keepTerminals.otherVersion":
    "Αυτό το κρατά άλλη έκδοση του Tervin, οπότε αυτή η έκδοση δεν μπορεί να το δείξει.",
  "settings.keepTerminals.readAgain": "Νέα ανάγνωση",
  "settings.keepTerminals.stop": "Διακοπή",
  "settings.keepTerminals.stopOne": "Διακοπή του {name}",
  "settings.keepTerminals.stopping": "Διακοπή…",
  "settings.keepTerminals.sure": "Διακοπή του και όσων εκτελούνται σε αυτό",
  "settings.keepTerminals.keep": "Διατήρηση",
  "settings.shellIntegration.hint":
    "Προαιρετικό: με αυτό, κάθε εντολή γίνεται Block με το ακριβές της κείμενο, την κατάσταση εξόδου, τη διάρκεια και τον φάκελο εργασίας. Το Tervin προσθέτει μία περιφραγμένη γραμμή και κρατά πρώτα αντίγραφο ασφαλείας του αρχείου.",
  "settings.orphanBindings.hint":
    "Ενέργειες που αυτή η έκδοση του Tervin δεν έχει: καμία δεν συνδέει τίποτα τώρα, και η αφαίρεση μιας αλλάζει μόνο ό,τι είναι αποθηκευμένο.",
  "settings.customBindings.hint":
    "Μια ενέργεια σε συνδυασμό ή ακολουθία δύο συνδυασμών. Η διέλευση προς το πρόγραμμα προσφέρεται μόνο για ενέργειες που μπορούν να απαντήσουν αν έγινε κάτι.",
  "settings.hotkey.hint":
    "Ένας συνδυασμός, που τον κρατά το λειτουργικό σύστημα, ο οποίος φέρνει το Tervin μπροστά και το απομακρύνει ξανά.",
  "settings.quickHotkey.hint":
    "Ένας δεύτερος συνδυασμός που ανοίγει ένα shell σε μια άκρη της οθόνης, πάνω από οποιαδήποτε εφαρμογή, και το απομακρύνει ξανά. Το παράθυρο του χώρου εργασίας δεν αγγίζεται.",
  "settings.renderer.hint":
    "Το WebGL είναι αυτό που κρατά ένα αρχείο καταγραφής build που ρέει σε ρυθμό καρέ. Ο renderer DOM είναι πιο αργός και εξίσου σωστός.",
  "settings.promptEditing.hint":
    "Μόνο το πεδίο μηνύματος. Ένα πλαίσιο terminal παίρνει πάντα κάθε πάτημα άθικτο. Το ⌘⏎ στέλνει σε κάθε λειτουργία, το απλό ⏎ είναι νέα γραμμή.",
  "settings.layout.hint": "Πού βρίσκονται η γραμμή καρτελών και η εξερεύνηση αρχείων.",
  "settings.screenReader.hint":
    "Οι γραμμές που σχεδιάζει το terminal αντικατοπτρίζονται σε μια ζωντανή περιοχή που ένας αναγνώστης οθόνης μπορεί να διαβάσει. Καλύπτει μόνο το πλέγμα.",
  "settings.accessibility.hint":
    "Το πλαίσιο του χώρου εργασίας έχει ρόλους και ονόματα, και το πλήθος αναμονής είναι ζωντανή περιοχή. Το πλέγμα του terminal διαβάζεται με άλλον τρόπο, που είναι ο παρακάτω διακόπτης.",
  "settings.graphemes.hint":
    "Φτάνει σε πλαίσια που ανοίγουν αφού αλλάξει. Το zsh και το bash μετρούν ένα ενωμένο emoji έναν χαρακτήρα τη φορά, οπότε με αυτό ενεργό ο δρομέας μπορεί να βρίσκεται ένα κελί ή περισσότερο εκτός θέσης όσο επεξεργάζεστε εντολή που περιέχει ένα.",
  "settings.ligatures.toggle": "Αποδίδει τα => και != ως ενιαία γραφήματα, όπου τα παρέχει η γραμματοσειρά.",
  "settings.ligatures.hint":
    "Το κείμενο σταθερού πλάτους του ίδιου του Tervin, και το πλέγμα του terminal με δικό του διακόπτη. Το πλέγμα ενώνει μια σταθερή λίστα ακολουθιών (=> != === -> και παρόμοια), οπότε ένα ligature που έχει η γραμματοσειρά σας για κάτι άλλο δεν σχεδιάζεται.",
  "settings.keyHints.hint":
    "Μια γραμμή πάνω από τη γραμμή κατάστασης που κατονομάζει τις συντομεύσεις που ισχύουν, εμφανίζει όσες χωράνε και λέει πόσες παρέλειψε.",
  "settings.audibleBell.hint": "Παίζει έναν σύντομο τόνο στην ένταση εξόδου του συστήματός σας.",
  "settings.visualBell.hint":
    "Σημειώνει το περίγραμμα του πλαισίου για μια στιγμή, και την καρτέλα όταν το καμπανάκι χτύπησε σε πλαίσιο όπου δεν βρίσκεστε.",
  "settings.editorVim.hint":
    "Στον πίνακα που ανοίγει από το δέντρο αρχείων. Το Escape βγαίνει από μια λειτουργία, και σε λειτουργία normal κλείνει τον πίνακα και κρατά την αλλαγή σας. Το :w είναι Αποθήκευση.",
  "settings.guessTyping": "Άμεση εμφάνιση όσων πληκτρολογείτε σε αργή σύνδεση",
  "settings.guessTyping.hint":
    "Σε πλαίσιο του οποίου το shell είναι σε άλλο μηχάνημα. Τα γράμματα υπογραμμίζονται μέχρι να τα δείξει το ίδιο. Σχεδιάζονται μόνο αφού παρατηρηθεί ότι δείχνει ό,τι πληκτρολογείτε, οπότε όχι σε ερώτηση κωδικού πρόσβασης, και όχι σε γρήγορη σύνδεση.",
  "settings.commandField": "Επεξεργασία εντολών σε πεδίο κειμένου",
  "settings.commandField.hint":
    "Για zsh και bash σε αυτόν τον Mac. Τα πλήκτρα του ίδιου του shell σας, η λειτουργία vi και οι προτάσεις δεν λειτουργούν σε αυτό.",
  "commandField.label": "Εντολή για",
  "commandField.placeholder": "Γράψτε μια εντολή. Το Return την εκτελεί, το Shift-Return προσθέτει γραμμή.",
  "commandField.here": "Πεδίο κειμένου για εντολή",
  "commandField.gone": "Το πεδίο κειμένου λείπει",
  "commandField.shell": "Επεξεργασία στο shell",
  "commandField.sending": "Αναμονή για το shell σας",
  "commandField.history": "Στάλθηκε όπως γράφτηκε: το {what} δεν επαναλαμβάνει προηγούμενη εντολή εδώ.",
  "commandField.unknown":
    "Το Tervin δεν μπορεί να καταλάβει αν αυτό εκτελέστηκε. Κοιτάξτε πιο πάνω πριν το στείλετε ξανά.",
  "commandField.refused.held":
    "Εκείνο το κείμενο περιέχει χαρακτήρα ελέγχου ({held}), που ένα shell διαβάζει ως πλήκτρο. Δεν μπήκε τίποτα.",
  "commandField.refused.control":
    "Αυτό περιέχει χαρακτήρα ελέγχου, που ένα shell διαβάζει ως πλήκτρο. Δεν εκτελέστηκε τίποτα.",
  "commandField.refused.lines":
    "Το bash εκτελεί κάθε γραμμή ως δική της εντολή, οπότε εκεί δεν στέλνεται περισσότερη από μία γραμμή. Δεν εκτελέστηκε τίποτα.",
  "commandField.refused.lineBreaks":
    "Αυτό το terminal δεν θα περνούσε τις αλλαγές γραμμής όπως τις γράψατε. Δεν εκτελέστηκε τίποτα.",
  "commandField.refused.tooLong":
    "Το zsh μπορεί να καταρρεύσει με τόσο μεγάλη εντολή. Συντομεύστε τη ή βάλτε τη σε script. Δεν εκτελέστηκε τίποτα.",
  "commandField.refused.notNow": "Το shell σας δεν βρίσκεται πια σε άδεια προτροπή. Δεν εκτελέστηκε τίποτα.",
  "commandField.refused.notEmptied":
    "Το shell σας δεν απάντησε ότι η γραμμή του είναι άδεια. Ίσως είναι ανοιχτή μια αναζήτηση ή άλλη λειτουργία της γραμμής του. Δεν εκτελέστηκε τίποτα.",
  "commandField.refused.changed":
    "Το shell σας δεν πήρε ακριβώς αυτήν τη γραμμή: κάτι δικό σας την άλλαξε, ή δεν έφτασε ολόκληρη. Κοιτάξτε πιο πάνω πριν τη στείλετε ξανά.",
  "commandField.refused.shellLines":
    "Η γραμμή του shell σας δέχεται μία γραμμή χωρίς tab, επειδή μια αλλαγή γραμμής εκεί είναι Return. Δεν μετακινήθηκε τίποτα.",
  "commandField.refused.shell":
    "Το shell σας δεν βρίσκεται σε προτροπή που να μπορεί να το δεχτεί. Δεν μετακινήθηκε τίποτα.",
  "commandField.never.tmux":
    "Δεν υπάρχει πεδίο κειμένου σε αυτό το πλαίσιο: το Tervin δεν μπορεί να καταλάβει σε ποιο μηχάνημα βρίσκεται ένα πλαίσιο tmux.",
  "commandField.never.elsewhere":
    "Δεν υπάρχει πεδίο κειμένου σε αυτό το πλαίσιο: είναι για shell σε αυτόν τον Mac.",
  "commandField.never.otherShell":
    "Δεν υπάρχει πεδίο κειμένου σε αυτό το πλαίσιο: χρειάζεται zsh ή bash σε αυτόν τον Mac, με την ενσωμάτωση shell του Tervin.",
  "commandField.never.keyTaken":
    "Δεν υπάρχει πεδίο κειμένου σε αυτό το πλαίσιο: άλλη συντόμευση βρίσκεται στη θέση αυτής με την οποία το Tervin παραδίδει μια γραμμή, ή η επεξεργασία γραμμής είναι ανενεργή.",
  "settings.fileAutosave.hint":
    "Στον πίνακα αρχείων, ένα δευτερόλεπτο αφότου σταματήσετε να πληκτρολογείτε και μόνο όσο το αρχείο είναι στην οθόνη. Ένα αρχείο που άλλαξε στον δίσκο, ή που δεν μπορεί να γραφτεί, δεν αποθηκεύεται ποτέ από μόνο του.",
  "settings.formatOnSave.hint":
    "Στον πίνακα αρχείων, από τον language server που ενεργοποιήσατε για το έργο, πριν από κάθε αποθήκευση. Έχει έξι δευτερόλεπτα. Χωρίς απάντηση το αρχείο αποθηκεύεται όπως είναι, και ο πίνακας το λέει.",
  "settings.scrollOnInput.hint":
    "Ένα πάτημα πλήκτρου επιστρέφει την προβολή στο ζωντανό τέλος. Η έξοδος δεν παρασύρει ποτέ την προβολή.",
  "settings.translucency.refused":
    "Απορρίπτεται, δεν λείπει: χρειάζεται διακόπτη μεταγλώττισης που αυτή η έκδοση δεν έχει.",
  "settings.translucency.why":
    "Και τα δύο χρειάζονται διαφανές παράθυρο, που στο macOS είναι ιδιωτικό API που το Tauri μεταγλωττίζει σε όλο το build με το macOSPrivateApi. Το υποκατάστατο, το ξεθώριασμα του terminal μέσα σε αδιαφανές παράθυρο, θα έδειχνε το φόντο του Tervin, όχι την επιφάνεια εργασίας.",
  "settings.terminalFont.hint":
    "Τα γραφήματα των powerlevel10k και starship χρειάζονται Nerd Font. Χωρίς αυτήν, οι προτροπές δείχνουν τετράγωνα.",
  "settings.disclosure.hint":
    "Κανένα επίπεδο δεν αφαιρεί επιβεβαίωση ασφαλείας ούτε αλλάζει τι επιτρέπεται να κάνει ένας agent.",
  "settings.chrome.hint":
    "Η ίδια διάταξη και τυπογραφία σε άλλο σύνολο token. Το βαθύ φόντο του terminal μένει σκούρο και στα δύο, οπότε τα χρώματα ενός προγράμματος δεν μετακινούνται.",
  "settings.chrome.systemDeciding": "επιλέγει το σύστημα",
  "triggers.project.hint":
    "Βρίσκονται στο repository στο .tervin/triggers.toml και διαβάζονται από εκεί. Το Tervin δεν γράφει στο .tervin/, οπότε εμφανίζονται εδώ και αλλάζουν εκεί. Ταιριάζουν ήδη με την έξοδο αυτού του έργου, επειδή η αντιστοίχιση δεν εκτελεί τίποτα. Αυτό που περιμένει την απάντηση για εκείνον τον φάκελο είναι η εντολή που εκτελεί ένας trigger και το Thread που ξεκινά.",
  "triggers.editing.hint": "Τίποτα εδώ δεν ισχύει μέχρι να αποθηκευτεί το σύνολο.",
  "triggers.own.hint":
    "Μια κανονική έκφραση πάνω στην έξοδο κάθε ανοιχτού πλαισίου, με αντιστοίχιση μία γραμμή τη φορά. Η αντιστοίχιση από μόνη της δεν εκτελεί και δεν στέλνει τίποτα: τι κάνει μια αντιστοιχία το διαλέγετε ανά trigger παρακάτω.",
  "connections.layouts.hint":
    "Ονομασμένες συνθέσεις πλαισίων που μπορείτε να ανοίξετε ξανά. Μια αποθηκευμένη εντολή προσφέρεται και το Return είναι δικό σας, εκτός αν η σύνθεση σας ρωτά κάτι: τότε βλέπετε κάθε εντολή, και το Άνοιγμα τις εκτελεί.",
  "connections.wsl.hint": "Διανομές του Windows Subsystem for Linux.",
  "connections.multiplexers.hint":
    "Υπάρχουσες συνεδρίες. Η προσάρτηση ξαναχρησιμοποιεί τη συνεδρία αντί να ξεκινήσει νέα.",
  "connections.shells.hint":
    "Τα εγκατεστημένα shell σας. Το Tervin τα εκτελεί ως login shell, οπότε η προτροπή, τα alias και τα plugin σας μένουν ανέγγιχτα.",
  "connections.saved.hint":
    "Δικά σας ονόματα για τις συνδέσεις που χρησιμοποιείτε. Το όνομα ανήκει στο Tervin: δεν αλλάζει το ~/.ssh/config, και δεν αποθηκεύεται τίποτα μυστικό.",
  "palette.text.hint":
    "Με αυτό διαβάζεται το βαθύ φόντο του terminal όταν ένα πρόγραμμα δεν κατονομάζει κανένα χρώμα.",
  "palette.ansi.hint":
    "Τα προγράμματα διαλέγουν μια θέση, όχι ένα χρώμα, οπότε αυτά τα δεκαέξι αποφασίζουν πώς δείχνουν το ls, το git και ένα framework προτροπής.",
  "plan.revision": "προτάθηκε {at}",
  "plan.proposedBy.fallback": "Ο agent",
  "plan.save": "Αποθήκευση στο αρχείο",
  "plan.save.busy": "Αποθήκευση…",
  "plan.save.why": "Εγγραφή αυτού στο {path}, αντικαθιστώντας ό,τι έγραψε ο agent",
  "plan.save.unchanged": "Δεν άλλαξε τίποτα ακόμη",
  "plan.save.done": "Το πλάνο αποθηκεύτηκε στο {path}.",
  "plan.save.matches": "Το αρχείο ταιριάζει με αυτό το πλάνο.",
  "plan.save.notYet": "Αυτό το πλάνο δεν βρίσκεται ακόμη στο αρχείο.",
  "plan.rendered": "Ανάγνωση αποδοσμένου",
  "plan.rendered.why": "Διαβάστε το διαμορφωμένο, στην προβολή markdown του Tervin",
  "plan.pane": "Το πλαίσιο όπου εκτελείται",
  "plan.pane.why":
    "Εμφάνιση του πλαισίου όπου εργάζεται αυτό το Thread, με δρόμο επιστροφής εδώ. Το Tervin καταγράφει το πλαίσιο ανά Thread και όχι ανά βήμα, οπότε είναι το πλαίσιο όλου του πλάνου και όχι ενός βήματος.",
  "plan.takeSteps": "{n, plural, one {Εξαγωγή του # βήματος} other {Εξαγωγή των # βημάτων}}",
  "plan.takeSteps.why":
    "{n, plural, one {Μετατροπή του # αριθμημένου στοιχείου σε βήμα} other {Μετατροπή των # αριθμημένων στοιχείων σε βήματα}} που μπορείτε να αναδιατάξετε και να παραλείψετε. Γίνονται δική σας αναθεώρηση, όχι το πλάνο του agent.",
  "plan.backToDocument": "Επεξεργασία του εγγράφου",
  "plan.backToDocument.why": "Επιστροφή στο πλάνο ως έγγραφο, με κάθε αναδιάταξη ήδη μέσα",
  "plan.onDisk": "Στον δίσκο στο",
  "plan.document.note":
    "Έγγραφο και όχι λίστα βημάτων: δεν υπάρχει εδώ κάτι για αναδιάταξη ή παράλειψη, και το markdown παρακάτω είναι όπως το έγραψε ο agent.",
  "plan.document.asWritten": "Όπως το έγραψε ο agent",
  "plan.document.asStands": "Το πλάνο όπως έχει",
  "plan.steps.label": "Βήματα",
  "plan.state.observedSuffix": " · παρατηρήθηκε",
  "plan.step.skipped": "παραλείπεται",
  "plan.step.included": "περιλαμβάνεται",
  "plan.step.skip": "Παράλειψη",
  "plan.step.include": "Συμπερίληψη",
  "plan.dragHint": "Σύρετε ένα βήμα για αναδιάταξη.",
  "plan.refused.staysOnRecord": "και παραμένει στην καταγραφή",
  "plan.guidance.ended":
    "Αυτό το Thread τερματίστηκε, οπότε δεν μπορεί να σταλεί τίποτα πίσω σε αυτό. Το πλάνο μπορεί και πάλι να εκτελεστεί: επεξεργαστείτε το εδώ και ξεκινήστε νέο Thread.",
  "plan.guidance.waiting.document":
    "Ο agent περιμένει. Εγκρίνετέ το, ή επεξεργαστείτε το πλάνο πιο πάνω και στείλτε πίσω την αναθεώρηση.",
  "plan.guidance.waiting.steps":
    "Ο agent περιμένει. Εγκρίνετε, αναθεωρήστε τα βήματα ή κάντε παράδοση από την κεφαλίδα του Thread.",
  "plan.guidance.working":
    "Ο agent έχει προχωρήσει από αυτό το πλάνο και εργάζεται. Δεν υπάρχει κάτι προς έγκριση.",
  "plan.guidance.idle.document":
    "Ο agent σταμάτησε και τίποτα εδώ δεν περνά από gate. Επεξεργαστείτε το πλάνο πιο πάνω και στείλτε πίσω την αναθεώρηση ως prompt.",
  "plan.guidance.idle.steps":
    "Ο agent σταμάτησε και τίποτα εδώ δεν περνά από gate. Η αναθεώρηση των βημάτων τα στέλνει πίσω ως prompt.",
  "plan.sending": "Αποστολή…",
  "plan.approve": "Έγκριση και συνέχεια",
  "plan.approve.why": "Πείτε στον agent να προχωρήσει με αυτό το πλάνο",
  "plan.approve.notWaiting": "Ο agent δεν περιμένει απόφαση αυτήν τη στιγμή",
  "plan.sendRevision": "Αποστολή αναθεωρημένου πλάνου",
  "plan.sendRevision.why": "Αποστολή του αναδιαταγμένου πλάνου πίσω στον agent",
  "plan.sendRevision.nothingEdited": "Αναδιατάξτε, επεξεργαστείτε ή παραλείψτε πρώτα ένα βήμα",
  "plan.newThread": "Εκτέλεση σε νέο Thread",
  "plan.newThread.why":
    "Βάζει αυτό το πλάνο στο πεδίο μηνύματος ως prompt νέου Thread. Δεν στέλνεται τίποτα μέχρι να πατήσετε Αποστολή.",
  "plan.newThread.done":
    "Το πλάνο είναι στο πεδίο μηνύματος, που τώρα ξεκινά νέο Thread. Δεν στάλθηκε τίποτα ακόμη.",
  "tasks.title": "Στο repository αυτού του έργου",
  "tasks.couldNotRead": "Δεν ήταν δυνατό να διαβαστούν",
  "tasks.sequences.dir": ".tervin/workflows/",
  "tasks.sequences.reading": "Ανάγνωση του .tervin/…",
  "tasks.notice.noPane": "Δεν υπάρχει πλαίσιο όπου να εκτελεστεί μια ακολουθία.",
  "tasks.state.runsNothing": "εμφανίζεται, δεν εκτελεί τίποτα",
  "tasks.state.consented": "με συγκατάθεση",
  "tasks.state.stale": "παλιό, τα byte άλλαξαν",
  "tasks.state.notEnabled": "εμφανίζεται, μη ενεργοποιημένο",
  "tasks.notEnabled.stale":
    "Το .tervin/ αυτού του έργου άλλαξε αφότου ενεργοποιήθηκε, οπότε τίποτα σε αυτό δεν μπορεί να ξεκινήσει μέχρι να διαβαστεί ξανά.",
  "tasks.notEnabled.unasked":
    "Το .tervin/ αυτού του έργου δεν είναι ενεργοποιημένο, οπότε τίποτα σε αυτό δεν μπορεί να ξεκινήσει μέχρι να διαβαστούν οι γραμμές εντολών.",
  "tasks.openDirectory": "Άνοιγμα του φακέλου έργου",
  "tasks.openInWorkflows": "Άνοιγμα στα Workflow",
  "tasks.fillInWorkflows": "Συμπλήρωσή τους στα Workflow",
  "tasks.run": "Εκτέλεση",
  "tasks.cancel": "Ακύρωση",
  "tasks.unused.keys":
    "{keys} {n, plural, one {είναι κλειδί} other {είναι κλειδιά}} πάνω στα οποία αυτή η έκδοση δεν ενεργεί",
  "tasks.unused.arguments":
    "{names} {n, plural, one {δηλώνεται} other {δηλώνονται}} και δεν χρησιμοποιείται από καμία εντολή",
  "tasks.unused.adoptedByNothing": ". Διαβάζεται και εμφανίζεται, και δεν υιοθετείται από τίποτα.",
  "tasks.detail.reading": "Ανάγνωση των εντολών που θα υπέβαλλε αυτή η ακολουθία…",
  "tasks.detail.unfilled":
    "{names} {n, plural, one {δεν έχει} other {δεν έχουν}} τιμή ούτε δηλωμένη προεπιλογή, οπότε αυτή η ακολουθία δεν μπορεί να ξεκινήσει από εδώ.",
  "tasks.step.notClassified": "χωρίς ταξινόμηση",
  "tasks.run.inFlight": "Η «{name}» δεν έχει τελειώσει.",
  "tasks.run.unfilled": "Αυτή η ακολουθία έχει τιμές χωρίς προεπιλογή.",
  "tasks.run.unread": "Οι εντολές που θα υπέβαλλε αυτή η ακολουθία δεν έχουν διαβαστεί.",
  "tasks.run.unobserved": "Αυτό το πλαίσιο δεν μπορεί να αναφέρει τι έκανε ένα βήμα.",
  "tasks.consent.noCommandLine":
    "Αυτό το αρχείο δεν περιέχει γραμμή εντολής: δεν υπάρχει κάτι να εκτελεστεί, ούτε κάτι στο οποίο να συναινέσετε.",
  "tasks.consent.stale":
    "Το .tervin/ αυτού του έργου άλλαξε αφού συναινέσατε. Διαβάστε τις νέες γραμμές και συναινέστε ξανά: Άνοιγμα του φακέλου έργου, πιο πάνω.",
  "tasks.consent.unasked":
    "Το .tervin/ αυτού του έργου δεν έχει ενεργοποιηθεί, οπότε τίποτα εδώ δεν μπορεί να ξεκινήσει. Άνοιγμα του φακέλου έργου, πιο πάνω.",
  "tasks.consent.notRead":
    "Οι παραπάνω γραμμές είναι του ίδιου του αρχείου. Τι θα υπέβαλλε αυτή η ακολουθία δεν έχει διαβαστεί, οπότε η Εκτέλεση δεν προσφέρεται.",
  "tasks.consent.inFlight": "Δεν θα υποβληθεί τίποτα όσο η «{name}» είναι ακόμη σε εξέλιξη.",
  "tasks.consent.hole":
    "Μια τιμή χωρίς προεπιλογή μένει στην εντολή ως κενή θέση, οπότε αυτή η ακολουθία δεν μπορεί να ξεκινήσει από εδώ.",
  "tasks.consent.unreadable":
    "Οι γραμμές που θα υπέβαλλε αυτή η ακολουθία δεν ήταν δυνατό να διαβαστούν, οπότε τίποτα δεν μπορεί να ξεκινήσει από αυτήν. Οι παραπάνω γραμμές είναι του ίδιου του αρχείου.",
  "tasks.consent.reading":
    "Οι εντολές διαβάζονται. Τίποτα δεν μπορεί να ξεκινήσει πριν εμφανιστούν στην οθόνη.",
  "tasks.consent.unobserved":
    "Μια ακολουθία σταματά στο πρώτο βήμα που δεν πετυχαίνει, και το εστιασμένο πλαίσιο δεν μπορεί να αναφέρει τι έκανε ένα βήμα, οπότε δεν υποβάλλεται τίποτα σε αυτό.",
  "tasks.consent.ready":
    "Αυτές είναι οι γραμμές του ίδιου του αρχείου, με τις κενές θέσεις και όλα. Καθεμία τίθεται στο Tervin Rules, πληκτρολογείται στην προτροπή του εστιασμένου πλαισίου και στέλνεται, και η εκτέλεση σταματά στο πρώτο βήμα που δεν πετυχαίνει.",
  "tasks.triggers.reading": "Ανάγνωση των trigger σας…",
  "tasks.triggers.inForce": "{n} σε ισχύ",
  "tasks.trigger.fromProject": "από .tervin/",
  "tasks.trigger.fromProject.why":
    "Βρίσκεται στο .tervin/triggers.toml του repository αυτού του έργου. Το Tervin διαβάζει εκείνον τον φάκελο και δεν γράφει ποτέ σε αυτόν, οπότε αυτός δεν επεξεργάζεται εδώ ούτε στις Ρυθμίσεις.",
  "tasks.trigger.neverMatched": "Δεν έχει ταιριάξει από το άνοιγμα αυτού του παραθύρου",
  "tasks.trigger.lastMatched": "Τελευταία αντιστοιχία {at}",
  "tasks.background.count": "{n} σε αυτήν τη συνεδρία",
  "tasks.background.running": "{n} εκτελούνται",
  "tasks.reindex.why": "Αντικαθιστά το ευρετήριο που διαβάζουν η συμπλήρωση @path και η αναζήτηση αρχείων.",
  "tasks.reindex.failed": "Το ευρετήριο αρχείων δεν ήταν δυνατό να αναδομηθεί: {error}",
  "impact.dependents":
    "{n, plural, one {# σημείο εξαρτάται} other {# σημεία εξαρτώνται}} από {what}, σε απόσταση τριών βημάτων.",
  "impact.dependents.atLeast":
    "Τουλάχιστον {n, plural, one {# σημείο εξαρτάται} other {# σημεία εξαρτώνται}} από {what}.",
  "impact.dependents.inferred":
    "{n, plural, one {# σημείο} other {# σημεία}} μπορεί να εξαρτώνται από {what}, ορισμένα βρέθηκαν από ταύτιση ονόματος.",
  "impact.dependents.none": "Δεν βρήκε κάτι που να εξαρτάται από {what}.",
  "impact.tests": "{n, plural, one {# τεστ το εκτελεί} other {# τεστ το εκτελούν}}.",
  "impact.tests.atLeast": "Τουλάχιστον {n, plural, one {# τεστ το εκτελεί} other {# τεστ το εκτελούν}}.",
  "impact.tests.inferred":
    "{n, plural, one {# τεστ} other {# τεστ}} μπορεί να το εκτελούν, ορισμένα βρέθηκαν από ταύτιση ονόματος.",
  "impact.tests.none": "Δεν βρήκε τεστ που να το εκτελεί.",
  "impact.what.file": "αυτό το αρχείο",
  "impact.what.one": "{name}",
  "impact.what.more": "{name} και {n} ακόμη",
  "impact.read.none_seen": "Proofmesh, διαβάζοντας το commit {commit}:",
  "impact.read.other_file":
    "Το Proofmesh, διαβάζοντας το commit {commit}, διάβασε άλλη έκδοση αυτού του αρχείου από αυτήν που επεξεργάζεται:",
  "impact.read.not_compared":
    "Proofmesh, διαβάζοντας το commit {commit}. Το Tervin δεν μπόρεσε να καταλάβει αν διάβασε αυτό το αρχείο όπως επεξεργάζεται:",
  "impact.list.dependents": "Εξαρτώνται από αυτό",
  "thread.event.claim": "Έλεγχος Proofmesh του agent: {verdict}",
  "recipe.read": "Ανάγνωση της συνταγής",
  "recipe.reading": "Ανάγνωση της συνταγής από το Proofmesh σας…",
  "recipe.lead":
    "Ο agent την ετοίμασε για να την εκτελέσει το Proofmesh μία φορά, σε αντίγραφο των αρχείων του snapshot. Η έγκριση τη δεσμεύει ολόκληρη:",
  "recipe.expires": "Το Proofmesh την κρατά έως {at}.",
  "recipe.state": "Το Proofmesh λέει ότι αυτή η συνταγή είναι {state}, οπότε δεν μπορεί να εγκριθεί εδώ.",
  "recipe.run": "Έγκριση και εκτέλεση",
  "recipe.running": "Έγκριση και εκτέλεση…",
  "recipe.asYou":
    "Και οι δύο εντολές είναι δικές σας: το Tervin Rules ερωτάται για καθεμία, και καθεμία είναι δική σας γραμμή στο Ledger.",
  "recipe.unsandboxed":
    "Το Tervin την εκτελεί χωρίς container: το Proofmesh τότε περιορίζει μόνο τον χρόνο και την έξοδό της. Η εντολή εκτελείται ως απλή διεργασία σε αυτόν τον Mac, με τα αρχεία και το δίκτυό σας, ό,τι κι αν λέει η δέσμευση.",
  "review.deletion.used":
    "Proofmesh, διαβάζοντας το commit {commit}: {n, plural, one {# σημείο χρησιμοποιεί} other {# σημεία χρησιμοποιούν}} το {name}, που αυτό διαγράφει:",
  "review.deletion.used_unnamed":
    "Proofmesh, διαβάζοντας το commit {commit}: κάτι χρησιμοποιεί το {name}, που αυτό διαγράφει, αν και δεν κατονομάζει σημείο: {why}",
  "review.deletion.unused":
    "Proofmesh, διαβάζοντας το commit {commit}: τίποτα από όσα μπορεί να δει δεν χρησιμοποιεί το {name}, που αυτό διαγράφει.",
  "review.deletion.unknown":
    "Το Proofmesh, διαβάζοντας το commit {commit}, δεν μπόρεσε να καταλάβει αν κάτι χρησιμοποιεί το {name}, που αυτό διαγράφει.",
  "impact.list.tests": "Τεστ που το εκτελούν",
  "impact.list.more": "και {n} ακόμη",
  "impact.list.inferred": "(από ταύτιση ονόματος)",
  "impact.list.limits": "Τι λέει ότι δεν μπορεί να δει",
  "impact.mainCheckout":
    "Το Proofmesh διαβάζει το κύριο checkout του έργου, ποτέ το δικό του worktree ενός agent, και μπορεί να έχει διαβάσει αλλαγές χωρίς commit. Συγκρίθηκε μόνο αυτό το αρχείο. Δεν αλλάζει τίποτα από όσα αποφασίζει το Tervin Rules.",
  "unknot.map": "κατά το unknot {version} στο {commit}",
  "unknot.noCommit": "άγνωστο commit",
  "unknot.stale": "παλιό: χάρτης στο {mapped}, HEAD στο {head}. Το `unknot map` τον ανανεώνει",
  "unknot.reaches": "Φτάνει σε, κατά τον χάρτη του Unknot",
  "unknot.reading": "ανάγνωση του χάρτη του Unknot",
  "unknot.outside": "Ο χάρτης του Unknot δεν έχει κόμβο σε αυτήν τη διαδρομή.",
  "unknot.importer": "εισάγεται από {id}",
  "unknot.importers": "εισάγεται από {n} module",
  "unknot.hub": "θέση hub {rank} από τις κορυφαίες {listed} κατά fan-in {edge_type}",
  "unknot.cut": "εμφανίζονται {n}, περικοπή από το όριο του Unknot",
  "unknot.confidence": "βεβαιότητα {value}",
  "unknot.mcp":
    "μέσα σε ένα run του Unknot, οι MCP server εκτός του mcp.allowed_servers του Unknot απορρίπτονται από τα hook του Unknot",
  "unknot.verdict":
    "Η έγκριση αλλαγής του Unknot είναι ξεχωριστή: `unknot approve {slice} --role <role> --as <you>` σε πλαίσιο όπου πληκτρολογείτε. Αυτό το slice είναι {state} κατά το unknot",
  "unknot.override": "Έγκριση παρά το Unknot",
  "unknot.bundle.ledger": "Η πρώτη ανάγνωση καταγράφει την αναφορά του Unknot στο Ledger.",
  "unknot.bundle.read": "Ανάγνωση του πακέτου αποδείξεων του Unknot",
  "unknot.bundle.title": "Πακέτο αποδείξεων του Unknot",
  "unknot.bundle.broker": "επαληθεύτηκε από τον broker του Unknot",
  "unknot.bundle.human": "άνθρωπος",
  "unknot.bundle.diff": "diff.patch",
  "unknot.bundle.uncertainties": "uncertainties.md",
  "unknot.bundle.recovery": "recovery.md",
  "unknot.architecture": "Αρχιτεκτονική, κατά το Unknot",
  "unknot.hubs": "Hub κατά fan-in {type}",
  "unknot.cycleLink": " → ",
  "unknot.cycles": "Κύκλοι",
  "unknot.cycleCut": "Το Unknot περιέκοψε αυτήν τη λίστα κύκλων.",
  "unknot.none": "Δεν αναφέρθηκε κανένας",
  "unknot.diagnose": "Εκτέλεση του unknot diagnose (καταγράφει ένα run στο .unknot/)",
  "unknot.ran": "Τελευταία διάγνωση στις {time}",
  "unknot.finding": "{id} · {kind} · {risk} · προτεραιότητα {priority}, {source}",
  "unknot.unknown": "άγνωστο",
  "unknot.explain": "Εξήγηση",
  "unknot.noAnswer": "δεν μπορεί να απαντήσει",
  "unknot.alternatives": "Εναλλακτικές",
  "unknot.accept": "unknot accept {id} --rationale \"\"",
  "unknot.fill": "Συμπλήρωση πλαισίου με {command}",
  "unknot.slice": "{state} κατά το unknot",
  "unknot.campaign": "Πλάνο από καμπάνια του Unknot",
  "unknot.campaigns": "Καμπάνιες",
  "unknot.write": "Εγγραφή του αρχείου Spec",
  "unknot.file": "Καταχώριση {n, plural, one {του # προτεινόμενου Task} other {των # προτεινόμενων Task}}",
  "unknot.filed": "Το πλάνο καταχωρίστηκε",
  "unknot.replayed": "Αυτό το πλάνο είχε ήδη καταχωριστεί. Τα Task του είναι στο Board.",
  "unknot.created": "{n, plural, one {Καταχωρίστηκε # Task} other {Καταχωρίστηκαν # Task}} στο Board.",
  "unknot.diagnosing": "Εκτέλεση του unknot diagnose και καταγραφή run στο .unknot/…",
  "unknot.bundle.reading": "Ανάγνωση του πακέτου αποδείξεων του Unknot…",
  "unknot.specs.loading": "Ανάγνωση των αρχείων Spec του έργου…",
  "unknot.specs.busy": "Αναμονή να ολοκληρωθεί η τρέχουσα λειτουργία στα Spec.",
  "approvalCard.heading": "Ο agent περιμένει έγκριση",
  "approvalCard.headingObserved": "Παρατηρήθηκε ενέργεια agent",
  "approvalCard.stages": "Πώς χώρισε {agent} την εντολή",
  "approvalCard.stage.incomplete": "(όχι ολόκληρη)",
  "approvalCard.stage.resolution": "{agent} το σημειώνει:",
  "approvalCard.stage.prefix": "{agent} προτείνει να επιτρέπεται πάντα:",
  "approvalCard.stage.noRule": ". Το Tervin δεν γράφει τέτοιον κανόνα.",
  "approvalCard.waited": "{agent} · σε αναμονή {age}",
  "approvalCard.age.now": "κάτω από 1 λ.",
  "approvalCard.age.minutes": "{n} λ.",
  "approvalCard.age.hours": "{n} ώ.",
  "approvalCard.command": "Εντολή που θέλει να εκτελέσει {agent}",
  "approvalCard.commandObserved": "Εντολή που εκτέλεσε {agent}",
  "approvalCard.why": "Γιατί επισημάνθηκε",
  "approvalCard.rule": "Ταιριάζει με τον κανόνα σας {rule}.",
  "approvalCard.where": "Πού",
  "approvalCard.host": "Στο {host}",
  "approvalCard.more": "Περισσότερες απαντήσεις",
  "approvalCard.position": "Αίτημα {n} από {total} σε αυτό το πλαίσιο",
  "approvalCard.recorded": "Η απάντησή σας καταγράφεται στο Ιστορικό.",
  "approvalCard.paused": "{agent} είναι σε παύση μέχρι να απαντήσετε.",
  "tokenLimit.title": "Όριο token",
  "tokenLimit.field": "Token",
  "tokenLimit.hint":
    "Σε τόσα token ο agent του Task σταματά προσωρινά και σας ρωτά. Μετράει κάθε token που αναφέρει το runtime του, και τα αποθηκευμένα στην cache, και ένας agent που δεν αναφέρει κανένα δεν διακόπτεται ποτέ. Αφήστε το κενό για να μην υπάρχει όριο.",
  "tokenLimit.notANumber": "Ακέραιος αριθμός πάνω από το μηδέν, όπως 50,000.",
  "tokenLimit.save": "Αποθήκευση",
  "tokenLimit.raise": "Αύξηση του ορίου",
  "tokenLimit.raise.above": "Ορίστε το πάνω από τα {used} που έχουν ήδη χρησιμοποιηθεί.",
  "tokenLimit.stop": "Διακοπή του agent",
  "tokenLimit.stop.reason": "Διακόπηκε στο όριο token του Task του.",
  "tokenLimit.card": "χρησιμοποιήθηκαν {used} από {limit} token",
  "tokenLimit.card.none": "Όριο {limit} token, δεν αναφέρθηκε κανένα",
  "approvalCard.keysHeld": "Η πληκτρολόγηση σε αυτό το πλαίσιο κρατείται μέχρι να απαντήσετε.",
  "paneHead.split": "Διαχωρισμός πλαισίου",
  "paneHead.close": "Κλείσιμο πλαισίου",
  "paneHead.broadcast": "Μετάδοση",
  "paneHead.broadcast.why":
    "Τα πατήματα σε πλαίσιο που συμμετέχει πηγαίνουν σε κάθε μέλος. Ένα πλαίσιο που έμεινε εκτός όταν ενεργοποιήθηκε, ή άνοιξε μετά, δεν είναι μέλος, ούτε ένα πλαίσιο σε άλλη καρτέλα εκτός αν το προσθέσατε.",
  "paneHead.keyPrefix": "{chord} σε εκκρεμότητα",
  "paneHead.keyPrefix.why":
    "Το {chord} ξεκινά μια ακολουθία πλήκτρων. Το Escape την ακυρώνει. Ένα πλήκτρο που δεν ανήκει σε αυτήν πηγαίνει στο πλαίσιο, μετά τα πλήκτρα που κρατήθηκαν εδώ.",
  "paneHead.focused": "εστιασμένο",
  "paneHead.zoomed": "Σε ζουμ · {n} κρυμμένα",
  "paneHead.zoomed.waiting": "{n} σε αναμονή",
  "paneHead.zoomed.why":
    "Αυτό το πλαίσιο γεμίζει την καρτέλα του. {n, plural, one {Το άλλο πλαίσιο είναι κρυμμένο και εκτελείται ακόμη} other {Τα άλλα # πλαίσια είναι κρυμμένα και εκτελούνται ακόμη}}. Το Ζουμ πλαισίου ξανά τα εμφανίζει.",
  "paneHead.rename": "Διπλό κλικ για μετονομασία αυτού του πλαισίου.",
  "paneHead.runsIn.python": "py {name}",
  "paneHead.runsIn.python.why":
    "Το περιβάλλον Python που ανέφερε το shell αυτού του πλαισίου στην τελευταία του προτροπή.",
  "paneHead.runsIn.node": "node {name}",
  "paneHead.runsIn.node.why":
    "Η έκδοση στον φάκελο του node που θα ξεκινούσε το shell αυτού του πλαισίου. Το Tervin δεν το εκτέλεσε.",
  "paneHead.runsIn.kube": "k8s {name}",
  "paneHead.runsIn.kube.why":
    "Το τρέχον context στο αρχείο που δίνει το shell αυτού του πλαισίου στο kubectl, διαβασμένο στην τελευταία προτροπή σε οποιοδήποτε πλαίσιο. Μια αλλαγή έξω από το Tervin φαίνεται στην επόμενη, και το --context σε μια εντολή το υπερισχύει.",
  "paneHead.runsIn.none":
    "Το shell του εστιασμένου πλαισίου δεν ανέφερε περιβάλλον Python, έκδοση Node που να μπορεί να διαβάσει το Tervin ούτε context Kubernetes.",
  "paneHead.branchOutside":
    "Δεν σχεδιάζεται branch: αυτός ο φάκελος είναι έξω από το ανοιχτό έργο, και το Tervin διαβάζει git μόνο μέσα σε αυτό.",
  "glyph.running": "Εκτελείται",
  "glyph.waitingApproval": "Περιμένει έγκριση",
  "glyph.waitingAnswer": "Περιμένει απάντηση",
  "glyph.observed": "Παρατηρήθηκε",
  "glyph.queued": "Στην ουρά",
  "glyph.merging": "Γίνεται merge",
  "glyph.finished": "Ολοκληρώθηκε",
  "glyph.failed": "Απέτυχε",
  "glyph.stopped": "Διακόπηκε",
  "glyph.exit": "έξοδος {code}",
  "glyph.done": "Έτοιμο",
  "glyph.cancelled": "Ακυρώθηκε",
  "glyph.notReviewed": "Δεν αξιολογήθηκε",
  "glyph.accepted": "Έγινε αποδεκτό",
  "glyph.found": "Βρέθηκε",
  "glyph.notFound": "Δεν βρέθηκε",
  "glyph.couldNotCheck": "Δεν ήταν δυνατός ο έλεγχος",
  "card.feed": "Ολοκληρωμένες εντολές",
  "card.copy": "Αντιγραφή εξόδου",
  "card.checkpoint.title":
    "Checkpoint {sha}, που λήφθηκε αμέσως μόλις τελείωσε αυτή η εντολή: αυτό το αντίγραφο του repo όπως ήταν τότε. Το ανοίγει στο Review, όπου μπορεί να αποκατασταθεί.",
  "card.copied": "Αντιγράφηκε η έξοδος της {command}",
  "card.copiedCommands": "{n, plural, one {Αντιγράφηκε # εντολή} other {Αντιγράφηκαν # εντολές}}",
  "card.copiedOutputs": "Αντιγράφηκε η έξοδος {n} εντολών",
  "card.copiedBoth":
    "{n, plural, one {Αντιγράφηκε # εντολή και η έξοδός της} other {Αντιγράφηκαν # εντολές και η έξοδός τους}}",
  "card.copyEmpty": "Δεν υπάρχει έξοδος για αντιγραφή, οπότε δεν αντιγράφηκε τίποτα.",
  "card.copyRefused": "Το πρόχειρο αρνήθηκε το κείμενο, οπότε δεν αντιγράφηκε τίποτα.",
  "card.menu": "Ενέργειες για την {command}",
  "card.menu.footer":
    "Η Επαναφορά πληκτρολογεί την εντολή στην προτροπή αυτού του πλαισίου. Δεν στέλνεται Return μαζί της. Ισχύουν οι συντομεύσεις πλήκτρων του shell σας.",
  "card.menu.copyCommand": "Αντιγραφή εντολής",
  "card.menu.copyBoth": "Αντιγραφή εντολής και εξόδου",
  "card.menu.bookmark": "Σελιδοδείκτης",
  "card.menu.unbookmark": "Αφαίρεση σελιδοδείκτη",
  "card.menu.put": "Επαναφορά στην προτροπή",
  "card.menu.putSudo": "Επαναφορά με sudo",
  "card.menu.find": "Εύρεση σε αυτήν την έξοδο",
  "card.menu.filter": "Εμφάνιση μόνο των γραμμών που ταιριάζουν",
  "card.filter.name": "Αναζήτηση στην έξοδο της {command}",
  "card.filter.query": "Κείμενο προς εύρεση",
  "card.filter.regex": "Κανονική έκφραση",
  "card.filter.case": "Διάκριση πεζών-κεφαλαίων",
  "card.filter.invert": "Αντιστροφή",
  "card.filter.invert.name": "Γραμμές που δεν ταιριάζουν",
  "card.filter.only": "Μόνο όσες ταιριάζουν",
  "card.filter.context": "Γραμμές γύρω",
  "card.filter.prev": "Προηγούμενη γραμμή που ταιριάζει",
  "card.filter.next": "Επόμενη γραμμή που ταιριάζει",
  "card.filter.clear": "Καθαρισμός",
  "card.filter.reading": "Ανάγνωση της αποθηκευμένης εξόδου",
  "card.filter.searching": "Αναζήτηση",
  "card.filter.invalid": "Δεν είναι ακόμη ολοκληρωμένη κανονική έκφραση",
  "card.filter.aside":
    "Εμφανίζεται κάθε γραμμή όσο η εύρεση του ίδιου του πλαισίου βρίσκεται σε αυτήν την εντολή.",
  "card.filter.stopped":
    "Αυτό το μοτίβο εκτελούνταν για 2 δευτερόλεπτα και διακόπηκε. Εμφανίζεται κάθε γραμμή.",
  "card.filter.failed": "Δεν ήταν δυνατή η αναζήτηση στην έξοδο: {detail}",
  "card.filter.count":
    "{n, plural, one {# γραμμή ταιριάζει} other {# γραμμές ταιριάζουν}} από {total}, {hidden} κρυμμένες",
  "card.filter.at": "Αντιστοιχία {at}:",
  "card.filter.unread":
    "{n, plural, one {Η πρώτη γραμμή δεν διαβάστηκε, οπότε δεν μετρήθηκε} other {Οι πρώτες # γραμμές δεν διαβάστηκαν, οπότε δεν μετρήθηκαν}}.",
  "card.filter.more":
    "{n, plural, one {Εμφάνιση # ακόμη γραμμής που ταιριάζει} other {Εμφάνιση # ακόμη γραμμών που ταιριάζουν}}",
  "card.filter.window":
    "Σχεδιάζονται οι γραμμές {from} έως {to} από {total}. Μεταβείτε σε αντιστοιχία για να δείτε τις υπόλοιπες.",
  "card.menu.save": "Αποθήκευση σε αρχείο…",
  "card.menu.agent": "Επισύναψη σε prompt agent",
  "card.menu.select": "Επιλογή",
  "card.menu.deselect": "Αφαίρεση από την επιλογή",
  "card.bookmarked": "Με σελιδοδείκτη",
  "card.selected": "Επιλεγμένη",
  "card.selection": "{n, plural, one {# εντολή επιλεγμένη} other {# εντολές επιλεγμένες}}",
  "card.selection.commands": "Αντιγραφή εντολών",
  "card.selection.outputs": "Αντιγραφή εξόδων",
  "card.selection.both": "Αντιγραφή και των δύο",
  "card.selection.clear": "Καθαρισμός επιλογής",
  "card.put.running":
    "Σε αυτό το πλαίσιο εκτελείται μια εντολή, οπότε δεν υπάρχει προτροπή όπου να μπει. Δεν πληκτρολογήθηκε τίποτα.",
  "card.put.noShell":
    "Αυτό το πλαίσιο δεν έχει shell που να φτάνει αυτό το παράθυρο, οπότε δεν πληκτρολογήθηκε τίποτα.",
  "card.saved": "Γράφτηκαν {bytes} byte στο {path}.",
  "app.notice.noEarlierBookmark":
    "Δεν υπάρχει προηγούμενη εντολή με σελιδοδείκτη σε αυτό το πλαίσιο. Το Ιστορικό εμφανίζει κάθε σελιδοδείκτη.",
  "app.notice.noLaterBookmark": "Δεν υπάρχει επόμενη εντολή με σελιδοδείκτη σε αυτό το πλαίσιο.",
  "card.copyFailed":
    "Η αποθηκευμένη έξοδος της {command} δεν ήταν δυνατό να διαβαστεί, οπότε δεν αντιγράφηκε τίποτα: {detail}",
  "card.fold.more": "{n, plural, one {Εμφάνιση # ακόμη γραμμής} other {Εμφάνιση # ακόμη γραμμών}}",
  "card.fold.full": "Εμφάνιση ολόκληρης της εξόδου ({size})",
  "card.fold.fewer": "Εμφάνιση λιγότερων γραμμών",
  "card.fold.showing": "Εμφανίζονται οι τελευταίες {shown} από {total} γραμμές",
  "card.fold.showingLast": "Εμφανίζονται οι τελευταίες {shown} γραμμές",
  "card.earlier":
    "{n, plural, one {Εμφάνιση # παλιότερης γραμμής} other {Εμφάνιση παλιότερων γραμμών, # πιο πάνω}}",
  "card.stored.failed":
    "Η αποθηκευμένη έξοδος δεν ήταν δυνατό να διαβαστεί, οπότε αυτό είναι ό,τι είχε η οθόνη: {detail}",
  "card.stored.aboveFailed":
    "{n, plural, one {# γραμμή} other {# γραμμές}} πιο πάνω δεν ήταν δυνατό να διαβαστούν από την αποθηκευμένη έξοδο: {detail}",
  "card.ended": "Τελείωσε, δεν αναφέρθηκε ακόμη κατάσταση",
  "card.stillRunning": "Εκτελείται ακόμη",
  "card.interrupted": "Διακόπηκε",
  "card.unknown": "Δεν αναφέρθηκε κατάσταση εξόδου",
  "card.unrecorded": "Δεν έφτασε στο παράθυρο καταγραφή αυτής της εντολής. Σχεδιάστηκε από την οθόνη.",
  "card.trimmed":
    "Οι πρώτες γραμμές της είχαν φύγει από το scrollback πριν φτιαχτεί αυτή η κάρτα. Το Ιστορικό έχει την αποθηκευμένη έξοδο.",
  "card.source.replay": "Έξοδος που επανέλαβε ο επόπτης πλαισίων",
  "card.source.restore": "Αποκαταστάθηκε από την τελευταία συνεδρία",
  "card.source.before": "Τυπώθηκε πριν από την πρώτη προτροπή",
  "card.source.unpaired": "Έξοδος που δεν ανήκει σε εντολή που κατέγραψε το Tervin",
  "card.agent.ran": "Το εκτέλεσε {agent}",
  "card.agent.someone": "Ο agent",
  "card.agent.excerpt": "Όπως το ανέφερε ο agent. Ίσως είναι ελλιπές.",
  "card.group": "Εντολές που εκτέλεσε {agent} σε αυτό το πλαίσιο, έξω από εντολή που κατέγραψε το Tervin",
  "typedCompletions.name": "Συμπληρώσεις για τη λέξη που πληκτρολογείται",
  "typedCompletions.keys": "↓ για επιλογή, esc για κλείσιμο",
  "typedCompletions.keysMarked": "↵ την πληκτρολογεί χωρίς Return, esc για κλείσιμο",
  "typedCompletions.count": "{count} συνολικά",
  "typedCompletions.quoting": "{count} ακόμη χρειάζονται εισαγωγικά",
  "describe.noPrompt":
    "Το Tervin δεν βλέπει προτροπή στο εστιασμένο πλαίσιο: ίσως ένα πρόγραμμα διαβάζει εκεί, ή το shell του δεν λέει πού είναι η προτροπή του. Το Tervin δεν πληκτρολογεί τη γραμμή εκεί. Αντιγράψτε την.",
  "describe.fullScreen":
    "Ένα πρόγραμμα πλήρους οθόνης χρησιμοποιεί το εστιασμένο πλαίσιο και θα διάβαζε τη γραμμή ως δικά του πλήκτρα, οπότε το Tervin δεν την πληκτρολογεί εκεί. Αντιγράψτε την.",
  "describe.password":
    "Το εστιασμένο πλαίσιο διαβάζει είσοδο που δεν εμφανίζει, όπως κωδικό πρόσβασης, οπότε το Tervin δεν πληκτρολογεί εκεί. Αντιγράψτε τη γραμμή.",
  "describe.taken": "Το εστιασμένο πλαίσιο δεν βρίσκεται πια σε προτροπή, οπότε δεν πληκτρολογήθηκε τίποτα.",
  "describe.copy": "Αντιγραφή",
  "describe.copied": "Η γραμμή αντιγράφηκε.",
  "describe.notCopied": "Η γραμμή δεν ήταν δυνατό να αντιγραφεί.",
  "aliasOffer.row": "είναι alias για {expansion}",
  "aliasOffer.sentence": "Το {name} είναι alias για",
  "aliasOffer.type": "Να μπει στη γραμμή",
  "aliasOffer.gone": "Η γραμμή ή το alias δεν είναι πια αυτό που εμφανίστηκε, οπότε δεν άλλαξε τίποτα.",
  "optionHelp.name": "Επιλογές σε αυτήν τη γραμμή",
  "optionHelp.source": "Με τα λόγια του {program} --help",
  "optionHelp.unsaid":
    "Το shell αυτού του πλαισίου δεν λέει τις συναρτήσεις και τα alias του, οπότε ένα που ορίστηκε εδώ με αυτό το όνομα δεν φαίνεται.",
  "optionHelp.none": "δεν βρέθηκε βοήθεια",
  "optionHelp.noneFor": "Δεν βρέθηκε βοήθεια για {options}.",
  "optionHelp.off":
    "Το Tervin διαβάζει τη βοήθεια ενός προγράμματος μόνο με ενεργό τον διακόπτη --help στις Ρυθμίσεις, Ενσωμάτωση shell.",
  "optionHelp.notRun":
    "Δεν εκτελέστηκε πρόγραμμα: το Tervin εκτελεί --help μόνο για όνομα στο PATH σας του οποίου τις επιλογές δεν συμπληρώνει το shell σας.",
  "optionHelp.rest": "Ό,τι βρίσκεται μετά από εισαγωγικό ή τελεστή δεν διαβάζεται.",
  "completionMenu.filter": "Φιλτράρισμα συμπληρώσεων",
  "completionMenu.noMatch": "Καμία από τις {count} συμπληρώσεις δεν ταιριάζει με όσα πληκτρολογήσατε εδώ.",
  "completionMenu.tab": "Ένα ακόμη Tab το αφήνει στο shell σας.",
  "card.correction": "Μήπως εννοείτε",
  "card.correction.title":
    "Το πληκτρολογεί στην προτροπή. Δεν στέλνεται Return μαζί του. Ισχύουν οι συντομεύσεις πλήκτρων του shell σας.",
  "card.correction.busy":
    "Υπάρχει ήδη κείμενο σε αυτήν την προτροπή, ή εκτελείται μια εντολή, οπότε δεν πληκτρολογήθηκε τίποτα. Καθαρίστε τη γραμμή και πατήστε το ξανά.",
  "card.evicted":
    "{n, plural, one {# παλιότερη εντολή βρίσκεται} other {# παλιότερες εντολές βρίσκονται}} στο Ιστορικό",
  "paneHead.agentCommands": "{n, plural, one {# εντολή εκτελείται} other {# εντολές εκτελούνται}}",
  "decisions.gate.enforced_allow": "Επιτράπηκε",
  "decisions.gate.enforced_deny": "Απορρίφθηκε",
  "decisions.gate.enforced_unanswered": "Αναπάντητο",
  "decisions.gate.observed": "Παρατηρήθηκε",
  "decisions.gate.ungated": "Δεν ρωτήθηκε",
  "decisions.gate.unreadable": "Μη αναγνώσιμο",
  "glyph.connected": "Συνδεδεμένο",
  "glyph.ownedHere": "Ανήκει σε αυτό το παράθυρο",
  "glyph.lost": "Χάθηκε",
  "glyph.unreachable": "Μη προσβάσιμο",
  "launchpad.title": "Launchpad",
  "launchpad.where":
    "Το Launchpad εμφανίζει τα ανοιχτά issue και pull request αυτού του repository, και κάνει ένα issue Task. Ανοίξτε το από την παλέτα ή από ένα σύνολο αλλαγών.",
  "launchpad.reading": "Ανάγνωση των ανοιχτών issue και pull request μέσω gh.",
  "launchpad.sentence":
    "Ανοιχτά στο github.com/{repo}, όπως τα διάβασε το gh. Η Δημιουργία Task διαβάζει εκείνο το issue μέσω gh και το καταχωρίζει στο Board. Δεν αλλάζει τίποτα στο GitHub και δεν ξεκινά agent.",
  "launchpad.more": "Το GitHub ίσως έχει περισσότερα από τα {n} του καθενός που διαβάζονται.",
  "launchpad.issues": "Issue",
  "launchpad.pulls": "Pull request",
  "launchpad.none": "Κανένα ανοιχτό.",
  "launchpad.take": "Δημιουργία Task",
  "launchpad.takeOne": "Δημιουργία Task από το #{n}",
  "launchpad.held": "Στο {key}",
  "launchpad.voice": "Ρωτήστε το Review Voice τι χρειάζεται την αξιολόγησή σας",
  "launchpad.voice.sentence":
    "Εκτελεί το review-voice με τη σύνδεση που κρατά το gh σας. Αναζητά σε όλο τον λογαριασμό GitHub σας pull request που σας ζητούν, σας έχουν ανατεθεί ή έχετε αξιολογήσει, και εμφανίζει όσα είναι στα repository που κατονομάζει το .review-voice/config.yaml αυτού του έργου. Εκείνο το αρχείο μπορεί επίσης να του ζητήσει να διαβάσει τις ομάδες σας, το CODEOWNERS και pull request για τα οποία δεν σας ρώτησε κανείς. Δεν ξεκινά αξιολόγηση.",
  "launchpad.voice.title": "Χρειάζονται την αξιολόγησή σας, κατά το review-voice",
  "launchpad.voice.none": "Δεν εμφανίζει κανένα.",
  "launchpad.voice.more":
    "{reached} δεν εξετάστηκαν σε αυτό το πέρασμα, {outside} αποτελέσματα αναζήτησης έξω από τα repository που εμφανίζει.",
  "launchpad.voice.cut": "Λέει ότι η αναζήτησή του ίσως είναι ελλιπής.",
  "launchpad.voice.asking": "Ερώτηση στο review-voice",
  "launchpad.took": "Το #{n} είναι το {key} στο Board.",
  "mergeQueue.title": "Ουρά merge",
  "mergeQueue.reading": "Ανάγνωση της ουράς merge.",
  "mergeQueue.unread": "Η ουρά merge δεν ήταν δυνατό να διαβαστεί: {why}",
  "mergeQueue.empty":
    "Δεν υπάρχει τίποτα στην ουρά. Η Έγκριση και merge κάνει αμέσως merge ένα Task όπου δεν προηγείται τίποτα, δεν ανήκει σε σύνολο και το branch του έχει το νεότερο commit του στόχου. Κάθε άλλο περιμένει εδώ.",
  "mergeQueue.how":
    "Τα branch γίνονται merge ένα κάθε φορά, και ένα σύνολο με μία κίνηση. Έξω από σύνολο, κάθε ένα γίνεται rebase πάνω στο προηγούμενο, γίνεται ένα commit και {checks}, και μετά γίνεται merge εκείνο το commit. Η Επιστροφή ή η Απόρριψη βγάζει ένα Task.",
  "mergeQueue.checks.none": "δεν ελέγχεται, επειδή αυτό το έργο δεν έχει ελέγχους",
  "mergeQueue.checks.one": "εκτελείται πάνω του ο 1 έλεγχος του έργου",
  "mergeQueue.checks.many": "εκτελούνται πάνω του οι {n} έλεγχοι του έργου",
  "mergeQueue.next": "Merge του επόμενου",
  "mergeQueue.first": "Επόμενο για merge στο {target}.",
  "mergeQueue.now": "Γίνεται τώρα merge στο {target}.",
  "mergeQueue.behind": "Στην ουρά πίσω από το {key}.",
  "mergeQueue.behind.paths": "Στην ουρά πίσω από το {key}. Και τα δύο αγγίζουν το {path}.",
  "mergeQueue.behind.more": "Στην ουρά πίσω από το {key}. Και τα δύο αγγίζουν το {path} και {n} ακόμη.",
  "mergeQueue.stopped.override":
    "Το Merge του επόμενου το δοκιμάζει ξανά. Η Έγκριση και merge στην ετυμηγορία το κάνει merge όπως είναι, χωρίς αυτούς τους ελέγχους, όπου το branch του έχει το νεότερο commit του στόχου.",
  "mergeQueue.stopped.candidate":
    "Το Merge του επόμενου το δοκιμάζει ξανά. Η Έγκριση και merge στην ετυμηγορία ξεκινά ξανά από το candidate του Orbit, και αυτοί οι έλεγχοι εκτελούνται ξανά.",
  "mergeQueue.breaker": "circuit-breaker, ρωτήθηκε πριν από το merge: {words}.",
  "mergeQueue.voice": "review-voice: {words}.",
  "mergeQueue.lane": "Λωρίδα Arena {lane}, την επιλέξατε εσείς. {then}",
  "mergeQueue.check": "{name}: {said}, όπως το παρατήρησε το Tervin.",
  "mergeQueue.with": "Γίνεται merge μαζί με το {key}, όλα ή κανένα.",
  "mergeQueue.waits": "Εγκρίθηκε. Περιμένει τα {keys} του συνόλου του.",
  "mergeQueue.stopped.set":
    "Το Merge του επόμενου δοκιμάζει ξανά όλο το σύνολο. Χωρίστε το σύνολο για να γίνει merge το καθένα μόνο του.",
  "mergeSet.title": "Merge μαζί",
  "mergeSet.how":
    "Επιλέξτε Task στο Review ώστε η ουρά να τα κάνει merge όλα μαζί ή κανένα. Το Tervin δεν ξέρει αν τα Task είναι ανεξάρτητα. Η Ματιά δείχνει τι βλέπει από αυτά.",
  "mergeSet.look": "Ματιά",
  "mergeSet.looking": "Εξέταση",
  "mergeSet.dependency": "Το Board καταγράφει ότι το {key} περιμένει το {on}.",
  "mergeSet.dependency.none":
    "Το Board δεν καταγράφει άμεση εξάρτηση μεταξύ τους. Μόνο Task που εισήχθησαν από το ίδιο tasks.md μπορούν να έχουν.",
  "mergeSet.shared": "Τα {keys} άλλαξαν το καθένα το {path}.",
  "mergeSet.shared.none": "Δεν φάνηκε επικάλυψη: κανένα αρχείο δεν αλλάζει από περισσότερα από ένα.",
  "mergeSet.trial":
    "Δοκιμάστηκε στο {target} στις {at}, με τα commit τους να γίνονται merge το ένα μετά το άλλο χωρίς σύγκρουση. Δεν μετακινήθηκε τίποτα.",
  "mergeSet.trial.conflict":
    "Δοκιμάστηκε στις {at}, το {key} δεν έγινε merge μετά το {after}: σύγκρουση στα {files}.",
  "mergeSet.uncommitted": "Εκτός εκείνης της δοκιμής: αλλαγές που δεν έχει κανένα commit, στα {keys}.",
  "mergeSet.then":
    "Ένα σύνολο περιμένει μέχρι να εγκριθεί κάθε Task. Τότε οι έλεγχοι του έργου εκτελούνται μία φορά, πάνω σε όλα μαζί σε νέο checkout, και γίνονται merge όλα ή κανένα.",
  "mergeSet.make": "Δημιουργία συνόλου",
  "mergeSet.break": "Χωρισμός",
  "mergeSet.approved": "{key}: εγκρίθηκε",
  "mergeSet.unapproved": "{key}: δεν έχει εγκριθεί ακόμη",
  "mergeSet.left": "{key}: δεν είναι πια στο Review",
  "mergeSet.deleted": "{key}: διαγράφηκε από το Board",
  "mergeQueue.approved":
    "Εγκρίθηκε, και είναι στην ουρά merge. Δεν έχει γίνει ακόμη merge σε τίποτα. Το πρώτο στην ουρά ξεκινά τώρα. Το Merge του επόμενου ξεκινά κάθε επόμενο. Ένα Task σε σύνολο περιμένει το υπόλοιπο σύνολό του.",
  "mergeQueue.approve.waits": "Έχει ήδη εγκριθεί: είναι στην ουρά merge πιο κάτω",
  "verdict.approve.reading": "Ανάγνωση της αλλαγής αυτού του Task",
  "verdict.approve.unread":
    "Η αλλαγή αυτού του Task δεν ήταν δυνατό να διαβαστεί εδώ, οπότε δεν υπάρχει ακόμη τίποτα προς έγκριση. {why}",
  "verdict.approve.elsewhere":
    "Το checkout αυτού του Task άλλαξε όσο το διάβαζε το Review. Ανανεώστε το Review.",
  "verdict.change.title": "Με commit στο branch αυτού του Task",
  "verdict.change.below":
    "Πιο κάτω, πρώτα όσα έκανε commit το branch του Task από τότε που απομακρύνθηκε από τον στόχο του merge, που είναι αυτό που αφορά η Έγκριση, και μετά οι αλλαγές χωρίς commit στο checkout του, που δεν τις παίρνει κανένα merge.",
  "verdict.change.none":
    "Αυτό το Task δεν έχει checkout, οπότε δεν υπάρχει δική του αλλαγή να εμφανιστεί. Ένα diff πιο κάτω είναι από άλλο σύνολο αλλαγών.",
  "verdict.on_host":
    "Η δουλειά βρίσκεται ακόμη στο {host}. Πατήστε Λήψη branch στην κάρτα του Task, διαβάστε την εδώ και μετά εγκρίνετε.",
  "verdict.gate.observed":
    "Το gate παρατηρήθηκε, δεν εγκρίθηκε. Το Tervin είδε κάτι που έκανε ο agent αυτού του Task και δεν μπορούσε να το σταματήσει.",
  "diagnostics.daemon": "Daemon",
  "diagnostics.daemon.connected":
    "Ο daemon στο {socket} κρατά τα πλαίσια αυτού του παραθύρου, οπότε επιβιώνουν από μια επανεκκίνηση του παραθύρου.",
  "diagnostics.daemon.window": "Αυτό το παράθυρο κρατά τα δικά του πλαίσια: {reason}",
  "diagnostics.daemon.lost":
    "Αυτό το παράθυρο δεν φτάνει τον daemon: {reason}. Δεν ξέρει αν οι διεργασίες σε εκείνα τα πλαίσια εκτελούνται ακόμη.",
  "diagnostics.daemon.asking": "Ερώτηση στον daemon στο {socket} για τα πλαίσιά του.",
  "diagnostics.daemon.unreachable": "Ο daemon στο {socket} δεν απάντησε σε αυτό το παράθυρο: {reason}",
  "diagnostics.daemon.notAttached":
    "{n, plural, one {# πλαίσιο είναι} other {# πλαίσια είναι}} ζωντανά στον daemon και δεν είναι συνδεδεμένα σε αυτό το παράθυρο.",
  "diagnostics.renderer": "Renderer",
  "diagnostics.renderer.none": "Κανένα πλαίσιο δεν σχεδιάζει ακόμη.",
  "diagnostics.renderer.fellBack": "Έγινε αλλαγή σε {to} αφού μια εκτέλεση σταμάτησε να αποκρίνεται.",
  "diagnostics.renderer.idle": "Αδρανές, δεν υπάρχει τίποτα να μετρηθεί.",
  "diagnostics.renderer.frames":
    "{n, plural, one {# καρέ} other {# καρέ}} στο τελευταίο δευτερόλεπτο, {late} αργά.",
  "diagnostics.renderer.panes": "{n, plural, one {# πλαίσιο} other {# πλαίσια}} σε αυτό το παράθυρο.",
  "diagnostics.daemon.pending":
    "Το περιβάλλον δεν έχει απαντήσει ακόμη, οπότε δεν λέγεται τίποτα για το ποιος κρατά τα πλαίσια.",
  "diagnostics.index": "Ευρετήριο αρχείων",
  "diagnostics.index.held":
    "{files, plural, one {# αρχείο} other {# αρχεία}} και {directories, plural, one {# κατάλογος} other {# κατάλογοι}} κάτω από το {root}, διασχίστηκαν σε {ms} ms.",
  "diagnostics.index.truncated":
    "Η διάσχιση σταμάτησε στο όριό της, οπότε τα αρχεία πέρα από αυτό δεν είναι στο ευρετήριο.",
  "diagnostics.index.reading": "Ανάγνωση του ευρετηρίου αρχείων…",
  "diagnostics.index.unread": "Το ευρετήριο αρχείων δεν ήταν δυνατό να διαβαστεί: {detail}",
  "diagnostics.index.rebuild": "Ξαναχτίσιμο ευρετηρίου",
  "diagnostics.index.rebuilding": "Νέα διάσχιση του έργου…",
  "diagnostics.tools": "Εκδόσεις εργαλείων",
  "diagnostics.tools.reading": "Ερώτηση στο login shell…",
  "diagnostics.tools.unread": "Οι εκδόσεις δεν ήταν δυνατό να διαβαστούν: {detail}",
  "diagnostics.tasks": "Εργασίες στο παρασκήνιο",
  "diagnostics.tasks.running": "{n} εκτελούνται",
  "diagnostics.tasks.none": "Δεν έχει εκτελεστεί τίποτα στο παρασκήνιο σε αυτήν τη συνεδρία.",
  "diagnostics.search": "Αναζήτηση στο έργο",
  "diagnostics.search.line":
    "Αναζητήστε τις λέξεις στα αρχεία αυτού του έργου. Όταν είναι ενεργή, το Tervin διαβάζει τα αρχεία κειμένου του έργου σε ένα ευρετήριο σε αυτόν τον υπολογιστή. Όταν είναι ανενεργή, δεν διαβάζει κανένα και ξεχνά όσα διάβασε. Το κείμενό του φεύγει από αυτόν τον υπολογιστή μόνο προς έναν embedder που επιλέγετε πιο κάτω για αυτό το έργο, και προς έναν εκτός αυτού του υπολογιστή μόνο αφού δείτε τους φακέλους που θα του σταλούν.",
  "diagnostics.search.switch": "Αναζήτηση στο {project}",
  "diagnostics.search.on": "Ενεργή",
  "diagnostics.search.off": "Ανενεργή",
  "diagnostics.search.reading": "Ανάγνωση του αν η αναζήτηση είναι ενεργή…",
  "diagnostics.search.unread": "Το ευρετήριο αναζήτησης δεν ήταν δυνατό να διαβαστεί: {detail}",
  "diagnostics.search.never": "Δεν έχει ευρετηριαστεί ακόμη.",
  "diagnostics.search.indexed":
    "{files, plural, one {# αρχείο} other {# αρχεία}}, {chunks, plural, one {# απόσπασμα} other {# αποσπάσματα}}, {skipped} παραλείφθηκαν ως δυαδικά ή πολύ μεγάλα. Διαβάστηκαν {when}.",
  "diagnostics.search.truncated":
    "Η διάσχιση σταμάτησε στο όριο μεγέθους ή βάθους της, οπότε μέρος του έργου δεν είναι στο ευρετήριο.",
  "diagnostics.search.running": "Ανάγνωση των αρχείων του έργου…",
  "diagnostics.search.reindex": "Νέα ευρετηρίαση",
  "diagnostics.search.query": "Λέξεις προς εύρεση σε αυτό το έργο",
  "diagnostics.search.find": "Αναζήτηση",
  "diagnostics.search.none": "Δεν ταιριάζει τίποτα στο ευρετήριο.",
  "diagnostics.search.lines": "{path}:{start}–{end}",
  "diagnostics.search.transcripts": "Ανάγνωση των agent Thread του {project} σε αυτήν την αναζήτηση",
  "diagnostics.search.transcripts.hint":
    "Prompt, απαντήσεις και οι εντολές που εκτέλεσαν, μόνο σε αυτό το παράθυρο: το tervin mcp δεν παρέχει ποτέ καταγραφή συνομιλίας, και καμία δεν στέλνεται σε embedder.",
  "diagnostics.search.embedder.answered": "{model} στο {host}, απάντησε {when}",
  "diagnostics.search.embedder.chosen": "{model} στο {host}",
  "diagnostics.search.embedder.local":
    "Σε αυτόν τον υπολογιστή: το κείμενο του έργου μένει σε αυτόν τον υπολογιστή.",
  "diagnostics.search.embedder.remote":
    "Απομακρυσμένος: στάλθηκε το κείμενο των {folders}, στο οποίο είπατε ναι.",
  "diagnostics.search.embedder.address": "Διεύθυνση embedder",
  "diagnostics.search.embedder.model": "Μοντέλο embedding",
  "diagnostics.search.embedder.key": "Μεταβλητή κλειδιού (προαιρετική)",
  "diagnostics.search.embedder.useLocal": "Χρήση σε αυτόν τον υπολογιστή",
  "diagnostics.search.embedder.useRemote": "Χρήση ως απομακρυσμένου embedder…",
  "diagnostics.search.embedder.stop": "Διακοπή της χρήσης του",
  "diagnostics.search.consent.title": "Να σταλεί το κείμενο αυτού του έργου στο {host};",
  "diagnostics.search.consent.body":
    "Το Tervin θα στείλει στο {host} το κείμενο κάθε αρχείου που έχει ευρετηριαστεί σε αυτό το έργο, στους φακέλους πιο κάτω, και τις λέξεις κάθε αναζήτησης. Ένας φάκελος που προστίθεται αργότερα δεν στέλνεται μέχρι να πείτε ναι εδώ.",
  "diagnostics.search.consent.root": "Αρχεία στη ρίζα του έργου",
  "diagnostics.search.consent.none":
    "Δεν έχει ευρετηριαστεί ακόμη τίποτα, οπότε δεν υπάρχουν φάκελοι προς εμφάνιση. Κάντε πρώτα νέα ευρετηρίαση.",
  "diagnostics.search.consent.cancel": "Ακύρωση",
  "diagnostics.search.consent.send": "Αποστολή αυτών των φακέλων",
  "diagnostics.search.mode.fused": "Με λέξεις και νόημα, συνδυασμένα.",
  "diagnostics.search.mode.fts": "Με λέξεις.",
  "diagnostics.search.mode.ftsWhy": "Με λέξεις: {reason}",
  "diagnostics.requests": "Αιτήματα",
  "diagnostics.requests.line":
    "Όσα έστειλε το ίδιο το Tervin έξω από αυτόν τον Mac από τότε που άνοιξε. Κρατούνται μόνο στη μνήμη και χάνονται όταν τερματίζεται το Tervin. Τα μεγέθη είναι μόνο του σώματος, όχι των κεφαλίδων ή της κρυπτογράφησης, και όσα στάλθηκαν μετρούνται μόλις αρχίσει μια απάντηση. Ένα αίτημα που ένας διακομιστής ανακατευθύνει στον ίδιο host είναι μία γραμμή.",
  "diagnostics.requests.unseen":
    "Δεν είναι σε αυτήν τη λίστα: όσα στέλνουν από μόνοι τους οι agent, τα shell και τα προγράμματα που ρωτά το Tervin, οι αναζητήσεις ονομάτων, οι σύνδεσμοι που ανοίγετε στο πρόγραμμα περιήγησης και μια εντολή tervin που πληκτρολογείται σε terminal. Όσα μένουν σε αυτόν τον Mac παραλείπονται.",
  "diagnostics.requests.filter": "Εμφάνιση αιτημάτων για",
  "diagnostics.requests.all": "Όλα",
  "diagnostics.requests.refresh": "Ανανέωση",
  "diagnostics.requests.copy": "Αντιγραφή",
  "diagnostics.requests.copied": "{n, plural, one {Αντιγράφηκε # αίτημα.} other {Αντιγράφηκαν # αιτήματα.}}",
  "diagnostics.requests.reading": "Ανάγνωση των αιτημάτων…",
  "diagnostics.requests.unread": "Τα αιτήματα δεν ήταν δυνατό να διαβαστούν: {detail}",
  "diagnostics.requests.none": "Το Tervin δεν έστειλε τίποτα έξω από αυτόν τον Mac από τότε που άνοιξε.",
  "diagnostics.requests.table": "Αιτήματα, τα νεότερα πρώτα",
  "diagnostics.requests.when": "Πότε",
  "diagnostics.requests.what": "Σκοπός",
  "diagnostics.requests.where": "Προς",
  "diagnostics.requests.ended": "Πώς τελείωσε",
  "diagnostics.requests.sent": "Byte που στάλθηκαν",
  "diagnostics.requests.received": "Byte που διαβάστηκαν",
  "diagnostics.requests.asked": "ζητήθηκε από {name} να φτάσει στο {to}",
  "diagnostics.requests.askedUnknown":
    "ζητήθηκε από {name}. Το Tervin δεν ξέρει ποιον host έφτασε, αν έφτασε κάποιον",
  "diagnostics.requests.page": "{to}, για τη σελίδα",
  "diagnostics.requests.proxied": "{to}, ή ο proxy που έχει οριστεί στο περιβάλλον του Tervin",
  "diagnostics.requests.unread.address": "μια διεύθυνση που το Tervin δεν μπορούσε να διαβάσει",
  "diagnostics.requests.notCounted": "δεν μετρήθηκαν",
  "diagnostics.requests.ended.open": "αναμένει απάντηση",
  "diagnostics.requests.ended.answered": "απαντήθηκε",
  "diagnostics.requests.ended.noConnection": "χωρίς σύνδεση",
  "diagnostics.requests.ended.notStarted": "δεν ξεκίνησε",
  "diagnostics.requests.ended.timedOut": "χωρίς έγκαιρη απάντηση",
  "diagnostics.requests.ended.failed": "τελείωσε χωρίς απάντηση",
  "diagnostics.requests.ended.cutOff": "η απάντηση σταμάτησε στη μέση",
  "diagnostics.requests.ended.stopped": "διακόπηκε",
  "diagnostics.requests.ended.asked": "δεν το είδε το Tervin",
  "diagnostics.requests.more":
    "Τα νεότερα {shown} από {n}. Επιλέξτε ένα είδος για να δείτε όλα τα αιτήματά του.",
  "diagnostics.requests.gone":
    "{label}: {n, plural, one {# παλιότερο αίτημα δεν εμφανίζεται πια} other {# παλιότερα αιτήματα δεν εμφανίζονται πια}}. Το Tervin κρατά τα νεότερα {kept} κάθε είδους.",
  "diagnostics.knowledge": "Σημειώσεις έργου",
  "diagnostics.knowledge.line":
    "Όσα πρέπει να ξέρουν οι agent για αυτό το έργο. Οι εγκεκριμένες σημειώσεις γράφονται στο {path}, και ένα Task που εκκινείτε ξεκινά με αυτό το αρχείο. Κανένας agent δεν βλέπει σημείωση που δεν έχετε εγκρίνει, εκτός αν ένας agent που μπορεί να γράφει τα αρχεία του ίδιου του Tervin την εγκρίνει εκεί: ένας που εκτελείται ως εσείς εκτός container, ή σε ένα στο οποίο δώσατε mount του φακέλου δεδομένων του Tervin.",
  "diagnostics.knowledge.reading": "Ανάγνωση των σημειώσεων για αυτό το έργο…",
  "diagnostics.knowledge.unread": "Οι σημειώσεις δεν ήταν δυνατό να διαβαστούν: {detail}",
  "diagnostics.knowledge.written": "Γράφτηκε το {path}.",
  "diagnostics.knowledge.proposed": "Προτεινόμενες",
  "diagnostics.knowledge.approved": "Εγκεκριμένες",
  "diagnostics.knowledge.refused": "{n, plural, one {# απορριφθείσα} other {# απορριφθείσες}}",
  "diagnostics.knowledge.reason": "Απορρίφθηκε: {reason}",
  "diagnostics.knowledge.byYou": "Γραμμένη από εσάς",
  "diagnostics.knowledge.byProgram":
    "Προτάθηκε από πρόγραμμα που αυτοαποκαλείται {name}, ένα όνομα που το Tervin δεν μπορεί να ελέγξει",
  "diagnostics.knowledge.approve": "Έγκριση",
  "diagnostics.knowledge.refuse": "Απόρριψη",
  "diagnostics.knowledge.takeBack": "Ανάκληση",
  "diagnostics.knowledge.why": "Γιατί",
  "diagnostics.knowledge.keep": "Ακύρωση",
  "diagnostics.knowledge.draft": "Σημείωση για τους agent σε αυτό το έργο",
  "diagnostics.knowledge.add": "Προσθήκη σημείωσης",
  "diagnostics.knowledge.promote": "Προαγωγή σε skill",
  "diagnostics.knowledge.skillName": "Όνομα φακέλου skill, a-z, 0-9 και παύλες",
  "graph.preview.open": "Άνοιγμα του γραφήματος",
  "graph.views.label": "Τι δείχνει το Graph",
  "graph.views.agents": "Agent",
  "graph.views.code": "Κώδικας",
  "graph.code.sources": "Από πού μπορεί να διαβαστεί ένας χάρτης",
  "graph.code.cargo.read": "Ανάγνωση του Cargo workspace",
  "graph.code.cargo.show": "Εμφάνιση του Cargo workspace",
  "graph.code.cargo.name": "Cargo workspace",
  "graph.code.cargo.does":
    "Εκτελεί cargo metadata --no-deps --offline με το cargo που επιλέγει το περιβάλλον σας, από τον αρχικό σας κατάλογο. Τίποτα σε αυτό το repository δεν επιλέγει το πρόγραμμα.",
  "graph.code.node.read": "Ανάγνωση του package.json workspace",
  "graph.code.node.show": "Εμφάνιση του package.json workspace",
  "graph.code.node.name": "package.json workspace",
  "graph.code.node.does":
    "Διαβάζει τα package.json, pnpm-workspace.yaml και tsconfig.json ως δεδομένα. Δεν εκτελεί τίποτα.",
  "graph.code.graph_file.read": "Ανάγνωση του graphify-out/graph.json",
  "graph.code.graph_file.show": "Εμφάνιση του graphify-out/graph.json",
  "graph.code.graph_file.name": "graphify-out/graph.json",
  "graph.code.graph_file.does":
    "Διαβάζει ένα γράφημα που έγραψε το graphify, ως δεδομένα. Το graphify δεν εκτελείται.",
  "graph.code.proofmesh.read": "Ανάγνωση του στιγμιότυπου του Proofmesh",
  "graph.code.proofmesh.show": "Εμφάνιση του στιγμιότυπου του Proofmesh",
  "graph.code.proofmesh.name": "Στιγμιότυπο Proofmesh",
  "graph.code.proofmesh.does":
    "Εκτελεί proofmesh export με το proofmesh αυτού του Mac σε έναν προσωρινό κατάλογο, διαβάζει τις εισαγωγές μεταξύ αρχείων που επέλυσε και αφαιρεί τον κατάλογο. Χρειάζεται το έργο να έχει ευρετηριαστεί με proofmesh index.",
  "graph.code.reading": "Ανάγνωση. Δεν σχεδιάζεται τίποτα μέχρι να απαντήσει.",
  "graph.code.drawn": "Σχεδιάστηκε πιο κάτω.",
  "graph.code.listing": "Εξέταση της ρίζας αυτού του έργου.",
  "graph.code.unlisted": "Η ρίζα αυτού του έργου δεν ήταν δυνατό να καταγραφεί: {detail}",
  "graph.code.readBy": "{name}, διαβάστηκε {time} από {program}",
  "graph.code.readFrom": "{name}, διαβάστηκε {time} από το {file}",
  "graph.code.notDrawn": "{n} {what}, δεν σχεδιάζονται",
  "graph.code.outside": "Κατονομάζονται έξω από αυτό το έργο και δεν ανοίχτηκαν: {paths}",
  "graph.code.external":
    "{n, plural, one {# εξάρτηση δεν σχεδιάζεται} other {# εξαρτήσεις δεν σχεδιάζονται}}",
  "graph.code.trail": "Πού βρίσκεστε στον χάρτη",
  "graph.code.up": "Πάνω στο {name}",
  "graph.code.ignored": "αγνοείται από το git",
  "graph.code.listingLevel": "Καταγραφή του {name}.",
  "graph.code.unlistedLevel": "Το {name} δεν ήταν δυνατό να καταγραφεί: {detail}",
  "graph.code.emptyLevel": "Δεν υπάρχει τίποτα σε αυτόν τον κατάλογο.",
  "graph.code.imports": "{n, plural, one {# σύνδεσμος εισαγωγής} other {# σύνδεσμοι εισαγωγής}}",
  "graph.code.others": "Μεταξύ αυτών, δεν σχεδιάζονται: {list}.",
  "graph.code.graphify": "graphify {version}",
  "graph.code.graphifyUnversioned": "graphify, η έκδοση δεν καταγράφηκε",
  "graph.code.builtAt": "χτίστηκε στο {commit}",
  "graph.code.builtAtHead": "χτίστηκε στο HEAD",
  "graph.code.builtUnrecorded": "χτίστηκε σε commit που δεν κατέγραψε",
  "graph.code.written": "γράφτηκε {when}",
  "graph.code.head": "Το HEAD είναι {sha}",
  "graph.code.headUnobserved": "Το HEAD δεν παρατηρήθηκε σε αυτό το παράθυρο",
  "graph.code.noModuleEdges":
    "Ούτε το Cargo ούτε το package.json ξέρουν ποιο module χρησιμοποιεί ποιο. Οι ακμές μεταξύ module προέρχονται από ένα αρχείο γραφήματος που έγραψε άλλο εργαλείο.",
  "graph.code.overlay.label": "Thread σε αυτόν τον χάρτη",
  "graph.code.overlay.node":
    "{name}, {n, plural, one {# Thread} other {# Thread}}. Κάθε αρχείο τοποθετείται με τη διαδρομή που χρησιμοποίησε ο agent.",
  "graph.code.overlay.thread": "{title} ({runtime}): {did}",
  "graph.code.overlay.count": "{verb} {n, plural, one {# αρχείο} other {# αρχεία}}",
  "graph.code.overlay.file": "{verb} {path} στις {time}",
  "graph.code.verb.read": "διάβασε",
  "graph.code.verb.asked": "ζήτησε να διαβάσει",
  "graph.code.verb.proposed": "πρότεινε αλλαγή σε",
  "graph.code.verb.changed": "άλλαξε",
  "graph.code.overlay.outside":
    "{n, plural, one {# αρχείο} other {# αρχεία}} έξω από αυτόν τον χάρτη, τοποθετημένα με τη διαδρομή που χρησιμοποίησε ο agent.",
  "graph.code.overlay.offLevel":
    "{n, plural, one {# αρχείο} other {# αρχεία}} σε αυτό το έργο σε κανέναν κόμβο αυτού του επιπέδου.",
  "graph.code.overlay.unplaced":
    "Το {title} δεν έχει καταγεγραμμένη τοποθέτηση, οπότε ένα αρχείο σε δικό του checkout δεν τοποθετείται σε αυτόν τον χάρτη.",
  "graph.code.overlay.notIncluded":
    "Το {title} δεν περιλαμβάνεται: αυτό το παράθυρο δεν κρατά τα συμβάντα του.",
  "graph.code.overlay.cut":
    "{title}: φορτώθηκαν μόνο οι νεότερες αναγνώσεις του, οπότε όσα διάβασε πρώτα δεν είναι σε αυτόν τον χάρτη.",
  "graph.view.label": "Προβολή γραφήματος",
  "graph.view.trace": "Ίχνος",
  "graph.view.trace.tip": "Μία στήλη ανά Thread, με τη σειρά που συνέβησαν τα πράγματα μέσα του",
  "graph.view.threads": "Thread",
  "graph.view.threads.tip": "Ένας κύκλος ανά Thread, σε πλαίσιο κατά το Task από το οποίο εκκινήθηκε",
  "graph.view.roles": "Ρόλοι",
  "graph.view.roles.tip": "Ένας κύκλος ανά αποθηκευμένο ρόλο, με τα Thread που εκκινήθηκαν με αυτόν",
  "graph.reset": "Επαναφορά προβολής",
  "graph.reset.from": "Επαναφορά προβολής, από {zoom}%",
  "graph.inspector.label": "Επιθεωρητής",
  "graph.inspector.close": "Κλείσιμο του επιθεωρητή",
  "graph.inspector.open": "Άνοιγμα",
  "graph.inspector.terminal": "Άνοιγμα στο Terminal",
  "graph.inspector.trail": "Πλήρης διαδρομή",
  "graph.follow": "Παρακολούθηση του {name} σε όλα τα πλαίσια",
  "graph.follow.back": "Graph",
  "graph.replay.toast":
    "Αναπαραγωγή από το καταγεγραμμένο ίχνος. Δεν καλείται μοντέλο και δεν γράφεται αρχείο.",
  "graph.inspector.runtime": "Runtime",
  "graph.inspector.state": "Κατάσταση",
  "graph.inspector.role": "Ρόλος",
  "graph.inspector.role.none": "Δεν έχει καταγραφεί ρόλος",
  "graph.inspector.task": "Task",
  "graph.inspector.task.none": "Κανένα σφραγισμένο Run δεν κατονομάζει Task",
  "graph.inspector.unreported": "δεν αναφέρεται από αυτό το runtime",
  "graph.inspector.finish": "Αιτία τερματισμού",
  "graph.inspector.finish.running": "εκτελείται ακόμη",
  "graph.inspector.ledger": "Καθολικό",
  "graph.inspector.ledger.pending": "εκκρεμεί",
  "graph.inspector.command": "Εντολή",
  "graph.inspector.result": "Αποτέλεσμα",
  "graph.inspector.exit": "Κωδικός εξόδου",
  "graph.inspector.subagent": "Subagent",
  "graph.inspector.tokens": "Token",
  "graph.inspector.tokens.in": "{n} εισόδου",
  "graph.inspector.tokens.out": "{n} εξόδου",
  "graph.inspector.tokens.totals": "{totals}, ο τελευταίος γύρος πριν από {ago}",
  "graph.inspector.elapsed": "Χρόνος που πέρασε",
  "graph.inspector.cost": "Κόστος",
  "graph.inspector.cost.usd": "${usd}",
  "graph.caption.progress": "σε εξέλιξη",
  "graph.track.cut":
    "{title}: φορτώθηκαν μόνο οι νεότερες κλήσεις εργαλείων του. Οι παλιότερες δεν είναι σε αυτό το γράφημα",
  "graph.meter": "{tokens} token στον τελευταίο γύρο, πριν από {ago}",
  "graph.meter.undated": "{tokens} token στον τελευταίο γύρο",
  "graph.meter.none": "δεν αναφέρθηκαν token",
  "graph.inspector.handoffs": "Handoff",
  "graph.inspector.handoffs.none": "δεν καταγράφηκε κανένα",
  "graph.inspector.handoffs.packet": "ξεκίνησε από πακέτο που έχτισε το Tervin",
  "graph.gate.refused": "αρνήθηκε",
  "graph.gate.allowed": "επιτράπηκε",
  "graph.gate.observed": "παρατηρήθηκε",
  "graph.gate.open": "ανοιχτή απόφαση",
  "graph.gate.unanswered": "δεν καταγράφηκε ετυμηγορία",
  "graph.tool.held": "σας περιμένει",
  "graph.inspector.action": "Ενέργεια",
  "graph.inspector.verdict": "Ετυμηγορία",
  "graph.inspector.authority": "Αποφασίστηκε από",
  "graph.inspector.answered": "Απαντήθηκε σε",
  "graph.inspector.deadline": "Προθεσμία",
  "graph.inspector.flag": "Σήμανση",
  "graph.inspector.agents": "Agent",
  "graph.inspector.mode": "Προεπιλεγμένη λειτουργία",
  "graph.inspector.filter": "Φιλτράρισμα agent κατά ρόλο",
  "graph.flag.stalled": "Ο {name} δεν έχει παραγάγει έξοδο για {for}. Δεν απέτυχε τίποτα.",
  "graph.flag.stalled.tool":
    "Ο {name} δεν έχει παραγάγει έξοδο για {for}. Δεν απέτυχε τίποτα. Περιμένει ένα εργαλείο που δεν περιμένει τίποτα.",
  "graph.flag.bottleneck":
    "Το {tag} είναι ανοιχτό για {for}, {n} φορές τη μεγαλύτερη κλήση που ολοκληρώθηκε.",
  "graph.flag.bottleneck.only":
    "Το {tag} είναι ανοιχτό για {for}, και καμία κλήση σε αυτό το Thread δεν έχει ολοκληρωθεί για σύγκριση.",
  "graph.flag.waiting":
    "Ο {role} έχει ανοιχτή απόφαση. Η δουλειά πίσω από αυτόν τον ρόλο δεν προχωρά μέχρι να απαντήσετε.",
  "graph.role.agents": "{n, plural, one {# agent} other {# agent}}",
  "graph.role.waiting": "{n} σε αναμονή",
  "graph.role.handoffs": "{n, plural, one {# handoff} other {# handoff}}",
  "graph.meter.roles": "{tokens} token στον τελευταίο γύρο, αναφέρουν {k} από {m}",
  "graph.alerts.label": "Σημάνσεις",
  "graph.alerts.trace":
    "{n, plural, one {# κόμβος χρειάζεται μια ματιά} other {# κόμβοι χρειάζονται μια ματιά}}",
  "graph.alerts.threads":
    "{n, plural, one {# Thread χρειάζεται μια ματιά} other {# Thread χρειάζονται μια ματιά}}",
  "graph.alerts.roles":
    "{n, plural, one {# ρόλος χρειάζεται μια ματιά} other {# ρόλοι χρειάζονται μια ματιά}}",
  "graph.filter.trace": "Μόνο με σήμανση",
  "graph.filter.trace.on": "Εμφάνιση {n} με σήμανση",
  "graph.filter.trace.tip": "Ξεθώριασμα κάθε κόμβου που δεν έχει σημάνει το Tervin",
  "graph.filter.waiting": "Μόνο σε αναμονή",
  "graph.filter.waiting.on": "Εμφάνιση όσων περιμένουν",
  "graph.filter.threads.tip": "Ξεθώριασμα κάθε Thread που δεν σας περιμένει",
  "graph.filter.roles.tip": "Ξεθώριασμα κάθε ρόλου όπου δεν σας περιμένει τίποτα",
  "graph.legend.label": "Ρόλοι",
  "graph.note.trace": "Μια στήλη ανά Thread, με τη σειρά που συνέβησαν τα πράγματα μέσα του.",
  "graph.note.threads":
    "Ένα πλαίσιο είναι ένα Spec, και μια γραμμή είναι ένα handoff που κατέγραψε το Tervin.",
  "graph.note.roles": "Μια γραμμή μετρά τα handoff που καταγράφηκαν μεταξύ των Thread δύο ρόλων.",
  "graph.inspector.request": "Αίτημα, {verdict}",
  "graph.readout.live": "ζωντανά, {span} ως τώρα",
  "graph.readout.at": "{at} από {span}",
  "graph.track.gap":
    "Καταγράφεται από τις {time}. Τα προηγούμενα συμβάντα δεν κρατήθηκαν από αυτό το παράθυρο",
  "agents.role.on": "Εμφάνιση των Thread που εκκινήθηκαν ως {name}",
  "agents.role.clear": "Εμφάνιση κάθε Thread",
  "usage.note":
    "Οι εκτιμήσεις χρησιμοποιούν τις τιμές σύντομου context. Τα μεγαλύτερα αιτήματα ίσως κοστίζουν περισσότερο.",
  "usage.agents": "Agent σε αυτό το παράθυρο",
  "usage.agents.about":
    "Κάθε Thread δείχνει τα νεότερα ποσά token και κόστους που κρατά, με την ώρα κάθε αναφοράς. Όταν το runtime δεν αναφέρει χρήματα, μπορεί να εκτιμηθεί το πλήρες τρέχον σύνολο για ένα μοντέλο της λίστας. Ένα Thread από προηγούμενη εκκίνηση μετριέται μόλις ανοίξει το χρονολόγιό του.",
  "usage.column.agent": "Agent",
  "usage.column.reports": "Αναφορές",
  "usage.column.tokens": "Token",
  "usage.column.cost": "Κόστος",
  "usage.cell.noTokens": "δεν αναφέρθηκαν token",
  "usage.cell.noCost": "δεν αναφέρθηκε κόστος",
  "usage.cell.estimated": "{usd} εκτίμηση με τιμές της {date}",
  "usage.reports": "{n, plural, one {# αναφορά} other {# αναφορές}}",
  "usage.reports.newest": "η νεότερη {at}",
  "usage.at": "στις {time}",
  "usage.at.untimed": "σε ώρα που δεν διαβάστηκε",
  "usage.cost.none": "Κανένας agent σε αυτό το παράθυρο δεν έχει αναφέρει κόστος.",
  "usage.cost.some":
    "{usd} αναφέρθηκαν από {priced} από {agents, plural, one {# agent} other {# agent}} σε αυτό το παράθυρο.",
  "usage.cost.all":
    "{usd} αναφέρθηκαν από {agents, plural, one {τον έναν agent} other {όλους τους # agent}} σε αυτό το παράθυρο.",
  "usage.work": "Ανά Task, branch και pull request",
  "usage.work.about":
    "Όσα ανέφεραν οι agent σε αυτό το έργο, από το ιστορικό agent που κρατείται σε αυτόν τον Mac. Μια συνομιλία μετριέται μία φορά όσες φορές κι αν συνεχίστηκε: ένα τρέχον σύνολο με τη μεγαλύτερη αναφορά του, και αθροίζονται μόνο οι αναφορές ενός γύρου. Pull request είναι αυτό που ανέφερε τελευταίο το GitHub για το branch ενός Task, και παραλείπεται όπου το Task έτρεξε σε περισσότερα από ένα.",
  "usage.work.reading": "Ανάγνωση όσων ανέφεραν οι agent…",
  "usage.work.unread": "Όσα ανέφεραν οι agent δεν ήταν δυνατό να διαβαστούν: {problem}",
  "usage.work.none":
    "Καμία συνομιλία στο ιστορικό που κρατείται σε αυτόν τον Mac δεν μπόρεσε να μετρηθεί για αυτό το έργο.",
  "usage.work.tasks": "Task",
  "usage.work.branches": "Branch",
  "usage.work.pullRequests": "Pull request",
  "usage.work.conversations": "Συνομιλίες",
  "usage.work.notLinked": "Χωρίς σύνδεση",
  "usage.work.more": "{titles} και {n} ακόμη",
  "usage.work.all": "αναφέρθηκε από {n, plural, one {τον agent} other {όλες τις # συνομιλίες}}",
  "usage.work.some": "ελλιπές: αναφέρθηκαν {reported} από {n} συνομιλίες",
  "usage.work.partial":
    "ελλιπές: {partial, plural, one {# συνομιλία μπορεί να χρησιμοποίησε} other {# συνομιλίες μπορεί να χρησιμοποίησαν}} περισσότερα από όσα αναφέρθηκαν",
  "usage.work.somePartial":
    "ελλιπές: αναφέρθηκαν {reported} από {n} συνομιλίες, και {partial} από αυτές μπορεί να χρησιμοποίησαν περισσότερα",
  "usage.work.unplaced":
    "{n, plural, one {# Thread δεν μετριέται εδώ, επειδή το έργο του δεν καταγράφηκε} other {# Thread δεν μετριούνται εδώ, επειδή το έργο τους δεν καταγράφηκε}}.",
  "usage.work.shared":
    "{n, plural, one {# συνομιλία εκτελέστηκε επίσης έξω από αυτό το έργο, ή εκεί όπου το έργο δεν καταγράφηκε, και δεν μετριέται εδώ} other {# συνομιλίες εκτελέστηκαν επίσης έξω από αυτό το έργο, ή εκεί όπου το έργο δεν καταγράφηκε, και δεν μετριούνται εδώ}}: όσα αναφέρθηκαν δεν μπορούν να χωριστούν.",
  "usage.work.forked":
    "{n, plural, one {# συνομιλία που μετριέται εδώ διακλαδώθηκε, μεταφέρθηκε σε νέα συνεδρία ή συνέχισε από Thread που δεν είναι πια στο ιστορικό} other {# συνομιλίες που μετριούνται εδώ διακλαδώθηκαν, μεταφέρθηκαν σε νέα συνεδρία ή συνέχισαν από Thread που δεν είναι πια στο ιστορικό}}. Δεν είναι γνωστό αν το μεταγενέστερο τρέχον σύνολο περιλαμβάνει το προηγούμενο, οπότε τα δύο δεν αθροίζονται: μετριέται μόνο το μεγαλύτερο, και το ποσό σημειώνεται ελλιπές.",
  "usage.work.unreadable":
    "{n, plural, one {# αποθηκευμένο Thread} other {# αποθηκευμένα Thread}} δεν ήταν δυνατό να διαβαστούν.",
  "usage.work.unreadableLinks":
    "{n, plural, one {# εγγραφή Task ή pull request} other {# εγγραφές Task ή pull request}} δεν ήταν δυνατό να διαβαστούν, οπότε δεν συνδέεται τίποτα με {n, plural, one {αυτήν} other {αυτές}} εδώ.",
  "usage.gates": "Αποτελέσματα gate",
  "usage.gates.all":
    "{n, plural, one {Το ένα run} other {Και τα # run}} στο καθολικό αυτού του υπολογιστή, κατά το τι στάθηκε ανάμεσα σε καθένα και την εκτέλεσή του.",
  "usage.gates.newest":
    "Τα νεότερα {n} run στο καθολικό αυτού του υπολογιστή, κατά το τι στάθηκε ανάμεσα σε καθένα και την εκτέλεσή του. Τυχόν παλιότερα run είναι στο Ιστορικό.",
  "usage.gates.count": "{count} από {n}",
  "usage.gates.unknown":
    "Μια λέξη gate που δεν ξέρει αυτή η έκδοση μετριέται ως μη αναγνώσιμη, ποτέ ως ένα από τα gate πιο πάνω.",
  "usage.gates.reading": "Ανάγνωση του καθολικού…",
  "usage.board": "Στο board αυτού του έργου",
  "usage.board.about":
    "Οι τελευταίες 30 τοπικές ημέρες, μαζί με τη σημερινή ως τώρα. Μια γραμμή που δεν καταγράφει έργο μετριέται χωριστά, όποτε κι αν γράφτηκε, επειδή δεν μπορεί να τοποθετηθεί σε κανένα.",
  "usage.board.reading": "Ανάγνωση του board…",
  "usage.board.unread": "Το board δεν ήταν δυνατό να διαβαστεί: {problem}",
  "usage.verdicts": "Αποτελέσματα ετυμηγοριών",
  "usage.verdicts.total":
    "{n, plural, one {# ετυμηγορία καταγράφηκε} other {# ετυμηγορίες καταγράφηκαν}} στο διάστημα. Είναι αποφάσεις που είναι ακόμη αποθηκευμένες: ένα Task που επιστράφηκε και μετά εγκρίθηκε είναι μία από κάθε είδος, και οι ετυμηγορίες ενός διαγραμμένου Task φεύγουν μαζί του.",
  "usage.verdicts.none": "Δεν καταγράφηκε ετυμηγορία στο διάστημα.",
  "usage.verdicts.approve": "Έγκριση",
  "usage.verdicts.sendBack": "Επιστροφή",
  "usage.verdicts.reject": "Απόρριψη",
  "usage.verdicts.unreadable":
    "{n, plural, one {# ετυμηγορία σε αυτό το board δεν ήταν δυνατό να διαβαστεί και δεν ανήκει} other {# ετυμηγορίες σε αυτό το board δεν ήταν δυνατό να διαβαστούν και δεν ανήκουν}} σε κανένα αποτέλεσμα.",
  "usage.verdicts.unscoped":
    "{n, plural, one {# ετυμηγορία σε Task που δεν καταγράφει έργο δεν μετριέται, όποτε κι αν δόθηκε: δεν μπορεί} other {# ετυμηγορίες σε Task που δεν καταγράφουν έργο δεν μετριούνται, όποτε κι αν δόθηκαν: δεν μπορούν}} να τοποθετηθεί σε έργο.",
  "usage.waits": "Πόσο περίμεναν τα gate",
  "usage.waits.about":
    "Τα gate αξιολόγησης του board, καθένα στο διάστημα κατά το πότε ζητήθηκε. Ένα αίτημα άδειας από agent δεν είναι ένα από αυτά.",
  "usage.waits.median":
    "Διάμεση αναμονή {wait}, σε {answered} απαντημένα από {requests, plural, one {# αίτημα gate} other {# αιτήματα gate}} που έγιναν στο διάστημα.",
  "usage.waits.noMedian":
    "{requests, plural, one {# αίτημα gate έγινε} other {# αιτήματα gate έγιναν}} στο διάστημα, κανένα με αναμονή που απαντήθηκε, οπότε δεν υπάρχει διάμεσος.",
  "usage.waits.none": "Δεν ζητήθηκε gate στο διάστημα.",
  "usage.waits.open": "{n, plural, one {# είναι} other {# είναι}} ακόμη ανοιχτά.",
  "usage.waits.negative":
    "{n, plural, one {# απαντήθηκε πριν ζητηθεί και δεν μετριέται} other {# απαντήθηκαν πριν ζητηθούν και δεν μετριούνται}} σε καμία διάμεσο.",
  "usage.waits.unreadable":
    "{n, plural, one {# gate σε αυτό το board δεν ήταν δυνατό να διαβαστεί} other {# gate σε αυτό το board δεν ήταν δυνατό να διαβαστούν}}.",
  "usage.waits.unscoped":
    "{n, plural, one {# gate δεν καταγράφει έργο και δεν μετριέται, όποτε κι αν ζητήθηκε: δεν μπορεί} other {# gate δεν καταγράφουν έργο και δεν μετριούνται, όποτε κι αν ζητήθηκαν: δεν μπορούν}} να τοποθετηθεί σε έργο.",
  "verdicts.title": "Ετυμηγορίες",
  "verdicts.reading": "Ανάγνωση των ετυμηγοριών του board…",
  "verdicts.none":
    "Δεν έχει αποθηκευτεί ετυμηγορία για το board αυτού του έργου. Η ετυμηγορία δίνεται στο Review, σε ένα Task που περιμένει εκεί.",
  "verdicts.noneListed": "Καμία ετυμηγορία στο board αυτού του έργου δεν μπόρεσε να εμφανιστεί.",
  "verdicts.total":
    "{n, plural, one {# ετυμηγορία} other {# ετυμηγορίες}} στο board αυτού του έργου, οι νεότερες πρώτες.",
  "verdicts.capped": "Οι νεότερες {shown} από {n} ετυμηγορίες στο board αυτού του έργου.",
  "verdicts.unreadable":
    "{n, plural, one {# ετυμηγορία δεν ήταν δυνατό να διαβαστεί και δεν εμφανίζεται} other {# ετυμηγορίες δεν ήταν δυνατό να διαβαστούν και δεν εμφανίζονται}}.",
  "verdicts.unscoped":
    "{n, plural, one {# ετυμηγορία είναι σε Task που δεν καταγράφει έργο και δεν εμφανίζεται} other {# ετυμηγορίες είναι σε Task που δεν καταγράφουν έργο και δεν εμφανίζονται}}.",
  "verdicts.search": "Αναζήτηση ετυμηγοριών",
  "verdicts.search.placeholder": "Αναζήτηση κατά Task, αποτέλεσμα, σημείωση ή ποιος",
  "verdicts.matching": "{k} από {n} ταιριάζουν",
  "verdicts.noMatch": "Καμία ετυμηγορία δεν ταιριάζει με αυτήν την αναζήτηση.",
  "verdicts.noMatch.capped":
    "Καμία από τις νεότερες {shown} ετυμηγορίες δεν ταιριάζει με αυτήν την αναζήτηση.",
  "verdicts.outcome.approve": "Εγκρίθηκε",
  "verdicts.outcome.sendBack": "Επιστράφηκε",
  "verdicts.outcome.reject": "Απορρίφθηκε",
  "verdicts.who.person": "Εσείς",
  "verdicts.note.none": "χωρίς σημείωση",
  "verdicts.column.task": "Task",
  "verdicts.column.outcome": "Ετυμηγορία",
  "verdicts.column.note": "Σημείωση",
  "verdicts.column.who": "Από",
  "verdicts.column.when": "Πότε",
  "usage.cycles": "Πόσο χρόνο πήραν τα Task",
  "usage.cycles.about":
    "Κάθε Task από την πρώτη μετακίνησή του σε Σε εξέλιξη ως την πρώτη μετακίνησή του σε Έγιναν, στο διάστημα κατά το πότε ολοκληρώθηκε πρώτη φορά.",
  "usage.cycles.median":
    "Διάμεσος {time} από την πρώτη εκκίνηση ως την πρώτη ολοκλήρωση, σε {n, plural, one {# Task} other {# Task}} που ολοκληρώθηκαν πρώτη φορά στο διάστημα. Η Επιστροφή δεν μηδενίζει το ρολόι.",
  "usage.cycles.none": "Κανένα Task δεν ολοκληρώθηκε πρώτη φορά στο διάστημα.",
  "usage.cycles.noMedian":
    "{n, plural, one {# Task ολοκληρώθηκε} other {# Task ολοκληρώθηκαν}} πρώτη φορά στο διάστημα, κανένα αφού ξεκίνησε, οπότε δεν υπάρχει διάμεσος.",
  "usage.cycles.unstarted":
    "{n, plural, one {# ολοκληρώθηκε χωρίς να έχει πρώτα ξεκινήσει και δεν έχει} other {# ολοκληρώθηκαν χωρίς να έχουν πρώτα ξεκινήσει και δεν έχουν}} χρόνο.",
  "usage.cycles.unreadable":
    "{n, plural, one {# Task σε αυτό το board έχει} other {# Task σε αυτό το board έχουν}} μια μετακίνηση που δεν ήταν δυνατό να διαβαστεί.",
  "usage.cycles.unscoped":
    "{n, plural, one {# Task δεν καταγράφει έργο και δεν μετριέται: δεν μπορεί} other {# Task δεν καταγράφουν έργο και δεν μετριούνται: δεν μπορούν}} να τοποθετηθεί σε έργο.",
  "usage.routines": "Τι έκαναν οι ρουτίνες",
  "usage.routines.about":
    "Κατά την ημερομηνία που μια ρουτίνα εκτελέστηκε ή χάθηκε. Από όσα εκκίνησε, το πόσα κρατούνται για εσάς ή απέτυχαν διαβάζεται τώρα, και ένα αίτημα δεν διατηρείται μετά από επανεκκίνηση.",
  "usage.routines.none": "Καμία ρουτίνα δεν εκτελέστηκε σε αυτό το διάστημα.",
  "usage.routines.some":
    "{n, plural, one {# ρουτίνα εκτέλεσε ή έχασε} other {# ρουτίνες εκτέλεσαν ή έχασαν}} μια ημερομηνία σε αυτό το διάστημα.",
  "usage.routines.count":
    "{fired} εκτελέσεις, {missed} χαμένες. {launched} εκκινήσεις, από αυτές {held} κρατούνται για εσάς και {failed} απέτυχαν. {refused} απορρίφθηκαν με άρνηση, {notStarted} δεν ξεκίνησαν",
  "usage.routines.unfinished":
    "{n, plural, one {# εκτέλεση δεν έχει καταγεγραμμένο τέλος} other {# εκτελέσεις δεν έχουν καταγεγραμμένο τέλος}} και {n, plural, one {δεν μετριέται} other {δεν μετριούνται}} ως εκτέλεση.",
  "usage.routines.unread":
    "{n, plural, one {# εκκινημένο Thread} other {# εκκινημένα Thread}} δεν ήταν δυνατό να διαβαστούν, οπότε δεν είναι γνωστό αν {n, plural, one {κρατείται ή απέτυχε} other {κρατούνται ή απέτυχαν}}.",
  "usage.notDrawn": "Δεν σχεδιάζονται ακόμη",
  "usage.notDrawn.days": "Κόστος και token ανά ημέρα",
  "usage.notDrawn.days.why":
    "Δεν λέει κάθε αποθηκευμένη αναφορά χρήσης αν τα ποσά της είναι τρέχον σύνολο ή ενός γύρου, και ένα τρέχον σύνολο δεν λέει πού βρισκόταν όταν άρχισε μια ημέρα, οπότε αυτές οι αναφορές δεν μπορούν να αθροιστούν αξιόπιστα ανά ημέρα.",
  "usage.notDrawn.waits": "Πόσο περίμεναν τα αιτήματα άδειας των agent",
  "usage.notDrawn.waits.why":
    "Η αναμονή έγκρισης δεν καταγράφεται: καμία απάντηση δεν συνδέεται με τη στιγμή που ζητήθηκε το αίτημά της.",
  "usage.notDrawn.where":
    "Γιατί δεν υπολογίζεται το καθένα, και τι θα το άλλαζε, είναι στο specs/011-overview-insights/review-gate.md.",
  "app.terminal": "Terminal",
  "app.board": "Board",
  "app.agents": "Agents",
  "app.review": "Review",
  "app.history": "Ιστορικό",
  "app.graph": "Graph",
  "app.usage": "Χρήση",
  "app.diagnostics": "Διαγνωστικά",
  "app.settings": "Ρυθμίσεις",
  "app.thisShellEnds": "Αυτό το shell τερματίζεται:",
  "app.theseShellsEnd": "Αυτά τα shell τερματίζονται:",
  "app.cancel": "Ακύρωση",
  "app.closePane": "Κλείσιμο πλαισίου",
  "app.replaceTab": "Αντικατάσταση καρτέλας",
  "app.repository": "Repository",
  "app.connections": "Συνδέσεις",
  "app.close": "Κλείσιμο",
  "app.finishedInAPaneYou": "Η {command} τελείωσε ({status}) σε πλαίσιο που δεν κοιτάτε",
  "app.andMore": ", και {others} ακόμη",
  "app.changeSetsToReview": "{n, plural, one {# σύνολο αλλαγών} other {# σύνολα αλλαγών}} προς αξιολόγηση",
  "app.commandsStillRunningOldest": "{n} εντολές εκτελούνται ακόμη, παλιότερη: {masked}",
  "app.stillRunning": "Εκτελείται ακόμη: {masked}",
  "app.aPaneInThisTab": "Ένα πλαίσιο σε αυτήν την καρτέλα τερμάτισε",
  "app.expandGroup": "Ανάπτυξη ομάδας",
  "app.collapseGroup": "Σύμπτυξη ομάδας",
  "app.tabs": "· {members} καρτέλες",
  "app.groupName": "Όνομα ομάδας",
  "app.tabName": "Όνομα καρτέλας",
  "app.colour": "Χρώμα: {colour}",
  "app.renamed": "{shown} · μετονομάστηκε",
  "app.named": "με όνομα",
  "app.close2": "Κλείσιμο {shown}",
  "app.closeTab": "Κλείσιμο καρτέλας",
  "app.ownsTheGridNotRecording": "κατέχει το πλέγμα: δεν γίνεται καταγραφή",
  "app.notFormingRuns": "δεν σχηματίζονται run",
  "app.recordingRunsNotDrawingThem": "καταγράφονται run, χωρίς να σχεδιάζονται",
  "app.recordingEveryLine": "καταγράφεται κάθε γραμμή",
  "app.moreForAllOfThem": "{dropped} ακόμη · {referenceChord} για όλα",
  "app.moreInSettingsUnderKeyboard": "{dropped} ακόμη στις Ρυθμίσεις, στο Πληκτρολόγιο",
  "app.hide": "Απόκρυψη",
  "app.cacheRead": "ανάγνωση cache",
  "app.cacheWrite": "εγγραφή cache",
  "app.theProgramNamedSelectionNot":
    "Το πρόγραμμα κατονόμασε την επιλογή «{selection}», όχι το πρόχειρο. Το macOS έχει μόνο ένα πρόχειρο, οπότε αν το επιτρέψετε γράφει εκεί.",
  "app.aProgramOnAskedTo": "Ένα πρόγραμμα στο {where} ζήτησε να γράψει {bytes} byte στο πρόχειρο.",
  "app.alwaysAllowFrom": "Να επιτρέπεται πάντα από {where}",
  "app.deny": "Απόρριψη",
  "app.allow": "Να επιτραπεί",
  "app.aShell": "ένα shell",
  "app.thisPane": "αυτό το πλαίσιο",
  "app.newTab": "Νέα καρτέλα",
  "app.newPane": "Νέο πλαίσιο",
  "app.newWindow": "Νέο παράθυρο",
  "app.noTabToGoTo": "Δεν υπάρχει καρτέλα {arg} όπου να πάτε. Η γραμμή καρτελών έχει {n}.",
  "app.theTurnWasNotInterrupted": "Ο γύρος δεν διακόπηκε, οπότε εκτελείται ακόμη: {reason}",
  "app.openAProject": "Άνοιγμα έργου",
  "app.noProject": "χωρίς έργο",
  "approvalSheet.thisLineHoldsCharactersThat":
    "Αυτή η γραμμή έχει χαρακτήρες που δεν σχεδιάζουν τίποτα, οπότε δεν είναι ακριβώς όπως φαίνεται: {unseenIn}.",
  "approvalSheet.whoAsked": "Ποιος ρώτησε",
  "approvalSheet.itReaches": "Φτάνει σε",
  "approvalSheet.stoppable": "Μπορεί να σταματήσει",
  "approvalSheet.afterwards": "Μετά",
  "approvalSheet.tervinCannotUndoItYour":
    "Το Tervin δεν μπορεί να το αναιρέσει. Η απάντησή σας πηγαίνει στο αρχείο ελέγχου, στις Ρυθμίσεις, στους Κανόνες.",
  "approvalSheet.workingDirectory": "Κατάλογος εργασίας",
  "approvalSheet.host": "Host",
  "approvalSheet.whateverYouChooseGoesTo":
    "Ό,τι επιλέξετε πηγαίνει στο αρχείο ελέγχου ως δική σας απόφαση, και οι Ρυθμίσεις απαριθμούν όσα δεν μπόρεσε να γράψει. Αν το επιτρέψετε, επιτρέπεται ακριβώς αυτή η ενέργεια και καμία άλλη: ένα ναι στο",
  "approvalSheet.isNeverAYesTo": "δεν είναι ποτέ ένα ναι στο",
  "approvalSheet.tervinDidNotWorkThis":
    "Το Tervin δεν το υπολόγισε: αυτό το αίτημα δεν είναι γραμμή εντολών.",
  "approvalSheet.tervinCouldNotTellThe":
    "Το Tervin δεν μπορούσε να καταλάβει. Η γραμμή αποτελείται από υποκαταστάσεις, οπότε το πού δείχνει αποφασίζεται όταν εκτελεστεί.",
  "approvalSheet.nothingThisBuildCouldName": "Τίποτα στη γραμμή που να μπορεί να κατονομάσει αυτή η έκδοση.",
  "approvalSheet.pathsOutsideTheCopyOf":
    "Διαδρομές έξω από το αντίγραφο του repo που δόθηκε σε αυτό το Thread.",
  "approvalSheet.pathsInsideTheCopyOf": "Διαδρομές μέσα στο αντίγραφο του repo που δόθηκε σε αυτό το Thread.",
  "blocksPanel.running": "Εκτελείται",
  "blocksPanel.commands": "{n} εντολές",
  "blocksPanel.noBlocksMatchThisFilter":
    "Κανένα Block δεν ταιριάζει με αυτό το φίλτρο. Καθαρίστε το πλαίσιο αναζήτησης πιο πάνω ή απενεργοποιήστε τα chip δίπλα του. Οποιοδήποτε από αυτά μπορεί να κρατά αυτήν τη λίστα άδεια.",
  "blocksPanel.noBlocksYet": "Δεν υπάρχουν ακόμη Block.",
  "blocksPanel.newTabInTheCommand": "Η Νέα καρτέλα στην παλέτα εντολών",
  "blocksPanel.opensAShellAndEach":
    "ανοίγει ένα shell, και κάθε εντολή που εκτελείτε σε αυτό γίνεται Block. Αυτό χρειάζεται ενσωμάτωση shell: Ρυθμίσεις → Ενσωμάτωση shell δείχνει τη μία γραμμή που προσθέτει.",
  "blocksPanel.failing": "{failed} αποτυχίες",
  "blocksPanel.passed": "{passed} πέρασαν",
  "blocksPanel.runByAnAgentNot": "Το εκτέλεσε agent, δεν πληκτρολογήθηκε σε πλαίσιο",
  "blocksPanel.agent": "agent",
  "blocksPanel.portsMentionedInOutput": "Θύρες που αναφέρονται στην έξοδο",
  "blocksPanel.exit": "έξοδος {exitCode}",
  "blocksPanel.removeBookmark": "Αφαίρεση σελιδοδείκτη",
  "blocksPanel.bookmark": "Σελιδοδείκτης",
  "blocksPanel.bookmarked": "Με σελιδοδείκτη",
  "blocksPanel.copyCommand": "Αντιγραφή εντολής",
  "blocksPanel.copyOutput": "Αντιγραφή εξόδου",
  "blocksPanel.typeThisCommandAtThe":
    "Πληκτρολόγηση αυτής της εντολής στην προτροπή του εστιασμένου πλαισίου, χωρίς Return",
  "blocksPanel.noPaneIsFocusedSo": "Δεν υπάρχει εστιασμένο πλαίσιο, οπότε δεν υπάρχει πού να μπει η εντολή.",
  "blocksPanel.theFocusedPaneHasNo":
    "Το εστιασμένο πλαίσιο δεν έχει shell που να φτάνει αυτό το παράθυρο, οπότε δεν πληκτρολογήθηκε τίποτα.",
  "blocksPanel.reRun": "Νέα εκτέλεση",
  "blocksPanel.note": "Σημείωση",
  "blocksPanel.addANoteSearchableIn": "Προσθέστε μια σημείωση. Αναζητήσιμη στο Ιστορικό.",
  "blocksPanel.line": "γραμμή {first}",
  "blocksPanel.linesTo": "γραμμές {first} έως {last}",
  "blocksPanel.line2": "Γραμμή {n}",
  "blocksPanel.clickALineNumberTo":
    "Κάντε κλικ σε έναν αριθμό γραμμής για σχολιασμό. Με Shift-κλικ σε δεύτερο καλύπτετε ένα εύρος.",
  "blocksPanel.annotate": "Σχολιασμός: {describeRange}",
  "blocksPanel.annotation": "Σχόλιο",
  "blocksPanel.whatThisShows": "Τι δείχνει αυτό",
  "blocksPanel.save": "Αποθήκευση",
  "blocksPanel.cancel": "Ακύρωση",
  "blocksPanel.keptAgainstTheseLinesOf":
    "Κρατείται πάνω σε αυτές τις γραμμές της αποθηκευμένης εξόδου αυτού του Block, οπότε υπάρχει ακόμη μετά από επανεκκίνηση και αναζητείται από το Ιστορικό με όσα λέει.",
  "blocksPanel.theFullOutputCouldNot":
    "Η πλήρης έξοδος δεν ήταν δυνατό να διαβαστεί: {unreadable}. Οι αριθμοί γραμμών μετριούνται πάνω της, οπότε όσα φαίνονται πιο πάνω είναι η αποθηκευμένη προεπισκόπηση και δεν υπάρχει τίποτα να σχολιαστεί εδώ.",
  "blocksPanel.thisOutputIsLinesThe":
    "Αυτή η έξοδος έχει {n} γραμμές. Το περιθώριο γραμμών σχεδιάζεται ως {aNNOTATABLELINES}, οπότε εδώ δεν προσφέρεται σχολιασμός περιοχής της.",
  "blocksPanel.annotationsPointingPastTheEnd": "Σχόλια που δείχνουν πέρα από το τέλος αυτής της εξόδου",
  "blocksPanel.annotationsOnThisBlock": "Σχόλια σε αυτό το Block",
  "blocksPanel.trigger": "Trigger",
  "blocksPanel.removeTheAnnotationOn": "Αφαίρεση του σχολίου στο {where}",
  "blocksPanel.remove": "Αφαίρεση",
  "blocksPanel.theProgramReportsDoneBy":
    "Το πρόγραμμα αναφέρει {percent}% ολοκληρωμένο, με τη δική του μέτρηση",
  "blocksPanel.theProgramReportsItsOperation": "Το πρόγραμμα αναφέρει ότι η λειτουργία του απέτυχε",
  "blocksPanel.theProgramReportsItsOperation2":
    "Το πρόγραμμα αναφέρει ότι η λειτουργία του απέτυχε στο {percent}%",
  "blocksPanel.theProgramReportsItIs": "Το πρόγραμμα αναφέρει ότι είναι σε παύση",
  "blocksPanel.theProgramReportsItIs2": "Το πρόγραμμα αναφέρει ότι είναι σε παύση στο {percent}%",
  "blocksPanel.theProgramReportsActivityAnd":
    "Το πρόγραμμα αναφέρει δραστηριότητα και δεν δήλωσε ποσότητα, οπότε δεν μπορεί να εμφανιστεί ποσοστό",
  "codeBlock.thisFenceIsNotClosed":
    "Αυτό το fence δεν κλείνει στο αρχείο, οπότε όλα μετά από αυτό εμφανίζονται ως κώδικας.",
  "commandHistory.moreLines": "{n, plural, one {… # ακόμη γραμμή} other {… # ακόμη γραμμές}}",
  "commandHistory.thereIsNoPaneTo": "Δεν υπάρχει πλαίσιο όπου να σταλεί μια εντολή.",
  "commandHistory.theFocusedPaneHasNo":
    "Το εστιασμένο πλαίσιο δεν έχει shell που να φτάνει αυτό το παράθυρο, οπότε δεν πληκτρολογήθηκε τίποτα.",
  "commandHistory.commandHistory": "Ιστορικό εντολών",
  "commandHistory.searchEveryCommandYouHave": "Αναζητήστε κάθε εντολή που έχετε εκτελέσει",
  "commandHistory.searchCommandHistory": "Αναζήτηση στο ιστορικό εντολών",
  "commandHistory.noCommandYouRanIn":
    "Καμία εντολή που εκτελέσατε στο {project} δεν ταιριάζει με «{query}». Απενεργοποιήστε το «Μόνο {project2}» πιο κάτω για αναζήτηση σε κάθε έργο.",
  "commandHistory.noCommandYouHaveRun": "Καμία εντολή που έχετε εκτελέσει δεν ταιριάζει με «{query}».",
  "commandHistory.commandsAppearHereAsYou":
    "Οι εντολές εμφανίζονται εδώ καθώς τις εκτελείτε, σε κάθε πλαίσιο και έργο.",
  "commandHistory.closeBelow": "Το κλείσιμο πιο κάτω",
  "commandHistory.returnsToThePane": "επιστρέφει στο πλαίσιο.",
  "commandHistory.commandHistoryResults": "Αποτελέσματα ιστορικού εντολών",
  "commandHistory.thisFailedTheLastTime": "Αυτό απέτυχε την τελευταία φορά που το εκτελέσατε",
  "commandHistory.failedLastTime": "απέτυχε την τελευταία φορά",
  "commandHistory.runs": "{uses} εκτελέσεις",
  "commandHistory.enterFillsThePromptWith":
    "Το Enter γεμίζει την προτροπή με την εντολή ως πληκτρολογημένο κείμενο. Δεν στέλνεται Return μαζί της. Ισχύουν οι συντομεύσεις πλήκτρων του shell σας.",
  "commandHistory.onlyCommandsRunIn": "Μόνο εντολές που εκτελέστηκαν στο {project}",
  "commandHistory.only": "Μόνο {project}",
  "commandHistory.close": "Κλείσιμο",
  "commandPalette.waitingOnYou": "Σας περιμένουν",
  "commandPalette.goTo": "Μετάβαση σε",
  "commandPalette.terminal": "Terminal",
  "commandPalette.show": "Εμφάνιση",
  "commandPalette.approve": "έγκριση {needs}",
  "commandPalette.answer": "Απάντηση: {needs}",
  "commandPalette.answer2": "Απάντηση στον {agent}: {needs}",
  "commandPalette.sleepyMode": "Λειτουργία ύπνου",
  "commandPalette.couldNotStartSleepyMode": "Δεν ήταν δυνατό να ξεκινήσει η Λειτουργία ύπνου.",
  "commandPalette.openPreview": "Άνοιγμα προεπισκόπησης",
  "commandPalette.enterAPortAHost":
    "Πληκτρολογήστε μια θύρα, host και θύρα ή πλήρη διεύθυνση localhost. Το Return ανοίγει τη σελίδα σε αυτόν τον υπολογιστή σε δικό της παράθυρο, που δεν κρατά τίποτα όταν κλείσει.",
  "commandPalette.openInternetPage": "Άνοιγμα σελίδας internet",
  "commandPalette.enterASitesHttpsAddress":
    "Πληκτρολογήστε τη διεύθυνση https ενός ιστότοπου. Το Return την ανοίγει σε δικό σας παράθυρο: το Tervin δεν αφήνει κανέναν agent να την ανοίξει, να τη διαβάσει ή να την οδηγήσει. Δεν κρατά τίποτα όταν κλείσει.",
  "commandPalette.openPreviewInASplit": "Άνοιγμα προεπισκόπησης σε διαχωρισμό",
  "commandPalette.enterAPortAHost2":
    "Πληκτρολογήστε μια θύρα, host και θύρα ή πλήρη διεύθυνση localhost. Το Return ανοίγει τη σελίδα σε αυτόν τον υπολογιστή σε πλαίσιο δίπλα στο εστιασμένο. Δεν κρατά cookie.",
  "commandPalette.openInternetPageInA": "Άνοιγμα σελίδας internet σε διαχωρισμό",
  "commandPalette.enterASitesHttpsAddress2":
    "Πληκτρολογήστε τη διεύθυνση https ενός ιστότοπου. Το Return την ανοίγει σε πλαίσιο δίπλα στο εστιασμένο: το Tervin δεν αφήνει κανέναν agent να την ανοίξει, να τη διαβάσει ή να την οδηγήσει. Δεν κρατούνται ούτε cookie ούτε η διεύθυνση.",
  "commandPalette.tokenUseForThisPane": "Χρήση token για αυτό το πλαίσιο",
  "commandPalette.hasReportedTokens": "Το {title} έχει αναφέρει {tokens} token.",
  "commandPalette.noAgentInTheFocused": "Κανένας agent στο εστιασμένο πλαίσιο δεν έχει αναφέρει χρήση token.",
  "commandPalette.costReportedInThisWindow": "Κόστος που αναφέρθηκε σε αυτό το παράθυρο",
  "commandPalette.noAgentInThisWindow":
    "Κανένας agent σε αυτό το παράθυρο δεν έχει αναφέρει κόστος. Τα περισσότερα runtime αναφέρουν token και όχι τιμή.",
  "commandPalette.reportedByAgentsInThis":
    "{cost} αναφέρθηκαν από {n, plural, one {# agent} other {# agent}} σε αυτό το παράθυρο.",
  "commandPalette.machineLoad": "Φόρτος υπολογιστή",
  "commandPalette.memory": "Μνήμη",
  "commandPalette.tervinCouldNotAskThis":
    "Το Tervin δεν μπόρεσε να ρωτήσει αυτόν τον υπολογιστή για τον φόρτο του: {reason}",
  "commandPalette.toolVersions": "Εκδόσεις εργαλείων",
  "commandPalette.tervinCouldNotAskThis2":
    "Το Tervin δεν μπόρεσε να ρωτήσει αυτόν τον υπολογιστή ποιες εκδόσεις είναι εγκατεστημένες: {reason}",
  "commandPalette.whatThisPaneRunsIn": "Σε τι εκτελείται αυτό το πλαίσιο",
  "commandPalette.tervinCouldNotAskWhat":
    "Το Tervin δεν μπόρεσε να ρωτήσει σε τι εκτελείται αυτό το πλαίσιο: {reason}",
  "commandPalette.newTab": "Νέα καρτέλα",
  "commandPalette.newPane": "Νέο πλαίσιο",
  "commandPalette.newThread": "Νέο Thread",
  "commandPalette.openThread": "Άνοιγμα Thread, {title}",
  "commandPalette.newPane2": "Νέο πλαίσιο · {name}",
  "commandPalette.defaultForNewPanes": "προεπιλογή για νέα πλαίσια",
  "commandPalette.commandHistory": "Ιστορικό εντολών",
  "commandPalette.savedCommands": "Αποθηκευμένες εντολές",
  "commandPalette.projectDirectoryTervin": "Κατάλογος έργου: .tervin/",
  "commandPalette.thisProjectHasNone": "αυτό το έργο δεν έχει",
  "commandPalette.enabled": "ενεργοποιημένο",
  "commandPalette.foundNotEnabled": "βρέθηκε · μη ενεργοποιημένο",
  "commandPalette.inTervin": "{workspaceDir} στο .tervin/",
  "commandPalette.notEnabled": "· μη ενεργοποιημένο",
  "commandPalette.readingOnly": "· μόνο ανάγνωση",
  "commandPalette.jumpToADirectory": "Μετάβαση σε κατάλογο",
  "commandPalette.openADifferentProject": "Άνοιγμα άλλου έργου",
  "commandPalette.untilTheFocusedPaneMoves": "μέχρι να τον μετακινήσει το εστιασμένο πλαίσιο",
  "commandPalette.findInTerminal": "Εύρεση στο terminal",
  "commandPalette.splitRight": "Διαχωρισμός δεξιά",
  "commandPalette.splitDown": "Διαχωρισμός κάτω",
  "commandPalette.undoLayoutChange": "Αναίρεση αλλαγής διάταξης",
  "commandPalette.redoLayoutChange": "Επανάληψη αλλαγής διάταξης",
  "commandPalette.zoomPane": "Ζουμ πλαισίου",
  "commandPalette.hideTheContextInspector": "Απόκρυψη του επιθεωρητή context",
  "commandPalette.showTheContextInspector": "Εμφάνιση του επιθεωρητή context",
  "commandPalette.arrangePanes": "Σύνθεση πλαισίων: {label}",
  "commandPalette.movePaneToTab": "Μετακίνηση πλαισίου στην καρτέλα: {tabDisplayTitle}",
  "commandPalette.swapPaneWithNext": "Ανταλλαγή πλαισίου με το επόμενο",
  "commandPalette.detachPaneToNewTab": "Αποσύνδεση πλαισίου σε νέα καρτέλα",
  "commandPalette.goTo2": "Μετάβαση στο {label}",
  "commandPalette.historyCommandsRunsAndDecisions": "Ιστορικό: εντολές, run και αποφάσεις",
  "commandPalette.requestsTervinMade": "Αιτήματα που έκανε το Tervin",
  "commandPalette.inDiagnostics": "στα Διαγνωστικά",
  "commandPalette.specs": "Specs",
  "commandPalette.onTheBoard": "στο Board",
  "commandPalette.runs": "Run",
  "commandPalette.inHistory": "στο Ιστορικό",
  "commandPalette.commitGraph": "Γράφημα commit",
  "commandPalette.inReview": "στο Review",
  "commandPalette.commitAndPush": "Commit και push",
  "commandPalette.compareWithABranchOr": "Σύγκριση με branch ή commit",
  "commandPalette.openAPullRequestFrom": "Άνοιγμα pull request από branch",
  "commandPalette.blameAFile": "Blame αρχείου",
  "commandPalette.stashes": "Stash",
  "commandPalette.rebaseABranch": "Rebase ενός branch",
  "commandPalette.checkpoints": "Checkpoint",
  "commandPalette.launchpad": "Launchpad",
  "commandPalette.decisionsTheLedger": "Αποφάσεις, το Καθολικό",
  "commandPalette.promptHistory": "Ιστορικό prompt",
  "commandPalette.checkTheLedgersSeal": "Έλεγχος της σφραγίδας του Καθολικού",
  "commandPalette.inHistoryDecisions": "στο Ιστορικό, Αποφάσεις",
  "commandPalette.hideTheThreadsColumn": "Απόκρυψη της στήλης Thread",
  "commandPalette.showTheThreadsColumn": "Εμφάνιση της στήλης Thread",
  "commandPalette.hideThePinnedAgentsPanel": "Απόκρυψη του καρφιτσωμένου πίνακα Agents",
  "commandPalette.showThePinnedAgentsPanel": "Εμφάνιση του καρφιτσωμένου πίνακα Agents",
  "commandPalette.hideTheRepositoryBesideReview": "Απόκρυψη του repository δίπλα στο Review",
  "commandPalette.showTheRepositoryBesideReview": "Εμφάνιση του repository δίπλα στο Review",
  "commandPalette.branchUpstreamAndAnyRebase": "branch, upstream και τυχόν rebase ή merge",
  "commandPalette.hideTheAgentGraphDock": "Απόκρυψη του πίνακα γραφήματος agent",
  "commandPalette.showTheAgentGraphDock": "Εμφάνιση του πίνακα γραφήματος agent",
  "commandPalette.showTheCodeMap": "Εμφάνιση του χάρτη κώδικα",
  "commandPalette.theGraphSurfacesCodeView": "η προβολή Κώδικας του Graph",
  "commandPalette.collapseTheSidebarToIcons": "Σύμπτυξη της πλαϊνής στήλης σε εικονίδια",
  "commandPalette.expandTheSidebar": "Ανάπτυξη της πλαϊνής στήλης",
  "commandPalette.inAWindow1000pxOr": "σε παράθυρο πλάτους 1000px ή περισσότερο",
  "commandPalette.hideTheKeyboardHints": "Απόκρυψη των υποδείξεων πληκτρολογίου",
  "commandPalette.showTheKeyboardHints": "Εμφάνιση των υποδείξεων πληκτρολογίου",
  "commandPalette.quickTerminalItsChordIn": "Γρήγορο terminal: ο συνδυασμός του, στις Ρυθμίσεις",
  "commandPalette.triggersInSettings": "Trigger, στις Ρυθμίσεις",
  "commandPalette.terminalPalettesAndTheirEditor": "Παλέτες terminal και ο επεξεργαστής τους, στις Ρυθμίσεις",
  "commandPalette.renameTab": "Μετονομασία καρτέλας",
  "commandPalette.thisTabTakesTheName":
    "Αυτή η καρτέλα παίρνει το όνομα και το κρατά, όπως κι αν αυτοαποκαλείται το πρόγραμμα μέσα της. Το Return τη μετονομάζει. Το Escape κλείνει χωρίς μετονομασία. Για να δοθεί ξανά το όνομα στο πλαίσιο, μετονομάστε την καρτέλα στη γραμμή καρτελών και αφήστε το πεδίο κενό.",
  "commandPalette.newNameForThisTab": "Νέο όνομα για αυτήν την καρτέλα",
  "commandPalette.renamePane": "Μετονομασία πλαισίου",
  "commandPalette.inTheWellsHeader": "στην κεφαλίδα του πλαισίου",
  "commandPalette.replaceThisTabWith": "Αντικατάσταση αυτής της καρτέλας με {name}",
  "commandPalette.saveThisTabAsA": "Αποθήκευση αυτής της καρτέλας ως διάταξης",
  "commandPalette.theTabsAndPanesOf":
    "Οι καρτέλες και τα πλαίσια αυτής της καρτέλας, αποθηκευμένα με ένα όνομα. Το Return αποθηκεύει. Το Escape κλείνει χωρίς αποθήκευση.",
  "commandPalette.nameForThisLayout": "Όνομα για αυτήν τη διάταξη",
  "commandPalette.keyboardReference": "Αναφορά πληκτρολογίου",
  "commandPalette.welcomeToTervin": "Καλώς ήρθατε στο Tervin",
  "commandPalette.openSettings": "Άνοιγμα ρυθμίσεων",
  "commandPalette.rebuildTheFileIndex": "Ξαναχτίσιμο του ευρετηρίου αρχείων",
  "commandPalette.agent": "Agent: {name}",
  "commandPalette.noRunnableCells": "δεν υπάρχουν εκτελέσιμα κελιά",
  "commandPalette.actsOnTheFocusedPane": "Το «{label}» ενεργεί στο εστιασμένο πλαίσιο, και δεν υπάρχει.",
  "commandPalette.nothingInThisWindowAnswers": "Τίποτα σε αυτό το παράθυρο δεν απαντά στο «{label}».",
  "commandPalette.commandOrSearch": "Εντολή ή αναζήτηση",
  "commandPalette.nothingIsSentWhileThe": "Δεν στέλνεται τίποτα όσο το πλαίσιο είναι κενό.",
  "commandPalette.nothingMatchesAndThereIs":
    "Δεν ταιριάζει τίποτα με «{query}», και δεν υπάρχει εστιασμένο πλαίσιο όπου να μπει.",
  "commandPalette.nothingMatchesReturnTypesIt":
    "Δεν ταιριάζει τίποτα με «{query}». Το Return το πληκτρολογεί στην προτροπή του εστιασμένου πλαισίου. Δεν στέλνεται Return μαζί του. Ισχύουν οι συντομεύσεις πλήκτρων του shell σας.",
  "commandPalette.thePaletteCoversWhatIs":
    "Η παλέτα καλύπτει όσα σας περιμένουν, ενέργειες και τους συνδυασμούς πλήκτρων τους, επιφάνειες, διατάξεις, συνθέσεις, καρτέλες, εργασίες παρασκηνίου, προφίλ agent, τα workflow, τα σημειωματάρια και κάθε αρχείο αυτού του έργου, το ιστορικό εντολών, τα alias, τα branch, τα τελευταία {rECENTCOMMITS} commit, τους host SSH και τις αποθηκευμένες συνδέσεις. Δεν υπάρχουν άρθρα βοήθειας: η αναφορά πληκτρολογίου είναι το μόνο έγγραφο που συνοδεύει το Tervin.",
  "commandPalette.namesTervinInItsMessage": "{shortSha} · κατονομάζει το Tervin στο μήνυμά του",
  "completionMenu.shellCompletions": "Συμπληρώσεις shell",
  "completionMenu.askingYourShell": "Ερώτηση στο shell σας…",
  "completionMenu.of": "{n} από {n2}",
  "completionMenu.noCompletionsCameFromYour":
    "Δεν ήρθαν συμπληρώσεις από το shell σας, οπότε το Tervin εκτέλεσε",
  "completionMenu.andReadItsFlagsYou":
    "και διάβασε τις επιλογές του. Το ενεργοποιήσατε στις Ρυθμίσεις. Η ερώτηση δεν έστειλε τίποτα στην προτροπή.",
  "completionMenu.yourOwnShellsCompletionAnswered":
    "Απάντησε η συμπλήρωση του δικού σας shell, στον κατάλογο αυτού του πλαισίου. Η ερώτηση δεν έστειλε τίποτα στην προτροπή. Το Tervin δεν συνοδεύεται από προδιαγραφές συμπλήρωσης.",
  "completionMenu.toMoveToInsertAccepting":
    "↑↓ για μετακίνηση, ↵ για εισαγωγή. Η αποδοχή μιας πληκτρολογεί τους χαρακτήρες που λείπουν στην προτροπή. Δεν στέλνεται Return μαζί τους. Ισχύουν οι συντομεύσεις πλήκτρων του shell σας.",
  "completionMenu.close": "Κλείσιμο",
  "completionMenu.tervinRules": "Tervin Rules",
  "completionMenu.commands": "{n} εντολές",
  "completionMenu.wholeLine": "ολόκληρη γραμμή",
  "completionMenu.tervinRulesCouldNotRead":
    "Το Tervin Rules δεν μπόρεσε να διαβάσει αυτήν τη γραμμή: {failed}",
  "completionMenu.aliasExpanded": "Το alias αναπτύχθηκε",
  "completionMenu.tervinRulesFoundNoCommand":
    "Το Tervin Rules δεν βρήκε εντολή προς ταξινόμηση σε αυτήν τη γραμμή.",
  "completionMenu.tervinRulesGatesWhatAn":
    "Το Tervin Rules ελέγχει τι ζητά να εκτελέσει ένας agent. Αυτό δεν το ελέγχει: πατώντας Return η γραμμή στέλνεται στο shell σας. Αυτές οι βαθμίδες είναι όσα διαβάζει ο ταξινομητής, όχι απόφαση που έχει πάρει κανείς για αυτήν.",
  "completionMenu.aLowGitCommandKeeps":
    "Μια εντολή git χαμηλού κινδύνου διατηρεί το ιστορικό του remote, τις αλλαγές σας σε παρακολουθούμενα αρχεία και τα commit που μπορεί να ανακτήσει το reflog, με τη διαμόρφωση git σας. Μπορεί ακόμη να αντικαταστήσει αρχεία που αγνοούνται ή δεν παρακολουθούνται, να αντικαταστήσει μια έκδοση που είναι μόνο σε stage, να αφαιρέσει μια εγγραφή stash που έχει εφαρμόσει και να απορρίψει commit που κρατά μόνο μια λειτουργία σε εξέλιξη.",
  "completionMenu.tervinDoesNotCompleteIn":
    "Το Tervin δεν συμπληρώνει σε πλαίσιο που εκτελεί το tmux. Το Tab του ίδιου του shell του συμπληρώνει.",
  "completionMenu.tervinCannotReadThisPanes":
    "Το Tervin δεν μπορεί να διαβάσει τη γραμμή εντολών αυτού του πλαισίου, οπότε δεν υπάρχει τίποτα να συμπληρωθεί. Η ενσωμάτωση shell δεν είναι φορτωμένη σε αυτό, κάτι συνηθισμένο για πλαίσιο που άνοιξε με",
  "completionMenu.orOnAShellTervin":
    "ή σε shell στο οποίο είπατε στο Tervin να μην κάνει injection. Μια εντολή που απλώνεται σε πάνω από μία γραμμή διαβάζεται με τον ίδιο τρόπο.",
  "completionMenu.nothingIsTypedAtThe":
    "Δεν έχει πληκτρολογηθεί τίποτα στην προτροπή. Πληκτρολογήστε μέρος μιας εντολής και πατήστε ξανά.",
  "completionMenu.tervinCouldNotCompleteThis":
    "Το Tervin δεν μπόρεσε να συμπληρώσει αυτήν τη γραμμή: {reason}",
  "completionMenu.yourShellWasAskedAnd": "Ρωτήθηκε το shell σας και δεν πρόσφερε τίποτα για αυτήν τη γραμμή.",
  "connectionsPanel.here": "Εδώ",
  "connectionsPanel.addAConnectionRenameIt":
    "Προσθέστε μια σύνδεση, μετονομάστε την, ξεχάστε την. Αυτός είναι ο επεξεργαστής.",
  "connectionsPanel.whileWorking": "Στη διάρκεια της δουλειάς",
  "connectionsPanel.opensTheSameListsTo":
    "ανοίγει τις ίδιες λίστες για να επιλέξετε. Υπάρχει μία από κάθε λίστα, οπότε ό,τι αλλάζει εδώ υπάρχει εκεί χωρίς επανεκκίνηση.",
  "connectionsPanel.lookingForShellsHostsSessions": "Αναζήτηση για shell, host, συνεδρίες και συσκευές…",
  "connectionsPanel.rename": "Μετονομασία",
  "connectionsPanel.forget": "Διαγραφή",
  "connectionsPanel.noneYet": "Κανένα ακόμη.",
  "connectionsPanel.name": "όνομα",
  "connectionsPanel.onAnyConnectionBelowSaves":
    "σε οποιαδήποτε σύνδεση πιο κάτω την αποθηκεύει εδώ με δικό σας όνομα.",
  "connectionsPanel.noShellWasFoundOn": "Δεν βρέθηκε shell σε αυτόν τον υπολογιστή.",
  "connectionsPanel.rescan": "Νέα σάρωση",
  "connectionsPanel.belowLooksAgainIfIt":
    "πιο κάτω ψάχνει ξανά. Αν και πάλι δεν βρει κανένα, το Tervin δεν έχει με τι να ανοίξει πλαίσιο.",
  "connectionsPanel.readFromSshConfigTervin":
    "Διαβάζεται από το ~/.ssh/config. Το Tervin εκκινεί το δικό σας ssh, οπότε οι jump host και η προώθηση agent λειτουργούν όπως έχουν ρυθμιστεί.{sftp}",
  "connectionsPanel.jumpsVia": "Άλμα μέσω {proxyJump}",
  "connectionsPanel.via": "μέσω {proxyJump}",
  "connectionsPanel.uses": "Χρησιμοποιεί {identityFile}",
  "connectionsPanel.key": "κλειδί",
  "connectionsPanel.commandsRecordedOnInHistory": "Εντολές που καταγράφηκαν στο {recordedName}, στο Ιστορικό",
  "connectionsPanel.history": "ιστορικό",
  "connectionsPanel.runsMosh": "Εκτελεί: mosh {alias}",
  "connectionsPanel.noHostsInSshConfig": "Δεν υπάρχουν host στο ~/.ssh/config. Ένα μπλοκ",
  "connectionsPanel.stanzaWithA": "με ένα",
  "connectionsPanel.underItAppearsHereTervin":
    "κάτω από αυτό εμφανίζεται εδώ. Το Tervin διαβάζει εκείνο το αρχείο και δεν το γράφει ποτέ, οπότε προσθέστε ένα εκεί και κάντε",
  "connectionsPanel.below": "πιο κάτω.",
  "connectionsPanel.attached": "συνδεδεμένη",
  "connectionsPanel.attachAsTabs": "Σύνδεση ως καρτέλες",
  "connectionsPanel.detach": "Αποσύνδεση",
  "connectionsPanel.defaultDistribution": "προεπιλεγμένη διανομή",
  "connectionsPanel.secretsAreNeverShownTervin":
    "Τα μυστικά δεν εμφανίζονται ποτέ. Το Tervin καταγράφει ποιο αρχείο ταυτότητας κατονομάζει ένας host, ποτέ τα περιεχόμενά του.",
  "connectionsPanel.noneYetAnArrangementIs":
    "Καμία ακόμη. Μια σύνθεση είναι οι καρτέλες και τα πλαίσια όπου βρίσκεστε, αποθηκευμένα με ένα όνομα, και τίποτα που είναι ανοιχτό εδώ δεν μπορεί να ξανανοίξει.",
  "connectionsPanel.saveThisArrangement": "Αποθήκευση αυτής της σύνθεσης",
  "connectionsPanel.belowRecordsTheTabsAnd":
    "πιο κάτω καταγράφει τις καρτέλες και τα πλαίσια όπου βρίσκεστε, και την επόμενη φορά ανοίγει με τον ίδιο τρόπο.",
  "connectionsPanel.nothingOpenHereCanBe":
    "Τίποτα που είναι ανοιχτό εδώ δεν μπορεί να ξανανοίξει, οπότε δεν υπάρχει τίποτα να αποθηκευτεί. Ένα πλαίσιο που εκτελεί agent δεν μπορεί να επανεκκινηθεί. Το Thread του είναι στο Ιστορικό.",
  "connectionsPanel.canBeSaved": "Το {describeArrangement} μπορεί να αποθηκευτεί.",
  "connectionsPanel.launch": "Εκκίνηση",
  "connectionsPanel.save": "Αποθήκευση",
  "connectionsPanel.cancel": "Ακύρωση",
  "connectionsPanel.commandFor": "Εντολή για {title}",
  "connectionsPanel.aCommandSavedHereIs":
    "Μια εντολή που αποθηκεύεται εδώ πληκτρολογείται στην προτροπή εκείνου του πλαισίου όταν ανοίγει η σύνθεση, με τον δρομέα μετά από αυτήν. Το Tervin δεν τη στέλνει.",
  "connectionsPanel.in": "{p} σε {t}",
  "connectionsPanel.runs": "Εκτελεί: {preview}",
  "connectionsPanel.startsIn": "Ξεκινά στο",
  "connectionsPanel.thisSessionStartsWhereverThe":
    "Αυτή η συνεδρία ξεκινά όπου σας βάζει η άλλη άκρη, οπότε το Tervin δεν ορίζει κατάλογο για αυτήν.",
  "connectionsPanel.sshIsRunningPidStop":
    "Το ssh εκτελείται (pid {pid}). Η Διακοπή τερματίζει εκείνη τη διεργασία. Οι προωθήσεις φεύγουν μαζί της.",
  "connectionsPanel.stopsTheSshProcessCarrying":
    "Διακόπτει τη διεργασία ssh που μεταφέρει τις προωθήσεις του {alias}",
  "connectionsPanel.stop": "Διακοπή",
  "connectionsPanel.runsSshNOExitonforwardfailure": "Εκτελεί: ssh -N -o ExitOnForwardFailure=yes {alias}",
  "connectionsPanel.startForwards": "Έναρξη προωθήσεων",
  "connectionsPanel.aMultiplexedConnectionToIs": "Μια πολυπλεγμένη σύνδεση στο {alias} είναι ήδη ανοιχτή",
  "connectionsPanel.connected": "συνδεδεμένο",
  "connectionsPanel.msToConnect": "{connectMs} ms για σύνδεση",
  "connectionsPanel.refused": "αρνήθηκε",
  "connectionsPanel.noAnswer": "καμία απάντηση",
  "connectionsPanel.unknownName": "άγνωστο όνομα",
  "connectionsPanel.notCheckable": "δεν ελέγχεται",
  "connectionsPanel.someBlocks": "μερικά Block",
  "connectionsPanel.blocksUnverified": "Block μη επαληθευμένα",
  "connectionsPanel.noBlocks": "χωρίς Block",
  "connectionsPanel.isNotInTheAgent":
    "Το {path} δεν είναι στον ssh-agent, οπότε η σύνδεση θα ζητήσει τη φράση πρόσβασής του. Προσθέστε το με: ssh-add --apple-use-keychain {path2}",
  "connectionsPanel.keyNotLoaded": "το κλειδί δεν φορτώθηκε",
  "connectionsPanel.keyNotCheckable": "το κλειδί δεν ελέγχεται",
  "contextInspector.exit": "έξοδος {exitCode}",
  "contextInspector.failing": "{failed} αποτυχίες",
  "contextInspector.passed": "{passed} πέρασαν",
  "contextInspector.theInspectorFollowsTheThread":
    "Ο επιθεωρητής ακολουθεί το εστιασμένο Thread. Ξεκινήστε ένα στην επιφάνεια Agents ή επιλέξτε ένα εκεί, και εμφανίζεται εδώ.",
  "contextInspector.nothingHasHappenedOnThis":
    "Δεν έχει συμβεί ακόμη τίποτα σε αυτό το Thread. Κάθε αρχείο που διαβάζει, εντολή που εκτελεί και άδεια που ζητά σχεδιάζεται εδώ καθώς συμβαίνει.",
  "contextInspector.noThreadInFocusSo":
    "Δεν υπάρχει εστιασμένο Thread, οπότε δεν υπάρχει δραστηριότητα να εμφανιστεί.",
  "contextInspector.theSurfaceSwitcherAbove": "Ο εναλλάκτης επιφανειών πιο πάνω",
  "contextInspector.opensAgentsWhereAThread": "ανοίγει το Agents, όπου ξεκινά ένα Thread.",
  "describeCommand.thereIsNoPaneTo": "Δεν υπάρχει πλαίσιο όπου να σταλεί μια εντολή.",
  "describeCommand.theFocusedPaneHasNo":
    "Το εστιασμένο πλαίσιο δεν έχει shell που να φτάνει αυτό το παράθυρο, οπότε δεν πληκτρολογήθηκε τίποτα.",
  "describeCommand.describeACommand": "Περιγραφή εντολής",
  "describeCommand.describeWhatTheCommandShould": "Περιγράψτε τι πρέπει να κάνει η εντολή",
  "describeCommand.lookingForModelEndpoints": "Αναζήτηση για endpoint μοντέλων.",
  "describeCommand.tervinCouldNotFindOut":
    "Το Tervin δεν μπόρεσε να βρει ποια endpoint εκτελούνται, οπότε δεν μπορεί ακόμη να ρωτηθεί τίποτα.",
  "describeCommand.lookAgain": "Νέος έλεγχος",
  "describeCommand.noModelEndpointIsAnswering":
    "Δεν απαντά κανένα endpoint μοντέλου, οπότε δεν υπάρχει τίποτα να ρωτηθεί και δεν στέλνεται τίποτα. Ξεκινήστε έναν τοπικό server όπως το LM Studio ή το Ollama, ή προσθέστε ένα endpoint στις Ρυθμίσεις, στους Agents:",
  "describeCommand.settingsInTheCommandPalette": "Ρυθμίσεις στην παλέτα εντολών",
  "describeCommand.answeredBy": "Απαντά",
  "describeCommand.sendsOnlyWhatYouTyped":
    "Στέλνει στο {displayName} μόνο όσα πληκτρολογήσατε πιο πάνω, με μια οδηγία που ζητά μία γραμμή, χρησιμοποιώντας το πρώτο μοντέλο που απαριθμεί. Agent που μπορούν να ενεργούν δεν προσφέρονται εδώ. Η λίστα διαβάστηκε όταν άνοιξε αυτό το πλαίσιο.",
  "describeCommand.asking": "Ερώτηση στο {displayName}.",
  "describeCommand.didNotGiveALine": "Το {displayName} δεν έδωσε γραμμή: {reason}",
  "describeCommand.enterAsksEnterFillsThe":
    "Το Enter ρωτά. Το ⌘Enter γεμίζει την προτροπή με τη γραμμή ως πληκτρολογημένο κείμενο. Δεν στέλνεται Return μαζί της. Ισχύουν οι συντομεύσεις πλήκτρων του shell σας.",
  "describeCommand.noModelEndpointAnsweredSo":
    "Δεν απάντησε κανένα endpoint μοντέλου, οπότε δεν υπάρχει ποιον να ρωτήσετε.",
  "describeCommand.typeWhatTheCommandShould": "Πρώτα πληκτρολογήστε τι πρέπει να κάνει η εντολή.",
  "describeCommand.alreadyAsking": "Γίνεται ήδη ερώτηση στο {displayName}.",
  "describeCommand.ask": "Ερώτηση",
  "describeCommand.thereIsNoLineTo": "Δεν υπάρχει ακόμη γραμμή να μπει: ρωτήστε πρώτα.",
  "describeCommand.fillThePrompt": "Να μπει στην προτροπή",
  "describeCommand.close": "Κλείσιμο",
  "directoryJump.thereIsNoPaneTo": "Δεν υπάρχει πλαίσιο του οποίου να αλλάξει ο κατάλογος.",
  "directoryJump.jumpToADirectory": "Μετάβαση σε κατάλογο",
  "directoryJump.everyDirectoryAPaneHas": "Κάθε κατάλογος όπου βρέθηκε ένα πλαίσιο",
  "directoryJump.directoryQuery": "Ερώτημα καταλόγου",
  "directoryJump.noDirectoryYouHaveVisited":
    "Κανένας κατάλογος που έχετε επισκεφθεί δεν ταιριάζει με «{query}».",
  "directoryJump.directoriesAppearHereAsYou": "Οι κατάλογοι εμφανίζονται εδώ καθώς κάνετε cd σε αυτούς.",
  "directoryJump.closeBelow": "Το κλείσιμο πιο κάτω",
  "directoryJump.returnsToThePane": "επιστρέφει στο πλαίσιο.",
  "directoryJump.directories": "Κατάλογοι",
  "directoryJump.thisDirectoryNoLongerExists": "Αυτός ο κατάλογος δεν υπάρχει πια",
  "directoryJump.goneClickToForget": "χάθηκε: κάντε κλικ για να ξεχαστεί",
  "directoryJump.visits": "{n, plural, one {# επίσκεψη} other {# επισκέψεις}}",
  "directoryJump.rankedByHowOftenYou":
    "Κατατάσσονται κατά το πόσο συχνά και πόσο πρόσφατα πηγαίνετε εκεί, και μετά κατά όσα πληκτρολογήσατε. Γεμίζει",
  "directoryJump.andLeavesTheReturnTo":
    "και αφήνει το Return σε εσάς. Δεν στέλνεται Return μαζί του. Ισχύουν οι συντομεύσεις πλήκτρων του shell σας.",
  "directoryJump.close": "Κλείσιμο",
  "fileExplorer.nothingHere": "Δεν υπάρχει τίποτα εδώ.",
  "fileExplorer.dotfilesAreHidden": "Τα dotfile είναι κρυμμένα.",
  "fileExplorer.dotfiles": "Dotfile",
  "fileExplorer.aboveListsThem": "πιο πάνω τα εμφανίζει.",
  "fileExplorer.ignoredEntriesMayBeWithheld": "Οι καταχωρίσεις που αγνοούνται ίσως δεν εμφανίζονται.",
  "fileExplorer.ignored": "Αγνοούμενα",
  "fileExplorer.newTabInTheCommand": "Η Νέα καρτέλα στην παλέτα εντολών",
  "fileExplorer.opensAShellHere": "ανοίγει ένα shell εδώ.",
  "gitPanel.thisProjectIsNotA": "Αυτό το έργο δεν είναι git repository.",
  "gitPanel.stageAll": "Stage όλων",
  "gitPanel.unstageAll": "Unstage όλων",
  "gitPanel.tervinNeverCommitsOnYour":
    "Το Tervin δεν κάνει ποτέ commit για λογαριασμό σας. Το Review δείχνει ακριβώς τι άλλαξε, και κάνει commit και push όταν το πατήσετε.",
  "gitPanel.conflicted": "Με σύγκρουση",
  "gitPanel.staged": "Σε stage",
  "gitPanel.unstaged": "Εκτός stage",
  "gitPanel.untracked": "Χωρίς παρακολούθηση",
  "gitPanel.detachedHead": "detached HEAD",
  "gitPanel.noBranch": "χωρίς branch",
  "gitPanel.committingNowMeansSomethingDifferent":
    "{operationInProgress}. Ένα commit τώρα σημαίνει κάτι διαφορετικό από ένα κανονικό commit.",
  "hostCopy.cancel": "Ακύρωση",
  "keptShells.cancel": "Ακύρωση",
  "keyReference.noActionAndNoChord":
    "Καμία ενέργεια και κανένας συνδυασμός δεν ταιριάζει με «{query}». Εδώ απαριθμούνται οι συνδυασμοί του ίδιου του Tervin. Ένα πλήκτρο στο οποίο απαντά το shell δεν είναι ένας από αυτούς.",
  "launchModal.agentProfile": "Προφίλ agent",
  "launchModal.agentProfile2": "Προφίλ agent{lane}",
  "launchModal.selectAnAgentProfile": "Επιλέξτε προφίλ agent",
  "launchModal.profiles": "Προφίλ",
  "launchModal.model": "Μοντέλο",
  "launchModal.thisRuntimePublishesNoModel":
    "Αυτό το runtime δεν δημοσιεύει λίστα μοντέλων. Η εκκίνηση χρησιμοποιεί το μοντέλο του ίδιου του προφίλ ή την προεπιλογή του runtime.",
  "launchModal.model2": "Μοντέλο{lane}",
  "launchModal.selectAModel": "Επιλέξτε μοντέλο",
  "launchModal.models": "Μοντέλα",
  "launchModal.effort": "Effort{lane}",
  "launchModal.selectAnEffort": "Επιλέξτε effort",
  "launchModal.efforts": "Effort",
  "launchModal.conversationalThisRuntimeWritesNo": "Συνομιλιακό: αυτό το runtime δεν γράφει αρχεία.",
  "launchModal.permissionMode": "· λειτουργία αδειών {permissionMode}",
  "launchModal.everyCheckHeld": "πέρασε κάθε έλεγχος",
  "launchModal.observedAtThrough": "{level}, παρατηρήθηκε σε {evidence} μέσω {destination}",
  "launchModal.configuredNotYetObserved": "ρυθμίστηκε, δεν έχει παρατηρηθεί ακόμη: {note}",
  "launchModal.configuredNotYetObserved2": "ρυθμίστηκε, δεν έχει παρατηρηθεί ακόμη",
  "launchModal.image": "Image",
  "launchModal.docker": "Docker",
  "launchModal.network": "Δίκτυο",
  "launchModal.agentInTheImage": "Agent στο image",
  "launchModal.whichPrinted": ", το οποίο τύπωσε: {agentInImage}",
  "launchModal.git": "Git",
  "launchModal.gate": "Gate",
  "launchModal.widensReach": "Διευρύνει την εμβέλεια",
  "launchModal.isolationLevel": "Επίπεδο απομόνωσης",
  "launchModal.asTheRulesSay": "όπως λένε οι κανόνες",
  "launchModal.nowRunsIn": "Το {name} εκτελείται τώρα ως {levelWord}, σε {tier}",
  "launchModal.noRoleIn": "χωρίς ρόλο, σε {tier}",
  "launchModal.thePermissionLevelPermissionMode":
    "Το επίπεδο αδειών, η λειτουργία αδειών, τα mount ή η απομόνωση άλλαξαν αφού σχεδιάστηκε αυτή η προεπισκόπηση: {held}. Διαβάστε τα ξανά πριν την εκκίνηση.",
  "launchModal.theLaunchAttemptIsStill": "Η προσπάθεια εκκίνησης δεν έχει επιστρέψει ακόμη.",
  "launchModal.waitingForTheLaunchPreview": "Αναμονή για την προεπισκόπηση της εκκίνησης.",
  "launchModal.thePromptChangedAfterThis":
    "Το prompt άλλαξε αφού σχεδιάστηκε αυτή η προεπισκόπηση. Διαβάστε το ξανά πριν την εκκίνηση.",
  "launchModal.theRolesToolsChangedAfter":
    "Τα εργαλεία του ρόλου άλλαξαν αφού σχεδιάστηκε αυτή η προεπισκόπηση. Διαβάστε τα ξανά πριν την εκκίνηση.",
  "launchModal.startArenaRun": "Έναρξη Arena run",
  "launchModal.startAgentRun": "Έναρξη run agent",
  "launchModal.readPreviewAgain": "Νέα ανάγνωση της προεπισκόπησης",
  "launchModal.startingTheReviewedLaunchAttempt": "Έναρξη της προσπάθειας εκκίνησης που αξιολογήσατε…",
  "launchModal.readingTheLaunchPreview": "Ανάγνωση της προεπισκόπησης εκκίνησης…",
  "launchModal.baseBranch": "Βασικό branch",
  "launchModal.mainOrAnotherLocalBranch": "main ή άλλο τοπικό branch",
  "launchModal.lanes": "Λωρίδες",
  "launchModal.eachLaneIsASeparate":
    "Κάθε λωρίδα είναι ξεχωριστός agent που χρησιμοποιεί το δικό του όριο χρήσης, σε δικό του checkout, και του στέλνεται το ίδιο prompt. Διαλέγετε έναν στο Review. Οι άλλοι κρατούνται μέχρι την ετυμηγορία σας.",
  "launchModal.lane": "Λωρίδα {letter}",
  "launchModal.lane2": ", λωρίδα {letter}",
  "launchModal.roleRecordedOnTheTask": "Ο ρόλος που καταγράφεται στο Task",
  "launchModal.noRolesAreDefinedIn":
    "Δεν έχουν οριστεί ρόλοι σε αυτό το έργο, οπότε αυτή η εκκίνηση δεν καταγράφει κανέναν. Ορίζονται στις Ρυθμίσεις → Για προχωρημένους → Ρόλοι.",
  "launchModal.role": "Ρόλος",
  "launchModal.selectABaseBranch": "Επιλέξτε βασικό branch",
  "launchModal.localBranches": "Τοπικά branch",
  "launchModal.branch": "Branch",
  "launchModal.whereItRuns": "Πού εκτελείται",
  "launchModal.thisMachine2": "Αυτός ο υπολογιστής",
  "launchModal.hostsInYourSshConfig": "Host στη διαμόρφωση ssh σας",
  "launchModal.repositoryPathOn": "Διαδρομή repository στο {alias}",
  "launchModal.nothingIsSentToUntil": "Δεν στέλνεται τίποτα στο {alias} μέχρι να πατήσετε Εκκίνηση agent.",
  "launchModal.isolation": "Απομόνωση",
  "launchModal.unavailable": "Μη διαθέσιμο",
  "launchModal.mounts": "Mount: {mounts}",
  "launchModal.codeGraph": "Γράφημα κώδικα",
  "launchModal.giveThisAgentProofmeshsCode":
    "Δώστε σε αυτόν τον agent τα εργαλεία γραφήματος κώδικα του Proofmesh (μόνο ανάγνωση, τοπικά)",
  "launchModal.adds": "Προσθέτει: {adds}",
  "launchModal.baseCommit": "Βασικό commit",
  "launchModal.worktree": "Worktree",
  "launchModal.mounts2": "Mount",
  "launchModal.none": "Κανένα",
  "launchModal.writesInTheWorktree": "Γράφει στο worktree",
  "launchModal.costBasis": "Βάση κόστους",
  "launchModal.mergeApproval": "Έγκριση merge",
  "launchModal.host": "Host",
  "launchModal.repositoryThere": "Repository εκεί",
  "launchModal.tmuxSession": "συνεδρία tmux",
  "launchModal.commandLine": "Γραμμή εντολών",
  "launchModal.launchOnAHost": "Εκκίνηση σε host: {note}",
  "launchModal.scriptSentToShOn": "Script που στάλθηκε στο sh στο {alias}",
  "launchModal.promptSentToEveryLane": "Prompt που στάλθηκε σε κάθε λωρίδα",
  "launchModal.promptSentToTheAgent": "Prompt που στάλθηκε στον agent",
  "launchModal.readTheNewPrompt": "Ανάγνωση του νέου prompt",
  "launchModal.readTheNewTools": "Ανάγνωση των νέων εργαλείων",
  "launchModal.readTheNewRestrictions": "Ανάγνωση των νέων περιορισμών",
  "launchModal.cancel": "Ακύρωση",
  "launchModal.launchAgents": "Εκκίνηση {others} agent",
  "launchModal.launchAgent": "Εκκίνηση agent",
  "markdownView.viewing": "Προβολή του {path}",
  "markdownView.savedBytesTo": "Αποθηκεύτηκαν {bytes} byte στο {path}. {unformatted}",
  "markdownView.thisFileIsEmpty": "Αυτό το αρχείο είναι κενό.",
  "markdownView.switchTo": "Μετάβαση σε",
  "markdownView.edit": "Επεξεργασία",
  "markdownView.toPutTheFirstLine": "για να βάλετε την πρώτη γραμμή σε αυτό.",
  "markdownView.nothingCanBeAddedTo": "Δεν μπορεί να προστεθεί τίποτα σε αυτό εδώ: {notWritable}",
  "markdownView.imageNotLoaded": "[η εικόνα δεν φορτώθηκε",
  "notebook.isStillBeingSavedIt": "Το {path} αποθηκεύεται ακόμη. Ανοίγει όταν ολοκληρωθεί.",
  "notebook.wroteBytesTo": "Γράφτηκαν {bytes} byte στο {path}.",
  "notebook.noRunsOutputWentInto": "Η έξοδος κανενός run δεν μπήκε σε αυτό.",
  "notebook.whatRunsPrintedIsIn":
    "{n, plural, one {Όσα τύπωσε # run είναι} other {Όσα τύπωσαν # run είναι}} στο αρχείο.",
  "notebook.recordedRunsAreNamedIn":
    "{n, plural, one {# καταγεγραμμένο run κατονομάζεται σε αυτό χωρίς έξοδο, επειδή αυτός ο υπολογιστής δεν έχει όσα τύπωσε.} other {# καταγεγραμμένα run κατονομάζονται σε αυτό χωρίς έξοδο, επειδή αυτός ο υπολογιστής δεν έχει όσα τύπωσαν.}}",
  "notebook.thereIsNoPaneTo": "Δεν υπάρχει πλαίσιο όπου να εκτελεστεί ένα κελί.",
  "notebook.thisCellReadsHereAnd":
    "Αυτό το κελί γράφει «{command}» εδώ και το αρχείο έχει τώρα «{command2}». Δεν υποβλήθηκε τίποτα. Αποθηκεύστε αυτό το σημειωματάριο ή ανοίξτε το ξανά για να δείτε τι έχει το αρχείο.",
  "notebook.notebooks": "Σημειωματάρια",
  "notebook.tervinNotebooksIn": ".tervin/notebooks/ στο {projectRoot}",
  "notebook.close": "Κλείσιμο",
  "notebook.isStillBeingSavedSo":
    "Το {path} αποθηκεύεται ακόμη, οπότε δεν δημιουργήθηκε σημειωματάριο με αυτό το όνομα.",
  "notebook.readingThisProjectsNotebooks": "Ανάγνωση των σημειωματαρίων αυτού του έργου…",
  "notebook.thisProjectHasNoNotebooks": "Αυτό το έργο δεν έχει σημειωματάρια.",
  "notebook.newNotebook": "Νέο σημειωματάριο",
  "notebook.belowWritesOneAMarkdown": "πιο κάτω γράφει ένα: ένα αρχείο markdown στο",
  "notebook.committedToTheRepositoryHolding":
    ", με commit στο repository, που περιέχει πεζό κείμενο και κελιά εντολών που εκτελούνται ένα κάθε φορά.",
  "notebook.commands": "{n, plural, one {# εντολή} other {# εντολές}}",
  "notebook.runs": "{n, plural, one {# run} other {# run}}",
  "notebook.recorded": "καταγεγραμμένα",
  "notebook.discoveryStoppedAtItsCap":
    "Η ανακάλυψη σταμάτησε στο όριό της, οπότε αυτό είναι μέρος όσων υπάρχουν εκεί και όχι όλα.",
  "notebook.newNotebookName": "Όνομα νέου σημειωματαρίου",
  "notebook.typeANameFirst": "Πρώτα πληκτρολογήστε ένα όνομα.",
  "notebook.thisNotebookHasNotBeen":
    "Αυτό το σημειωματάριο δεν έχει γραφτεί ακόμη. Ένα κελί εκτελείται όπως το έχει το αρχείο, οπότε πρώτα αποθηκεύστε το.",
  "notebook.hasNotFinishedTervinFollows":
    "Το «{name}» δεν έχει τελειώσει. Το Tervin ακολουθεί μία ακολουθία κάθε φορά.",
  "notebook.theFocusedPaneHasNo":
    "Στο εστιασμένο πλαίσιο δεν εκτελείται shell, οπότε δεν υπάρχει πού να υποβληθεί μια εντολή.",
  "notebook.olderRunReferencesWere":
    "{n, plural, one {# παλιότερη αναφορά run} other {# παλιότερες αναφορές run}}",
  "notebook.droppedANotebookKeepsThe":
    "αφαιρέθηκαν: ένα σημειωματάριο κρατά τις λίγες πιο πρόσφατες ανά κελί. Τα ίδια τα Block είναι ακόμη στο ιστορικό.",
  "notebook.line": "Γραμμή {line}: {detail}",
  "notebook.thisNotebookIsEmpty": "Αυτό το σημειωματάριο είναι κενό.",
  "notebook.edit": "Επεξεργασία",
  "notebook.belowAddsProseAndCommand":
    "πιο κάτω προσθέτει πεζό κείμενο και κελιά εντολών. Ένα κελί είναι μία εντολή, που εκτελείται μία κάθε φορά.",
  "notebook.thisNotebookHasNotBeen2":
    "Αυτό το σημειωματάριο δεν έχει γραφτεί ακόμη. Η εξαγωγή είναι του αρχείου, οπότε πρώτα αποθηκεύστε το.",
  "notebook.exportToAFile": "Εξαγωγή σε αρχείο",
  "notebook.includeWhatEachRunPrinted": "Να περιληφθούν όσα τύπωσε κάθε run",
  "notebook.exportWritesTheMarkdownWhere":
    "Η Εξαγωγή γράφει το markdown όπου της δείξετε σε αυτόν τον υπολογιστή. Δεν στέλνεται τίποτα πουθενά.",
  "notebook.thisPutsWhatEachRun":
    "Αυτό βάζει όσα τύπωσε κάθε run στο εξαγόμενο αρχείο. Η έξοδος συνήθως έχει token, όνομα host ή αρχικό κατάλογο. Το σημειωματάριο με commit δεν τα περιέχει ποτέ.",
  "notebook.whatEachRunPrintedStays":
    "Όσα τύπωσε κάθε run μένουν στο ιστορικό των Block και δεν είναι στο αρχείο.",
  "notebook.theExportIsTheFile":
    "Η εξαγωγή είναι το αρχείο στον δίσκο, οπότε τίποτα μη αποθηκευμένο εδώ δεν είναι σε αυτήν.",
  "notebook.notWrittenYetSavingRecords":
    "Δεν έχει γραφτεί ακόμη. Η αποθήκευση καταγράφει το πεζό κείμενο και μια αναφορά σε κάθε run: το id του Block του, τον κωδικό εξόδου και την ώρα. Ποτέ την έξοδό του.",
  "notebook.aCellIsPutTo":
    "Ένα κελί περνά από το Tervin Rules, πληκτρολογείται στην προτροπή του εστιασμένου πλαισίου και στέλνεται. Όσα τυπώνει μένουν στο ιστορικό των Block.",
  "notebook.nothingHereDiffersFromThe": "Τίποτα εδώ δεν διαφέρει από το αρχείο.",
  "notebook.saving": "Αποθήκευση…",
  "notebook.save": "Αποθήκευση",
  "notebook.cancel": "Ακύρωση",
  "notebook.run": "Εκτέλεση",
  "notebook.ranJustNow": "Εκτελέστηκε μόλις τώρα: {status}",
  "notebook.exit": "· έξοδος {exitCode}",
  "notebook.notInTheFileUntil": ". Όχι στο αρχείο μέχρι να αποθηκεύσετε.",
  "notebook.recordedHere": "Καταγεγραμμένα εδώ:",
  "notebook.blockIsNotInThis":
    "Το Block {blockId} δεν είναι στο ιστορικό αυτού του υπολογιστή, οπότε δεν μπορεί να εμφανιστεί τι τύπωσε. Το run ίσως έγινε σε άλλον υπολογιστή και έφτασε εδώ με το αρχείο.",
  "notebook.showAllBytes": "Εμφάνιση και των {outputBytes} byte",
  "notebook.commandCell": "Κελί εντολής",
  "notebook.runsRecorded": "· {n, plural, one {# run} other {# run}} καταγεγραμμένα",
  "notebook.remove": "Αφαίρεση",
  "notebook.addProse": "Προσθήκη πεζού κειμένου",
  "notebook.addCommandCell": "Προσθήκη κελιού εντολής",
  "notebook.theFileIsMarkdownProse":
    "Το αρχείο είναι markdown: το πεζό κείμενο γράφεται ως markdown και κάθε κελί εντολής είναι ένα fenced block που το Tervin σημειώνει ως εκτελέσιμο. Μένει αναγνώσιμο σε κάθε πρόγραμμα επεξεργασίας και σε pull request.",
  "paneTree.remote": "απομακρυσμένο",
  "paneTree.processExitedClosesThisPane":
    "Η διεργασία τερματίστηκε. Το {closeChord} κλείνει αυτό το πλαίσιο.",
  "paneTree.processExited": "Η διεργασία τερματίστηκε.",
  "paneTree.resizePanes": "Αλλαγή μεγέθους πλαισίων",
  "partnerSheet.reported": "{command}: ανέφερε {passed}",
  "pasteHistory.thereIsNoPaneTo": "Δεν υπάρχει πλαίσιο όπου να γίνει επικόλληση.",
  "pasteHistory.pasteHistory": "Ιστορικό επικόλλησης",
  "pasteHistory.searchWhatYouCopiedOr": "Αναζητήστε όσα αντιγράψατε ή επικολλήσατε εδώ",
  "pasteHistory.searchPasteHistory": "Αναζήτηση στο ιστορικό επικόλλησης",
  "pasteHistory.pasteHistoryIsSwitchedOff":
    "Το ιστορικό επικόλλησης είναι απενεργοποιημένο στις Ρυθμίσεις, οπότε δεν κρατείται τίποτα.",
  "pasteHistory.settingsUnderMoreInThe": "Οι Ρυθμίσεις, στο Περισσότερα της πλαϊνής στήλης,",
  "pasteHistory.opensTheSettingThatSwitches": "ανοίγει τη ρύθμιση που το ενεργοποιεί ξανά.",
  "pasteHistory.nothingYouCopiedOrPasted":
    "Τίποτα που αντιγράψατε ή επικολλήσατε εδώ δεν ταιριάζει με «{query}».",
  "pasteHistory.whatYouCopyOrPaste":
    "Όσα αντιγράφετε ή επικολλάτε μέσα στο Tervin εμφανίζονται εδώ. Όσα αντιγράφονται σε άλλη εφαρμογή όχι: το Tervin δεν μπορεί να διαβάσει το πρόχειρο του συστήματος και δεν το παρακολουθεί.",
  "pasteHistory.closeBelow": "Το κλείσιμο πιο κάτω",
  "pasteHistory.returnsToThePane": "επιστρέφει στο πλαίσιο.",
  "pasteHistory.pasteHistoryEntries": "Καταχωρίσεις ιστορικού επικόλλησης",
  "pasteHistory.enterPastesItAtThe":
    "Το Enter το επικολλά στην προτροπή του πλαισίου όπως θα έκανε το ⌘V. Δεν στέλνεται Return μαζί του. Κρατείται μόνο στη μνήμη, έως {pASTEHISTORYCAP} καταχωρίσεις, και χάνεται όταν τερματίζεται το Tervin.",
  "pasteHistory.forgetEveryEntryNowRather": "Ξεχάστε κάθε καταχώριση τώρα και όχι στον τερματισμό",
  "pasteHistory.clear": "Καθαρισμός",
  "pasteHistory.close": "Κλείσιμο",
  "pathComplete.couldNotCompletePaths": "Δεν ήταν δυνατή η συμπλήρωση διαδρομών: {error}",
  "pathComplete.noFileMatchesTheIndex":
    "Κανένα αρχείο δεν ταιριάζει με «{query}». Το ευρετήριο διασχίζει το ανοιχτό έργο και σέβεται το .gitignore.",
  "pathComplete.typeToSearchTheProjects":
    "Πληκτρολογήστε για αναζήτηση στα αρχεία του έργου. Το ευρετήριο διασχίζει το ανοιχτό έργο και σέβεται το .gitignore.",
  "pathComplete.fileCompletions": "Συμπληρώσεις αρχείων",
  "projectInstructions.cursorRules": "Κανόνες Cursor",
  "projectInstructions.copilotInstructions": "Οδηγίες Copilot",
  "projectInstructions.windsurfRules": "Κανόνες Windsurf",
  "projectInstructions.clineRules": "Κανόνες Cline",
  "projectInstructions.aLocalModel": "Ένα τοπικό μοντέλο",
  "projectInstructions.couldNotReadTheProject": "Δεν ήταν δυνατό να διαβαστεί το έργο: {error}",
  "projectInstructions.lookingForInstructionFiles": "Αναζήτηση αρχείων οδηγιών…",
  "projectInstructions.instructionsInForce": "Οδηγίες που ισχύουν",
  "projectInstructions.readingAs": "Ανάγνωση ως",
  "projectInstructions.runtimeToReportReadershipFor": "Runtime για το οποίο να αναφερθεί τι διαβάζει",
  "projectInstructions.noInstructionFilesHere": "Δεν υπάρχουν αρχεία οδηγιών εδώ.",
  "projectInstructions.theNestedSearchWasCapped":
    "Η αναζήτηση στους υποφακέλους περιορίστηκε. Ίσως υπάρχουν και άλλα βαθύτερα στο δέντρο. Οι περισσότεροι agent διαβάζουν ένα AGENTS.md στη ρίζα του έργου.",
  "projectInstructions.anAgentsMdYouCommit":
    "Ένα AGENTS.md που κάνετε commit στη ρίζα του έργου διαβάζεται από τους περισσότερους agent, όπως το Claude Code και το Codex. Το Tervin απαριθμεί τι υπάρχει και δεν γράφει τίποτα από αυτά.",
  "projectInstructions.personalNotCommitted": "· προσωπικό, χωρίς commit",
  "projectInstructions.theNestedSearchWasCapped2":
    "Η αναζήτηση στους υποφακέλους περιορίστηκε, οπότε ίσως υπάρχουν περισσότερα.",
  "projectInstructions.mcpServers": "Server MCP",
  "projectInstructions.configuredInOtherToolsFiles":
    "Ρυθμισμένοι σε αρχεία άλλων εργαλείων. Μόνο ονόματα: το Tervin δεν διαβάζει εδώ την εντολή ή το περιβάλλον ενός server.",
  "projectInstructions.couldNotBeParsed": "δεν ήταν δυνατό να αναλυθεί: {error}",
  "projectInstructions.noServersConfigured": "δεν έχουν ρυθμιστεί server",
  "projectInstructions.couldBeAdopted": "Μπορούν να υιοθετηθούν",
  "projectInstructions.tervinSuppliesMcpServersTo":
    "Το Tervin δίνει server MCP στους agent ACP, που δεν έχουν δική τους διαμόρφωση. Η αντιγραφή ενός προσθέτει εργαλεία σε έναν agent, οπότε δεν υιοθετείται τίποτα αυτόματα: επιλέξτε τον στις Ρυθμίσεις, Agents, server MCP για agent ACP.",
  "projectInstructions.from": "από {source}",
  "projectInstructions.tervinAlreadyHasThisName": "· το Tervin έχει ήδη αυτό το όνομα",
  "projectInstructions.ignoredIsPresent": "αγνοείται, υπάρχει {beside}",
  "projectInstructions.readAfterWorkspaceTrust": "διαβάζεται μετά την εμπιστοσύνη στο workspace",
  "projectInstructions.inForce": "σε ισχύ",
  "projectInstructions.afterTrust": "μετά την εμπιστοσύνη",
  "projectInstructions.thisRuntimeDoesNotRead": "Αυτό το runtime δεν διαβάζει αυτό το αρχείο.",
  "projectInstructions.notRead": "δεν διαβάζεται",
  "projectInstructions.thisRuntimeReadsNoInstruction":
    "Αυτό το runtime δεν διαβάζει αρχεία οδηγιών, οπότε το Tervin μπορεί να περάσει το κείμενο. Όχι αυτόματα: αλλάζει ό,τι ειπώθηκε στον agent.",
  "projectInstructions.tervinCanPassIn": "Το Tervin μπορεί να περάσει",
  "projectInstructions.tervinHasNoVerifiedEntry":
    "Το Tervin δεν έχει επαληθευμένη καταχώριση για αυτό το runtime. Ίσως διαβάζει αυτό το αρχείο ή το αγνοεί, και μια εικασία θα ήταν χειρότερη από το να το πει.",
  "projectInstructions.unknown": "άγνωστο",
  "projectInstructions.claudeCodeHardcodesClaudeMd":
    "Το Claude Code έχει σταθερή ανακάλυψη για CLAUDE.md / AGENTS.md (επαληθεύτηκε στην 2.1.352)",
  "projectInstructions.codexReadsAgentsMdAs": "Το Codex διαβάζει το AGENTS.md ως αρχείο οδηγιών του",
  "projectInstructions.museReadsAgentsMdOr":
    "Το Muse διαβάζει το AGENTS.md, ή το CLAUDE.md όπου δεν υπάρχει AGENTS.md δίπλα του, και μόνο αφού εμπιστευτείτε το workspace στο Muse (παρατηρήθηκε στην 1.5.5)",
  "projectInstructions.geminiCliReadsGeminiMd": "Το Gemini CLI διαβάζει το GEMINI.md ως αρχείο context του",
  "projectInstructions.cursorReadsCursorrulesAndCursor":
    "Το Cursor διαβάζει τα .cursorrules και .cursor/rules/",
  "projectInstructions.copilotReadsGithubCopilotInstructions":
    "Το Copilot διαβάζει το .github/copilot-instructions.md",
  "projectInstructions.claudeCodeLoadsAgentsMd":
    "Το Claude Code φορτώνει το AGENTS.md από μόνο του μόνο όπου το έργο δεν έχει CLAUDE.md ή CLAUDE.local.md (από την 2.1.277. επαληθεύτηκε στην 2.1.352). Ένα CLAUDE.md που εισάγει το @AGENTS.md, ή η ρύθμιση instructionFiles του Claude, το φορτώνει και πάλι, και το Tervin δεν διαβάζει κανένα από τα δύο",
  "projectInstructions.museReadsOneFilePer":
    "Το Muse διαβάζει ένα αρχείο ανά φάκελο, και το AGENTS.md προηγείται του CLAUDE.md (παρατηρήθηκε στην 1.5.5)",
  "projectInstructions.yourHomeDirectorySoEvery": "ο αρχικός σας κατάλογος, άρα κάθε έργο",
  "projectInstructions.projectRoot": "ρίζα του έργου",
  "promptHistory.keptTheLastDaysOf":
    "Κρατήθηκαν οι τελευταίες {days} ημέρες του ιστορικού agent και αφαιρέθηκαν {n} παλιότερα συμβάντα. Οι καταχωρίσεις ελέγχου που είναι παλιότερες διαγράφονται στο παρασκήνιο. Τα Block δεν πειράχτηκαν.",
  "promptHistory.agentHistoryAndTheAudit":
    "Το ιστορικό agent και το αρχείο ελέγχου θα κρατούνται επ' αόριστον.",
  "promptHistory.agentHistoryIsKeptFor":
    "Το ιστορικό agent κρατείται για {days} ημέρες, και τίποτα δεν ήταν αρκετά παλιό για αφαίρεση. Οι καταχωρίσεις ελέγχου που είναι παλιότερες διαγράφονται στο παρασκήνιο.",
  "promptHistory.prompts": "Prompt",
  "promptHistory.searching": "Αναζήτηση…",
  "promptHistory.noMatches": "Καμία αντιστοιχία",
  "promptHistory.nothingRecordedYet": "Δεν έχει καταγραφεί ακόμη τίποτα",
  "promptHistory.results": "{n, plural, one {# αποτέλεσμα} other {# αποτελέσματα}}",
  "promptHistory.searchWhatYouAskedAnd": "Αναζητήστε τι ζητήσατε και τι απάντησαν οι agent",
  "promptHistory.searchPrompts": "Αναζήτηση prompt",
  "promptHistory.nothingMatchesSearchCoversYour":
    "Δεν ταιριάζει τίποτα με «{query}». Η αναζήτηση καλύπτει τα prompt σας και τις απαντήσεις των agent.",
  "promptHistory.noAgentPromptsRecordedYet": "Δεν έχουν καταγραφεί ακόμη prompt agent.",
  "promptHistory.newThreadOnTheAgents": "Το Νέο Thread στην επιφάνεια Agents",
  "promptHistory.startsAThreadItsPrompts":
    "ξεκινά ένα Thread. Τα prompt και οι απαντήσεις του κρατούνται εδώ και αναζητούνται.",
  "promptHistory.projectThisWasAskedIn": "Το έργο στο οποίο ζητήθηκε",
  "promptHistory.copy": "Αντιγραφή",
  "promptHistory.loadThisPromptIntoThe":
    "Φόρτωση αυτού του prompt στο πεδίο μηνύματος του Agents. Δεν στέλνεται.",
  "promptHistory.reuse": "Επαναχρησιμοποίηση",
  "promptHistory.openThread": "Άνοιγμα Thread",
  "promptHistory.tervinCouldNotReadHow":
    "Το Tervin δεν μπόρεσε να διαβάσει πόσο κρατείται το ιστορικό agent, οπότε δεν σημειώνεται περίοδος πιο κάτω. Τίποτα δεν διαγράφεται από ρύθμιση που δεν μπορεί να διαβάσει. {retentionUnread}",
  "promptHistory.keepAgentHistoryFor": "Διατήρηση ιστορικού agent για",
  "promptHistory.neverDeleteAgentHistoryOr": "Να μη διαγράφεται ποτέ ιστορικό agent ή καταχωρίσεις ελέγχου",
  "promptHistory.deleteAgentEventsAndAudit":
    "Διαγραφή συμβάντων agent και καταχωρίσεων ελέγχου παλιότερων από {days} ημέρες",
  "promptHistory.thisCoversAgentHistorySaved":
    "Αυτό καλύπτει το ιστορικό agent, την αποθηκευμένη έξοδο πλαισίων και το αρχείο ελέγχου. Οι εντολές, και η έξοδος που καταγράφεται στα Block τους, κρατούνται.",
  "proofmeshFresh.proofmeshReadingHowCurrentIts":
    "Proofmesh: ανάγνωση του πόσο τρέχον είναι το στιγμιότυπό του.",
  "proofmeshFresh.stopKeepingItFresh": "Διακοπή της ενημέρωσής του",
  "proofmeshFresh.keepItFresh": "Να μένει ενημερωμένο",
  "proofmeshFresh.runs": "Εκτελεί: {command}",
  "proofmeshFresh.proofmeshSaid": "Το Proofmesh είπε: {last}",
  "savedCommands.thereIsNoPaneTo": "Δεν υπάρχει πλαίσιο όπου να σταλεί μια εντολή.",
  "savedCommands.fillIn": "Συμπληρώστε το {name}",
  "savedCommands.saveACommand": "Αποθήκευση εντολής",
  "savedCommands.savedCommands": "Αποθηκευμένες εντολές",
  "savedCommands.searchSavedCommands": "Αναζήτηση στις αποθηκευμένες εντολές",
  "savedCommands.searchSavedCommands2": "Αναζήτηση στις αποθηκευμένες εντολές",
  "savedCommands.nothingSavedMatches": "Τίποτα αποθηκευμένο δεν ταιριάζει με «{query}».",
  "savedCommands.nothingSavedYet": "Δεν έχει αποθηκευτεί ακόμη τίποτα.",
  "savedCommands.belowWritesOneWithThe": "πιο κάτω γράφει μία, με κατονομασμένα τα μέρη που αλλάζουν:",
  "savedCommands.toFill": "{n} προς συμπλήρωση",
  "savedCommands.forgetThisCommand": "Διαγραφή αυτής της εντολής",
  "savedCommands.forget": "Διαγραφή",
  "savedCommands.enterFillsThePromptWith":
    "Το Enter γεμίζει την προτροπή με την εντολή ως πληκτρολογημένο κείμενο. Δεν στέλνεται Return μαζί της. Ισχύουν οι συντομεύσεις πλήκτρων του shell σας.",
  "savedCommands.close": "Κλείσιμο",
  "savedCommands.thisIsWhatWillBe": "Αυτό θα πληκτρολογηθεί",
  "savedCommands.notFilledInOneWith":
    "Δεν συμπληρώθηκαν: {unfilled}. Ένα με προεπιλογή στέλνεται ως αυτή η προεπιλογή. Ένα χωρίς στέλνεται ως το placeholder του, όπως είναι γραμμένο.",
  "savedCommands.itIsTypedIntoThe":
    "Πληκτρολογείται στο πλαίσιο χωρίς Return. Ισχύουν οι συντομεύσεις πλήκτρων του shell σας.",
  "savedCommands.back": "Πίσω",
  "savedCommands.typeIntoThePane": "Πληκτρολόγηση στο πλαίσιο",
  "savedCommands.name": "Όνομα",
  "savedCommands.commandNameThePartsThat": "Εντολή. Κατονομάστε τα μέρη που αλλάζουν:",
  "savedCommands.or": "ή",
  "savedCommands.whatItDoesOptional": "Τι κάνει (προαιρετικό)",
  "savedCommands.noPartsToFillIn": "Δεν υπάρχουν μέρη προς συμπλήρωση. Πηγαίνει κατευθείαν στο πλαίσιο.",
  "savedCommands.youWillBeAskedFor": "Θα σας ζητηθούν: {unique}",
  "savedCommands.save": "Αποθήκευση",
  "savedPrompts.noPromptIsKeptYet": "Δεν κρατείται ακόμη κανένα prompt.",
  "savedPrompts.keepAPrompt": "Διατήρηση prompt",
  "savedPrompts.belowWritesOneWithThe": "πιο κάτω γράφει ένα, με κατονομασμένα τα μέρη που αλλάζουν:",
  "searchOverlay.n1LongCommand": "1 μακριά εντολή",
  "searchOverlay.longCommands": "{inPart} μακριές εντολές",
  "searchOverlay.searchedInPart": ", {result} αναζητήθηκαν μερικώς",
  "searchOverlay.noMatch": "καμία αντιστοιχία{inPart}",
  "searchOverlay.inCommands": "σε {commands} εντολές",
  "searchOverlay.andOnScreen": "{commands} και στην οθόνη",
  "searchOverlay.regularExpression": "Κανονική έκφραση",
  "searchOverlay.findInScrollback": "Εύρεση στο scrollback",
  "searchOverlay.findInTerminal": "Εύρεση στο terminal",
  "searchOverlay.noPane": "χωρίς πλαίσιο",
  "searchOverlay.matchCase": "Διάκριση πεζών-κεφαλαίων",
  "searchOverlay.wholeWord": "Ολόκληρη λέξη",
  "searchOverlay.previousMatch": "Προηγούμενη αντιστοιχία",
  "searchOverlay.previous": "Προηγούμενη (⇧⏎)",
  "searchOverlay.nextMatch": "Επόμενη αντιστοιχία",
  "searchOverlay.next": "Επόμενη (⏎)",
  "searchOverlay.closeFindInTerminal": "Κλείσιμο της εύρεσης στο terminal",
  "searchOverlay.closeEsc": "Κλείσιμο (Esc)",
  "terminalPane.onTheAlternateScreen": "στην εναλλακτική οθόνη",
  "terminalPane.aPaneWasReattachedIts":
    "Ένα πλαίσιο συνδέθηκε ξανά{boundary}. Η συνεδρία του εκτελείται ακόμη.",
  "terminalPane.notEverythingCameBack": "Δεν επέστρεψαν όλα: {missing}.",
  "terminalPane.blocksResumeAtItsShells":
    "Τα Block συνεχίζουν στην επόμενη προτροπή του shell του. Μια εντολή που ήδη εκτελείται δεν καταγράφεται.",
  "terminalPane.aCommandStartedInThis":
    "Μια εντολή ξεκίνησε σε αυτό το πλαίσιο χωρίς σημάδι τέλους προτροπής πριν από αυτήν. Τα Block καταγράφονται ακόμη. Το πλαίσιο δεν μπορεί να τα σχεδιάσει και η γραμμή που πληκτρολογείτε δεν διαβάζεται.",
  "terminalPane.aPromptWasDrawnHere":
    "Σχεδιάστηκε μια προτροπή εδώ και ακολούθησε έξοδος χωρίς σημάδι τέλους προτροπής ή εντολής ανάμεσά τους. Τίποτα σε αυτό το πλαίσιο δεν καταγράφεται ως Block.",
  "terminalPane.theShellAtThisPrompt":
    "Το shell σε αυτήν την προτροπή σημειώνει τις εντολές του, αλλά τα σημάδια δεν φέρουν την υπογραφή αυτού του πλαισίου, οπότε το Tervin δεν τα καταγράφει. Ανοίξτε ένα νέο πλαίσιο σε αυτόν τον υπολογιστή για Block.",
  "terminalPane.thisShellPrintedTheSecret":
    "Αυτό το shell τύπωσε το μυστικό που υπογράφει τα σημάδια του, οπότε το Tervin δεν καταγράφει τίποτα άλλο εδώ. Ανοίξτε ένα νέο πλαίσιο για Block.",
  "terminalPane.sshConfigResolvesTo": "Το `~/.ssh/config` επιλύει το {target} σε {configuredTarget}.",
  "terminalPane.blocksAreNotFormingIn":
    "Δεν σχηματίζονται Block σε αυτό το πλαίσιο: η `{command}` εκτελείται και δεν έχουν φτάσει σημάδια προτροπής από μέσα της.{resolved}",
  "terminalPane.thisPaneHasNoTerminal":
    "Αυτό το πλαίσιο δεν έχει ακόμη terminal, οπότε δεν υπάρχει τίποτα να υποδειχθεί.",
  "terminalPane.hintModeIsNotAvailable":
    "Η λειτουργία υποδείξεων δεν είναι διαθέσιμη όσο εκτελείται ένα πρόγραμμα πλήρους οθόνης: οι ετικέτες δεν μπορούν να σχεδιαστούν εκεί.",
  "terminalPane.noLinkPathOrHash": "Δεν υπάρχει σύνδεσμος, διαδρομή ή hash στην οθόνη αυτού του πλαισίου.",
  "terminalPane.thisPaneHasNoTerminal2":
    "Αυτό το πλαίσιο δεν έχει ακόμη terminal, οπότε δεν υπάρχει scrollback για μετακίνηση.",
  "terminalPane.viModeScrollbackIsNot":
    "Το scrollback σε λειτουργία vi δεν είναι διαθέσιμο όσο εκτελείται ένα πρόγραμμα πλήρους οθόνης: η εναλλακτική οθόνη δεν κρατά scrollback.",
  "terminalPane.theseRowsWereNotCaptured": "αυτές οι γραμμές δεν καταγράφηκαν",
  "terminalPane.thisShell": "αυτό το shell",
  "terminalPane.commandsInThisPaneWill":
    "Οι εντολές σε αυτό το πλαίσιο δεν θα καταγράφονται ως Block: το Tervin δεν έχει hook shell για το {shell}.",
  "terminalPane.lostTheConnectionToThe":
    "Χάθηκε η σύνδεση με τον επόπτη πλαισίων: {reason} Κάθε πλαίσιο που κρατούσε το λέει και προσφέρεται να ξαναψάξει τη συνεδρία του. Δεν αναφέρθηκε τίποτα ως τερματισμένο, επειδή δεν παρατηρήθηκε να τερματίζεται τίποτα.",
  "terminalPane.interactiveSession": "διαδραστική συνεδρία",
  "terminalPane.localPty": "τοπικό pty",
  "terminalPane.tmuxCcOverSsh": "tmux -CC πάνω από ssh",
  "terminalPane.on": "στο {host}: {cwd}",
  "terminalPane.alternateScreen": "εναλλακτική οθόνη",
  "terminalPane.aProgramIsPaintingThe":
    "Ένα πρόγραμμα ζωγραφίζει όλο το πλέγμα. Δεν καταγράφεται τίποτα όσο το κατέχει.",
  "terminalPane.sessionEnded": "η συνεδρία τελείωσε",
  "terminalPane.theProcessExitedNothingIs":
    "Η διεργασία τερματίστηκε. Δεν καταγράφεται τίποτα μέχρι να ξεκινήσει νέα συνεδρία.",
  "terminalPane.noSessionYet": "καμία συνεδρία ακόμη",
  "terminalPane.tervinAskedForASession": "Το Tervin ζήτησε μια συνεδρία εδώ και δεν έχει απαντηθεί.",
  "terminalPane.notRecordingCommands": "δεν καταγράφονται εντολές",
  "terminalPane.somePromptMarks": "μερικά σημάδια προτροπής",
  "terminalPane.shellIntegrationOn": "η ενσωμάτωση shell είναι ενεργή",
  "terminalPane.tervinsHookIsLoadedHere":
    "Το hook του Tervin είναι φορτωμένο εδώ, οπότε κάθε εντολή που αναφέρει γίνεται run.",
  "terminalPane.running": "{running} εκτελούνται",
  "terminalPane.thisPaneReachesBeyondThis":
    "Αυτό το πλαίσιο φτάνει πέρα από αυτόν τον υπολογιστή. Το Tervin δεν εκκίνησε τη μεταφορά, οπότε δεν μπορεί να την κατονομάσει.",
  "terminalPane.isRunningInThisPane":
    "Το {runtimeId} εκτελείται σε αυτό το πλαίσιο. Αυτό ανοίγει την καταγραφή του από το Tervin, «{title}».",
  "terminalPane.noBranch": "χωρίς branch",
  "terminalPane.readingInputItDoesNot":
    "Διαβάζει είσοδο που δεν εμφανίζει: η οθόνη δεν αποθηκεύεται, η μετάδοση κρατείται, η επικόλληση δεν διατηρείται",
  "terminalPane.searchScrollback": "Αναζήτηση στο scrollback",
  "terminalPane.noMatchFor": "Καμία αντιστοιχία για «{missed}»",
  "terminalPane.hjklMoveWBWords":
    "hjkl μετακίνηση · w b λέξεις · gg G άκρα · / αναζήτηση · n επόμενη · v V επιλογή · y αντιγραφή · Esc έξοδος",
  "terminalPane.finishedCommands": "· {finished} ολοκληρωμένες εντολές",
  "terminalPane.recordingIsPausedThisProgram":
    "Η καταγραφή είναι σε παύση: αυτό το πρόγραμμα κατέχει το πλέγμα",
  "terminalPane.nothingIsInterceptedWhileThis":
    "Δεν υποκλέπτεται τίποτα όσο είναι επάνω, και η λίστα των run επιστρέφει όταν φύγει.",
  "terminalPane.jumpToBottom": "Μετάβαση στο τέλος, {distance}",
  "terminalPane.jumpToBottom2": "Μετάβαση στο τέλος",
  "terminalPane.connecting": "Σύνδεση",
  "terminalPane.disconnected": "Αποσυνδέθηκε",
  "terminalPane.reconnect": "Νέα σύνδεση",
  "terminalPane.controlModeEnded": "Η λειτουργία ελέγχου τελείωσε",
  "terminalPane.nothingAboveIsUpdating": "{reason} Τίποτα πιο πάνω δεν ενημερώνεται. {ended}",
  "terminalPane.connections": "Συνδέσεις",
  "terminalPane.startingANewSession": "Έναρξη νέας συνεδρίας",
  "terminalPane.supervisorUnreachable": "Μη προσβάσιμος επόπτης",
  "terminalPane.whateverWasRunningHereIs":
    "Ό,τι εκτελούνταν εδώ δεν συνεχίζεται, και ίσως εκτελείται ακόμη όπου αυτό το παράθυρο δεν μπορεί να το δει.",
  "terminalPane.nothingAboveIsUpdatingThe":
    "{reason} Τίποτα πιο πάνω δεν ενημερώνεται. Η συνεδρία ίσως εκτελείται ακόμη όπου αυτό το παράθυρο δεν μπορεί να τη δει, οπότε δεν αναφέρεται τίποτα ως τερματισμένο. Η Επανασύνδεση τη ζητά από έναν επόπτη",
  "terminalPane.startsAFreshShell": "ξεκινά ένα νέο shell",
  "terminalPane.runs": "εκτελεί {hostCommand}",
  "terminalPane.newSessionLeavingWhateverWas":
    ". Η Νέα συνεδρία {hostCommand}, αφήνοντας ό,τι εκτελούνταν εκεί που βρίσκεται.",
  "terminalPane.reattach": "Επανασύνδεση",
  "terminalPane.newSession": "Νέα συνεδρία",
  "terminalPane.tervinNoLongerHasThe":
    "Το Tervin δεν έχει πια την εντολή που έφτανε στον host, οπότε δεν μπορεί να συνδεθεί ξανά. Ανοίξτε ξανά τον host από τις Συνδέσεις.",
  "terminalPane.ended": "Η {command} τελείωσε.",
  "terminalPane.exitedWithStatus": "Η {command} τερματίστηκε με κατάσταση {exitCode}.",
  "terminalPane.reconnectRunsItAgain": "{ended} Η Νέα σύνδεση την εκτελεί ξανά: {nEWSESSION}",
  "terminalPane.runningAgain": "Η {command} εκτελείται ξανά: {nEWSESSION}",
  "terminalPane.aNewShellOnThe":
    "ένα νέο shell στον host, κάτω από την έξοδο πιο πάνω. Η σύνδεση με το προηγούμενο τελείωσε, και τίποτα πιο πάνω δεν αποκαθίσταται.",
  "terminalPane.copy": "Αντιγραφή",
  "terminalPane.nothingSelected": "δεν έχει επιλεγεί τίποτα",
  "terminalPane.paste": "Επικόλληση",
  "terminalPane.selectAll": "Επιλογή όλων",
  "terminalPane.select": "Επιλογή {kind}",
  "terminalPane.openWithDefaultApplication": "Άνοιγμα με την προεπιλεγμένη εφαρμογή",
  "terminalPane.sendSelectionToAgent": "Αποστολή επιλογής σε agent",
  "terminalPane.searchInThisPane": "Αναζήτηση σε αυτό το πλαίσιο",
  "terminalPane.renamePane": "Μετονομασία πλαισίου",
  "terminalPane.clearTerminal": "Καθαρισμός terminal",
  "terminalPane.movePaneToTab": "Μετακίνηση πλαισίου στην καρτέλα: {tabDisplayTitle}",
  "terminalPane.confirmPaste": "Επιβεβαίωση επικόλλησης",
  "terminalPane.pasteLines": "Επικόλληση {lines} γραμμών;",
  "terminalPane.enablingBracketedPasteInYour":
    "Η ενεργοποίηση του bracketed paste στο shell σας αφαιρεί αυτήν την ερώτηση.",
  "terminalPane.cancel": "Ακύρωση",
  "terminalPane.confirmOpeningAPathOutside": "Επιβεβαίωση ανοίγματος διαδρομής έξω από το έργο",
  "terminalPane.openAPathOutsideThe": "Να ανοίξει διαδρομή έξω από το έργο;",
  "terminalPane.opensInTheEditorYou": "Ανοίγει στο πρόγραμμα επεξεργασίας που επιλέξατε στις Ρυθμίσεις.",
  "terminalPane.opensWithYourDefaultApplication":
    "Ανοίγει με την προεπιλεγμένη σας εφαρμογή για αυτό το αρχείο.",
  "terminalPane.open": "Άνοιγμα",
  "themeEditor.defaultTextInTheWell": "Προεπιλεγμένο κείμενο στο πλαίσιο",
  "themeEditor.cursor": "Δρομέας",
  "themeEditor.copy": "{name} αντίγραφο",
  "themeEditor.thisIsNotAPalette": "Αυτή δεν είναι ακόμη παλέτα.",
  "themeEditor.aSavedPaletteAlreadyHas":
    "Μια αποθηκευμένη παλέτα έχει ήδη το id {id}, και η αποθήκευση αυτής θα την αντικαθιστούσε. Δώστε σε αυτήν δικό της id ή ανοίξτε εκείνη την παλέτα και επεξεργαστείτε τη.",
  "themeEditor.writtenTo": "Γράφτηκε στο {path}",
  "themeEditor.theColoursOf": "τα χρώματα του {name}",
  "themeEditor.into": "στο {name}",
  "themeEditor.loadedFromNothingIsSaved":
    "{read}Φορτώθηκε {editing} από {picked}{editing2}. Δεν αποθηκεύεται τίποτα μέχρι να το αποθηκεύσετε.",
  "themeEditor.editing": "Επεξεργασία του {name}",
  "themeEditor.newPaletteFrom": "Νέα παλέτα από το {name}",
  "themeEditor.cancel": "Ακύρωση",
  "themeEditor.saveChanges": "Αποθήκευση αλλαγών",
  "themeEditor.saveAndApply": "Αποθήκευση και εφαρμογή",
  "themeEditor.name": "Όνομα",
  "themeEditor.id": "Id",
  "themeEditor.drawnFor": "Σχεδιασμένη για",
  "themeEditor.aDarkBackground": "Σκοτεινό φόντο",
  "themeEditor.aLightBackground": "Ανοιχτό φόντο",
  "themeEditor.saysWhatTheseHuesWere":
    "Λέει με βάση τι επιλέχθηκαν αυτές οι αποχρώσεις. Μια παλέτα σχεδιασμένη για ανοιχτή σελίδα διαβάζεται αχνά στο σκοτεινό terminal.",
  "themeEditor.note": "Σημείωση",
  "themeEditor.oneLineOnWhatThis": "Μία γραμμή για τον σκοπό αυτής της παλέτας. Εμφανίζεται στον επιλογέα.",
  "themeEditor.exportToAFile": "Εξαγωγή σε αρχείο",
  "themeEditor.importFromAFile": "Εισαγωγή από αρχείο…",
  "themeEditor.deleteConfirm": "Διαγραφή του {name} · επιβεβαίωση",
  "themeEditor.keepIt": "Να μείνει",
  "themeEditor.deletePalette": "Διαγραφή παλέτας",
  "themeEditor.previewTerminal": "Προεπισκόπηση · terminal {name}",
  "themeEditor.oneColourIsNotA":
    "Ένα χρώμα δεν είναι ακόμη τιμή hex, οπότε αυτή είναι η τελευταία πλήρης παλέτα.",
  "themeEditor.contrastCannotBeMeasuredUntil":
    "Η αντίθεση δεν μπορεί να μετρηθεί μέχρι κάθε χρώμα να είναι τιμή hex.",
  "themeEditor.whatTheWellIsRead":
    "αυτό μέσα από το οποίο διαβάζεται το πλαίσιο, όπου το WCAG AA είναι {aa}:1",
  "themeEditor.aProgramsOwnOutputUnreadable":
    "η έξοδος ενός προγράμματος, μη αναγνώσιμη κάτω από {aaLarge}:1",
  "themeEditor.contrast": "Αντίθεση",
  "themeEditor.aWarningNotABlock": "Προειδοποίηση, όχι φραγμός: η παλέτα αποθηκεύεται έτσι κι αλλιώς.",
  "themeEditor.ansiBlackIsExactlyThe":
    "το μαύρο ansi είναι ακριβώς το πλαίσιο, οπότε ένα πρόγραμμα που γεμίζει ένα μπλοκ με αυτό δεν ζωγραφίζει τίποτα",
  "themeEditor.measuredOnTheTerminalThe":
    "{name} · {ratio} · {ratio2} · μετρήθηκε στο terminal {name2}, αυτό που ισχύει",
  "themeEditor.paletteSlotsOnTheTerminal":
    "{n} θέσεις παλέτας στο terminal {name} · η πιο αδύναμη {name2} στο {ratio} · {n2} κάτω από το WCAG AA, κάτι συνηθισμένο για τις φωτεινές και τις αχνές θέσεις",
  "themeEditor.ansiBlackAFillRather":
    "μαύρο ansi · {ratio} · γέμισμα και όχι χρώμα κειμένου, οπότε μετριέται και δεν συνυπολογίζεται πιο πάνω",
  "themeEditor.swatch": "δείγμα {key}",
  "threadPanel.noThreadOpenDescribeA":
    "Δεν υπάρχει ανοιχτό Thread. Περιγράψτε μια εργασία στο πεδίο μηνύματος πιο κάτω και στείλτε τη με",
  "threadPanel.theSendButton": "το κουμπί Αποστολή",
  "threadPanel.nothingHasHappenedOnThis": "Δεν έχει συμβεί ακόμη τίποτα σε αυτό το Thread.",
  "threadPanel.typesThisAtTheFocused":
    "Το πληκτρολογεί στην προτροπή του εστιασμένου πλαισίου. Δεν στέλνεται Return μαζί του. Ισχύουν οι συντομεύσεις πλήκτρων του shell σας.",
  "threadPanel.plan": "Σχέδιο",
  "threadPanel.resume": "Συνέχιση",
  "threadPanel.tools": "Εργαλεία",
  "threadPanel.edits": "Επεξεργασίες",
  "threadPanel.gate": "Gate",
  "threadPanel.cost": "Κόστος",
  "threadRecord.inProgress": "σε εξέλιξη",
  "threadRecord.toDo": "προς εκτέλεση",
  "tmuxSessions.detach": "Αποσύνδεση",
  "tmuxSessions.cancel": "Ακύρωση",
  "tmuxSessions.attachAsTabs": "Σύνδεση ως καρτέλες",
  "triggers.newTrigger": "Νέο trigger",
  "triggers.yourTriggersCouldNotBe": "Τα trigger σας δεν ήταν δυνατό να διαβαστούν: {unavailable}",
  "triggers.readingYourTriggers": "Ανάγνωση των trigger σας…",
  "triggers.tervinStoresUpToTriggers":
    "Το Tervin αποθηκεύει έως {maxStored} trigger και αυτή η λίστα έχει ήδη {n}. Δεν προστέθηκε τίποτα.",
  "triggers.theLastSaveIsStill":
    "Η τελευταία Αποθήκευση δεν έχει γραφτεί ακόμη. Πατήστε ξανά Αποθήκευση μόλις γραφτεί.",
  "triggers.nothingWasSaved": "Δεν αποθηκεύτηκε τίποτα. {blank}",
  "triggers.nothingWasSaved2": "Δεν αποθηκεύτηκε τίποτα. {reason}",
  "triggers.nothingWasSaved3": "Δεν αποθηκεύτηκε τίποτα. {aboutTrigger}",
  "triggers.savedTriggersMatchingOutputNow":
    "Αποθηκεύτηκε. {n, plural, one {# trigger ταιριάζει} other {# trigger ταιριάζουν}} έξοδο τώρα.",
  "triggers.theListNowShowsTheirs":
    "{reason} Η λίστα δείχνει τώρα τη δική τους με τις αλλαγές σας από πάνω. Ελέγξτε τη και μετά Αποθήκευση.",
  "triggers.matchingOutputNowOfStored":
    "{inForce} ταιριάζουν έξοδο τώρα, από {n} αποθηκευμένα εδώ και {n2} σε αυτό το έργο. Έως {maxEnabled} ενεργά trigger μεταγλωττίζονται ταυτόχρονα. Αποθηκεύονται έως {maxStored}.",
  "triggers.ofTheseAreSwitchedOn":
    "{enabled} από αυτά είναι ενεργά και {maxEnabled} μεταγλωττίζονται ταυτόχρονα. Η αποθήκευση αυτής της λίστας αφήνει τα υπόλοιπα με όνομα και χωρίς να ταιριάζουν τίποτα.",
  "triggers.youHaveNoTriggers": "Δεν έχετε trigger.",
  "triggers.addATrigger": "Προσθήκη trigger",
  "triggers.belowWritesAPatternAnd":
    "πιο κάτω γράφει ένα μοτίβο και τίποτα άλλο: δεν εκτελείται και δεν στέλνεται τίποτα μέχρι να το ζητήσει μια ενέργεια.",
  "triggers.save": "Αποθήκευση",
  "triggers.changesHereAreNotSaved":
    "Οι αλλαγές εδώ δεν έχουν αποθηκευτεί, και δεν ταιριάζουν τίποτα μέχρι να αποθηκευτούν.",
  "triggers.isSwitchedOn": "Το {name} είναι ενεργό",
  "triggers.close": "Κλείσιμο",
  "triggers.edit": "Επεξεργασία",
  "triggers.remove": "Αφαίρεση",
  "triggers.tervinCouldNotPutThis": "Το Tervin δεν μπόρεσε να δώσει αυτό το μοτίβο στη μηχανή: {reason}",
  "triggers.editing": "Επεξεργασία του «{name}»",
  "triggers.name": "Όνομα",
  "triggers.patternMatchedOneLineAt":
    "Μοτίβο. Ταιριάζεται μία γραμμή κάθε φορά, με τις ακολουθίες διαφυγής ήδη αφαιρεμένες, οπότε τα",
  "triggers.and": "και",
  "triggers.areTheEndsOfThe": "είναι η αρχή και το τέλος της γραμμής.",
  "triggers.sampleOutputPasteWhatA":
    "Δείγμα εξόδου. Επικολλήστε όσα τύπωσε ένα πλαίσιο: αυτό το κείμενο σαρώνεται από τη μηχανή που τρέχει ένα πλαίσιο, χωρίς πλαίσιο, αρχείο ή διεργασία πίσω του.",
  "triggers.whatAMatchDoesChosen":
    "Τι κάνει μια αντιστοιχία, επιλεγμένο εδώ. Ένα trigger που δεν ζητά τίποτα από αυτά ταιριάζει σιωπηλά.",
  "triggers.saySoInTheNotice": "Να αναφέρεται στη στήλη ειδοποιήσεων",
  "triggers.oneLineNamingThisTrigger":
    "Μία γραμμή που κατονομάζει αυτό το trigger και τη γραμμή που ταίριαξε, με μέτρηση αντί για επανάληψη όσο συνεχίζει να ταιριάζει.",
  "triggers.noteTheMatchOnThe": "Σημείωση της αντιστοιχίας στο Block",
  "triggers.writesTheMatchedLineOnto":
    "Γράφει τη γραμμή που ταίριαξε στο Block όπου εκτελέστηκε η εντολή. Χρειάζεται Block: ένα πλαίσιο χωρίς ενσωμάτωση shell, ή που άνοιξε κατευθείαν σε άλλο μηχάνημα, ταιριάζεται και δεν έχει πού να γραφτεί σημείωση.",
  "triggers.noOpenPaneIsForming":
    "Κανένα ανοιχτό πλαίσιο δεν σχηματίζει Block τώρα, οπότε μια σημείωση δεν έχει πού να προσγειωθεί.",
  "triggers.runACommand": "Εκτέλεση εντολής",
  "triggers.waitsForTheMatchedCommand":
    "Περιμένει να τελειώσει η εντολή που ταίριαξε και μετά τη θέτει στο Tervin Rules ως μη επιτηρούμενο δράστη: πληκτρολογείται στην προτροπή μόνο αν το επιτρέπει ένας κανόνας ή ένας άνθρωπος. Ένα trigger που εκτελεί ήδη κάτι δεν το ξεκινά ξανά, και μια αντιστοιχία σε πλαίσιο χωρίς όρια εντολών απορρίπτεται ονομαστικά.",
  "triggers.startAThreadAboutThe": "Έναρξη Thread για την αντιστοιχία",
  "triggers.waitsForTheMatchedCommand2":
    "Περιμένει να τελειώσει η εντολή που ταίριαξε και μετά ξεκινά ένα Thread με το prompt σας και την έξοδο εκείνης της εντολής συνημμένη.",
  "triggers.attachTheOutputOfThe": "Επισύναψη της εξόδου της εντολής που ταίριαξε",
  "triggers.theOnlyThingOnThis":
    "Το μόνο πράγμα σε αυτήν τη σελίδα που στέλνει κάτι έξω από αυτόν τον υπολογιστή, και η μόνη συγκατάθεση που υπάρχει για αυτό. Χωρίς αυτό δεν ξεκινά καθόλου Thread.",
  "triggers.thisTriggerAlsoAsksTo": "Αυτό το trigger ζητά επίσης να {kept}.",
  "triggers.pasteOutputAboveToSee":
    "Επικολλήστε έξοδο πιο πάνω για να δείτε ποιες γραμμές της ταιριάζει αυτό το μοτίβο.",
  "triggers.thePatternCompiledAndMatched":
    "Το μοτίβο μεταγλωττίστηκε και δεν ταίριαξε καμία γραμμή αυτού του δείγματος, κάτι διαφορετικό από ένα μοτίβο που δεν μπόρεσε να μεταγλωττιστεί.",
  "triggers.matchingLines": "{n, plural, one {# γραμμή που ταιριάζει} other {# γραμμές που ταιριάζουν}}",
  "triggers.theNumbersAreTheOnes":
    ". Οι αριθμοί είναι αυτοί που αριθμεί ένα Block, μετρώντας από την πρώτη γραμμή εξόδου.",
  "triggers.lineCutToWhatThe": "γραμμή κομμένη σε όσα διαβάζει ο σαρωτής",
  "triggers.furtherMatchesWereFoundAnd":
    "Βρέθηκαν ακόμη {suppressed} αντιστοιχίες και δεν εμφανίζονται. Ένα μοτίβο που φτάνει σε αυτόν τον αριθμό σε δείγμα που επικολλήσατε φτάνει και σε πραγματική έξοδο.",
  "triggers.onlyTheHeadOfThis":
    "Σαρώθηκε μόνο η αρχή αυτού του δείγματος. Το υπόλοιπο είναι μεγαλύτερο από όσα δοκιμάζει το Tervin με τη μία, οπότε δεν λέγεται τίποτα για αυτό προς καμία κατεύθυνση.",
  "triggers.thisProjectHasNoCommitted": "Αυτό το έργο δεν έχει trigger με commit. Είναι ένα",
  "triggers.inTheRepositoryWhichTervin": "στο repository, το οποίο το Tervin διαβάζει και δεν γράφει ποτέ.",
  "triggers.openTheProjectDirectory": "Άνοιγμα του καταλόγου του έργου",
  "triggers.showsWhereItGoes": "δείχνει πού πηγαίνει.",
  "triggers.offInTheFile": "ανενεργό στο αρχείο",
  "triggers.runs": "Εκτελεί: {command}",
  "triggers.startsAThread": "Ξεκινά Thread: {prompt}",
  "triggers.matchedCommandsOutputAttached": "(η έξοδος της εντολής που ταίριαξε συνημμένη)",
  "triggers.noOutputAttachedSoNothing": "(χωρίς συνημμένη έξοδο, οπότε δεν ξεκινά τίποτα)",
  "triggers.asksToRunACommand":
    "Το «{name}» ζητά να εκτελέσει εντολή και η γραμμή εντολής του είναι κενή. Μια κενή γραμμή εντολής πατά Return στην προτροπή όποιου πλαισίου ταίριαξε.",
  "triggers.asksToStartAThread":
    "Το «{name}» ζητά να ξεκινήσει Thread και το prompt του είναι κενό. Το prompt είναι όλα όσα θα στέλνονταν.",
  "triggers.theNoteOnTheBlock": "τη σημείωση στο Block",
  "triggers.theOutputItAttachesTo": "την έξοδο που επισυνάπτει σε Thread",
  "triggers.thePromptItWouldType": "την προτροπή όπου θα πληκτρολογούσε την εντολή του",
  "triggers.noOpenPaneIsForming2":
    "Κανένα ανοιχτό πλαίσιο δεν σχηματίζει Block, οπότε {what} {n, plural, one {δεν έχει} other {δεν έχουν}} πού να στηριχθεί. Μια αντιστοιχία αναφέρεται και πάλι.",
  "universalSearch.anyTime": "Οποτεδήποτε",
  "universalSearch.pastDay": "Τελευταία ημέρα",
  "universalSearch.pastWeek": "Τελευταία εβδομάδα",
  "universalSearch.pastMonth": "Τελευταίος μήνας",
  "universalSearch.and": "{controls} και {last}",
  "universalSearch.theFiltersCouldNotBe":
    "{n, plural, one {Το φίλτρο} other {Τα φίλτρα}} {named} {n, plural, one {δεν ήταν δυνατό να φτιαχτεί} other {δεν ήταν δυνατό να φτιαχτούν}}: {reasons} {n, plural, one {Λείπει} other {Λείπουν}} από εδώ επειδή μια ανάγνωση απέτυχε, όχι επειδή δεν υπάρχει τίποτα προς επιλογή.",
  "universalSearch.blocks": "Block",
  "universalSearch.noBlockMatchesBlocksNeed":
    "Κανένα Block δεν ταιριάζει με «{query}». Τα Block χρειάζονται ενσωμάτωση shell: εκτελέστε μια εντολή σε terminal και το κείμενο, η έξοδος και ο κωδικός εξόδου της αναζητούνται εδώ.",
  "universalSearch.prompts": "Prompt",
  "universalSearch.noPromptOrReplyMatches":
    "Κανένα prompt ή απάντηση δεν ταιριάζει με «{query}». Ο συλλογισμός ενός agent μένει σκόπιμα εκτός ευρετηρίου, οπότε μια φράση που εμφανίστηκε μόνο εκεί δεν βρίσκεται.",
  "universalSearch.files": "Αρχεία",
  "universalSearch.noFileMatchesTheIndex":
    "Κανένα αρχείο δεν ταιριάζει με «{query}». Το ευρετήριο διασχίζει το ανοιχτό έργο και σέβεται το .gitignore, οπότε ένα αρχείο έξω από τη ρίζα του έργου, ή που αγνοεί το git, δεν αναζητείται.",
  "universalSearch.commits": "Commit",
  "universalSearch.noCommitMatchesSubjectsAuthor":
    "Κανένα commit δεν ταιριάζει με «{query}». Αναζητούνται θέματα, ονόματα συντακτών και η αρχή ενός sha, στο πρόσφατο ιστορικό αυτού του repository.",
  "universalSearch.sessions": "Συνεδρίες",
  "universalSearch.noSessionMatches": "Καμία συνεδρία δεν ταιριάζει με «{query}».",
  "universalSearch.branch": "Branch",
  "universalSearch.agent": "Agent",
  "universalSearch.host": "Host",
  "universalSearch.tag": "Ετικέτα",
  "universalSearch.thereIsNoFocusedPane": "Δεν υπάρχει εστιασμένο πλαίσιο όπου να μπει η «{command}».",
  "universalSearch.thisBuildDoesNotKnow":
    "Αυτή η έκδοση δεν ξέρει τι αναζητεί η πηγή «{source}», οπότε δεν μπορεί να πει τι θα ταίριαζε εδώ. Ο host είναι νεότερος από αυτό το περιβάλλον.",
  "universalSearch.typeToSearchWhatThe":
    "Πληκτρολογήστε για αναζήτηση σε όσα κρατούν τα ανοιχτά πλαίσια, στις εντολές που εκτελέσατε, στα prompt και τις απαντήσεις κάθε Thread, στα ονόματα και το κείμενο των αρχείων αυτού του έργου και στα commit αυτού του repository.",
  "universalSearch.blocksPromptsFileNamesAnd":
    "{failure} Δεν αναζητήθηκαν Block, prompt, ονόματα αρχείων και commit.",
  "universalSearch.enterTypesACommandAt":
    "Το Enter πληκτρολογεί μια εντολή στην προτροπή του εστιασμένου πλαισίου. Δεν στέλνεται Return μαζί της. Ισχύουν οι συντομεύσεις πλήκτρων του shell σας. Ένα prompt ανοίγει το Thread του. Μια γραμμή του scrollback ανοίγει το πλαίσιο όπου βρίσκεται, και μια γραμμή ενός αρχείου ανοίγει το αρχείο εκεί.",
  "universalSearch.searching": "Αναζήτηση…",
  "universalSearch.onlyWhatSThreadsRan":
    "Μόνο όσα εκτέλεσαν τα Thread του {agent}. Μια εντολή που πληκτρολογήσατε σε απλό πλαίσιο δεν έχει Thread, οπότε δεν είναι εδώ ακόμη κι αν ταιριάζει.",
  "universalSearch.thereIsNoTableBehind":
    "Δεν υπάρχει πίνακας πίσω από αυτά, οπότε αυτή δεν είναι η ίδια απάντηση με το «δεν ταίριαξε τίποτα».",
  "universalSearch.undrawn":
    "Αυτή η πηγή ανέφερε {n, plural, one {# αντιστοιχία} other {# αντιστοιχίες}} και αυτή η έκδοση δεν μπόρεσε να {n, plural, one {τη} other {τις}} σχεδιάσει.",
  "universalSearch.notSearched": "δεν αναζητήθηκε",
  "universalSearch.matches": "{n, plural, one {# αντιστοιχία} other {# αντιστοιχίες}}",
  "universalSearch.soFar": "{counted} ως τώρα",
  "universalSearch.theMostAskedFor": "{counted} · όσα περισσότερα ζητούνται",
  "universalSearch.aPaneThatHasClosed": "ένα πλαίσιο που έκλεισε",
  "universalSearch.and2": "{set} και {last}",
  "universalSearch.open": "ανοιχτό",
  "webPage.webPage": "σελίδα web: {site}",
  "welcome.aTerminalFirstAgentsRun":
    "Πρώτα ένα terminal. Οι agent εκτελούνται δίπλα στο shell σας, και το Tervin κρατά καταγραφή του τι έκανε ο καθένας.",
  "welcome.whereAgentsAreStarted": "Πού ξεκινούν οι agent",
  "welcome.from": "Από",
  "welcome.agents": "Agents",
  "welcome.n3OrACardOn": "(⌘3) ή μια κάρτα στο",
  "welcome.board": "Board",
  "welcome.n2AnAgentStartedThere":
    "(⌘2). Ένας agent που ξεκινά εκεί εκτελείται υπό το Tervin Rules, στο δικό του git worktree εκτός αν επιλέξετε τον κατάλογο του έργου.",
  "welcome.anAgentYouTypeInto": "Ένας agent που πληκτρολογείτε εσείς σε πλαίσιο, όπως",
  "welcome.isRecordedAsAThread":
    ", καταγράφεται ως Thread αλλά δεν ελέγχεται: το Tervin βλέπει τι κάνει και δεν μπορεί να τον σταματήσει.",
  "welcome.whatObservedMeans": "Τι σημαίνει «παρατηρήθηκε»",
  "welcome.tervinSawTheActionAnd":
    "Το Tervin είδε την ενέργεια και δεν μπορούσε να τη σταματήσει. Όπου ένα runtime περιμένει την απάντηση του Tervin, το περιβάλλον λέει εγκρίθηκε ή απορρίφθηκε. Όπου δεν περιμένει, λέει παρατηρήθηκε, ποτέ εγκρίθηκε.",
  "welcome.offUntilYouTurnThem": "Ανενεργά μέχρι να τα ενεργοποιήσετε",
  "welcome.externalControl": "Εξωτερικός έλεγχος:",
  "welcome.andApplescriptSettingsBridge": "και AppleScript (Ρυθμίσεις › Γέφυρα)",
  "welcome.andProjectFilesOverMcp":
    ", και αρχεία έργου μέσω MCP, το καθένα με δικό του διακόπτη (Ρυθμίσεις › Γέφυρα)",
  "welcome.touchIdInFrontOf": "Touch ID πριν από εγκρίσεις High και Critical",
  "welcome.bannersRaisedByAProgram":
    "Banner που εμφανίζονται από πρόγραμμα σε πλαίσιο (Ρυθμίσεις › Ειδοποιήσεις)",
  "welcome.tokenUseCostMachineLoad":
    "Χρήση token, κόστος, φόρτος υπολογιστή, εκδόσεις εργαλείων, και το περιβάλλον Python, η έκδοση Node και το context Kubernetes κάθε πλαισίου (Ρυθμίσεις › Ενδείξεις)",
  "welcome.nothingLeavesThisMachineThat": "Δεν φεύγει από αυτόν τον υπολογιστή τίποτα που δεν επισυνάψατε.",
  "workflows.isNotInAnExtension":
    "Το {path} δεν είναι πια σε επέκταση σε χρήση. Αυτή η λίστα διαβάστηκε μόλις τώρα.",
  "workflows.isNotInThisProjects":
    "Το {path} δεν είναι πια στο .tervin/ αυτού του έργου. Αυτή η λίστα διαβάστηκε μόλις τώρα.",
  "workflows.wroteBytesTo": "Γράφτηκαν {bytes} byte στο {path}.",
  "workflows.thereIsNoPaneTo": "Δεν υπάρχει πλαίσιο όπου να εκτελεστεί ένα workflow.",
  "workflows.workflows": "Workflow",
  "workflows.tervinWorkflowsIn": ".tervin/workflows/ στο {projectRoot}",
  "workflows.close": "Κλείσιμο",
  "workflows.readingThisProjectsWorkflows": "Ανάγνωση των workflow αυτού του έργου…",
  "workflows.thisProjectHasNoWorkflows":
    "Αυτό το έργο δεν έχει workflow. Ένα είναι αρχείο YAML που κάνετε commit στο",
  "workflows.tervinReadsThatDirectoryAnd": ". Το Tervin διαβάζει αυτόν τον κατάλογο και δεν τον γράφει ποτέ.",
  "workflows.thisProjectsTervinHasChanged":
    "Το .tervin/ αυτού του έργου άλλαξε από τότε που ενεργοποιήθηκε, οπότε τίποτα σε αυτό δεν μπορεί να ξεκινήσει μέχρι να διαβαστεί ξανά.",
  "workflows.thisProjectsTervinIsNot":
    "Το .tervin/ αυτού του έργου δεν είναι ενεργοποιημένο, οπότε τίποτα σε αυτό δεν μπορεί να ξεκινήσει μέχρι να διαβαστούν οι γραμμές εντολών.",
  "workflows.openProjectDirectory": "Άνοιγμα καταλόγου έργου",
  "workflows.discoveryStoppedAtItsCap":
    "Η ανακάλυψη σταμάτησε στο όριό της, οπότε αυτό είναι μέρος όσων υπάρχουν εκεί και όχι όλα.",
  "workflows.aWorkflowRunsInThe":
    "Ένα workflow εκτελείται στο εστιασμένο πλαίσιο, ένα βήμα κάθε φορά. Κάθε βήμα περνά πρώτα από το Tervin Rules, και το run σταματά στο πρώτο που δεν πετυχαίνει. Η Εξαγωγή γράφει το αρχείο όπου του δείξετε σε αυτόν τον υπολογιστή.",
  "workflows.warpFormatOneCommand": "Μορφή Warp · μία εντολή",
  "workflows.steps": "{n, plural, one {# βήμα} other {# βήματα}}",
  "workflows.toFill": "{n} προς συμπλήρωση",
  "workflows.exportToAFile": "Εξαγωγή σε αρχείο",
  "workflows.foundNotEnabledItsCommand":
    "Βρέθηκε · μη ενεργοποιημένο. Οι γραμμές εντολών του δεν μπορούν να ετοιμαστούν μέχρι να ενεργοποιηθεί το .tervin/ αυτού του έργου.",
  "workflows.declaredUnderArgumentsAndUsed":
    "{unusedArguments} δηλώνονται κάτω από το arguments: και δεν χρησιμοποιούνται από καμία εντολή.",
  "workflows.keysThisBuildDoesNot": "Κλειδιά στα οποία αυτή η έκδοση δεν ενεργεί: {unrecognised}",
  "workflows.valuesAreSubstitutedAsWritten":
    "Οι τιμές αντικαθίστανται όπως γράφονται και δεν μπαίνουν σε εισαγωγικά για το shell. Η επόμενη οθόνη είναι οι ίδιες οι εντολές, πριν υποβληθεί καμία.",
  "workflows.back": "Πίσω",
  "workflows.showTheCommands": "Εμφάνιση των εντολών",
  "workflows.warpFormatOneCommandWhich": "Μορφή Warp: μία εντολή, που ή πετυχαίνει ή όχι.",
  "workflows.stepsInThisOrderThe":
    "{n} βήματα, με αυτήν τη σειρά. Το run σταματά στο πρώτο που δεν πετυχαίνει.",
  "workflows.notFilledInTheyStay":
    "Δεν συμπληρώθηκαν: {unfilled}. Μένουν στις εντολές, οπότε ένα βήμα αποτυγχάνει στην προτροπή αντί να εκτελεστεί με όρισμα που λείπει.",
  "workflows.hasNotFinishedTervinFollows":
    "Το «{name}» δεν έχει τελειώσει. Το Tervin ακολουθεί μία ακολουθία κάθε φορά, οπότε αυτή δεν μπορεί να ξεκινήσει μέχρι να τελειώσει εκείνη.",
  "workflows.theFocusedPaneHasNo":
    "Στο εστιασμένο πλαίσιο δεν εκτελείται shell, οπότε δεν υπάρχει πού να υποβληθεί μια ακολουθία.",
  "workflows.eachStepIsPutTo":
    "Κάθε βήμα περνά από το Tervin Rules, πληκτρολογείται στην προτροπή του εστιασμένου πλαισίου και στέλνεται. Το run σταματά στο πρώτο βήμα που δεν πετυχαίνει.",
  "workflows.nothingWillBeSubmittedWhile": "Δεν θα υποβληθεί τίποτα όσο συνεχίζεται άλλη ακολουθία.",
  "workflows.thisPaneCannotReportWhat":
    "Αυτό το πλαίσιο δεν μπορεί να αναφέρει τι έκανε ένα βήμα, οπότε δεν θα υποβληθεί τίποτα σε αυτό.",
  "workflows.hasNotFinished": "Το «{name}» δεν έχει τελειώσει.",
  "workflows.thisPaneCannotReportWhat2": "Αυτό το πλαίσιο δεν μπορεί να αναφέρει τι έκανε ένα βήμα.",
  "workflows.run": "Εκτέλεση",
  "workflows.exit": "{status} · έξοδος {exitCode}",
  "workflows.inFlight": "σε εξέλιξη",
  "workflows.notSubmitted": "δεν υποβλήθηκε",
  "workflows.waitingItsTurn": "περιμένει τη σειρά του",
  "workflows.everyStepThatRanLeft":
    "Κάθε βήμα που εκτελέστηκε άφησε ένα Block σε αυτό το πλαίσιο, με την έξοδό του και τον κωδικό εξόδου.",
  "workflows.cancellingStopsTheNextStep":
    "Η Ακύρωση σταματά την υποβολή του επόμενου βήματος. Ένα βήμα που εκτελείται ήδη στο πλαίσιο δεν τερματίζεται.",
  "workflows.backToWorkflows": "Πίσω στα workflow",
  "workflows.cancel": "Ακύρωση",
  "workspaceDirectory.readingThisProjectsTervinDirectory": "Ανάγνωση του καταλόγου .tervin/ αυτού του έργου…",
  "workspaceDirectory.thisProjectHasNoTervin":
    "Αυτό το έργο δεν έχει κατάλογο .tervin/. Είναι ένας κανονικός κατάλογος με commit στο repository, που περιέχει workflow, σημειωματάρια, αποθηκευμένες εντολές και διαμορφώσεις εκκίνησης που παίρνουν όλοι όσοι δουλεύουν στο repository.",
  "workspaceDirectory.thisProjectHasATervin":
    "Αυτό το έργο έχει κατάλογο .tervin/ και δεν έχει ακόμη τίποτα σε αυτόν. Τα workflow και τα trigger είναι αρχεία που κάνετε commit σε αυτόν. Τα σημειωματάρια τα γράφει το",
  "workspaceDirectory.newNotebook": "Νέο σημειωματάριο",
  "workspaceDirectory.onTheNotebooksPanelTervin":
    "στον πίνακα Σημειωματάρια. Το Tervin διαβάζει αυτόν τον κατάλογο και δεν τον γράφει ποτέ.",
  "workspaceDirectory.noProject": "χωρίς έργο",
  "workspaceDirectory.holdsCharactersOutsidePrintableAscii":
    "Περιέχει χαρακτήρες έξω από το εκτυπώσιμο ASCII. Η σειρά που σχεδιάζονται μπορεί να διαφέρει από τη σειρά που πληκτρολογήθηκαν.",
  "workspaceDirectory.holdsCharactersOutsidePrintableAscii2":
    "Περιέχει χαρακτήρες έξω από το εκτυπώσιμο ASCII. Η σειρά που σχεδιάζονται μπορεί να διαφέρει από τη σειρά με την οποία χρησιμοποιείται η διαδρομή.",
  "workspaceDirectory.itsCodePointsInOrder": "Τα code point του, με τη σειρά",
  "workspaceDirectory.pane": "πλαίσιο",
  "workspaceDirectory.writtenAs": "Γραμμένο ως",
  "workspaceDirectory.opensIn": "Ανοίγει σε",
  "workspaceDirectory.waitingForTheHostTo": "Αναμονή να πει ο host πού οδηγεί αυτός ο κατάλογος.",
  "workspaceDirectory.theRepository": "το repository",
  "workspaceDirectory.resolvedInsideAtTheLast":
    "Επιλύθηκε μέσα στο {root} στον τελευταίο έλεγχο πριν ξεκινήσει το shell, που είναι αυτό το παράθυρο να ρωτά ξανά τον host όταν πατηθεί το Άνοιγμα. Ένας κατάλογος που μετακινήθηκε, αντικαταστάθηκε ή αφαιρέθηκε μετά από εκείνον τον έλεγχο δεν ελέγχεται ξανά.",
  "workspaceDirectory.theRootOf": "η ρίζα του {root}",
  "workspaceDirectory.theRepositoryRoot": "η ρίζα του repository",
  "workspaceDirectory.notResolvedAtThatCheck":
    "Δεν επιλύθηκε σε εκείνον τον έλεγχο, οπότε αυτό το πλαίσιο ξεκινά στο {root}, μια διαδρομή που επίσης δεν ελέγχεται ξανά μετά τον έλεγχο του Ανοίγματος.",
  "workspaceDirectory.notTyped": "Δεν πληκτρολογείται",
  "workspaceDirectory.runs": "Εκτελεί",
  "workspaceDirectory.typedNotRun": "Πληκτρολογείται, δεν εκτελείται",
  "workspaceDirectory.aCommandWithACode":
    "Μια εντολή με code point που σχεδιάζεται ως U+XXXX δεν εκτελείται. Προσφέρεται στο terminal της, με τον ίδιο τον χαρακτήρα.",
  "workspaceDirectory.eachCodePointDrawnAs":
    "Κάθε code point που σχεδιάζεται εδώ ως U+XXXX πληκτρολογείται ως ο ίδιος ο χαρακτήρας.",
  "workspaceDirectory.droppedFromTheFileA":
    "Αφαιρέθηκαν από το αρχείο: {dropped}. Μια διάταξη με commit δεν μπορεί να επιλέγει τι εκτελείται ή με τι, οπότε αυτό το πλαίσιο ανοίγει ως login shell.",
  "workspaceDirectory.theNewWorktree": "το νέο worktree",
  "workspaceDirectory.theFolderYouChose": "ο φάκελος που επιλέξατε",
  "workspaceDirectory.readingTheLayoutWasRefused": "Η ανάγνωση της διάταξης απορρίφθηκε με άρνηση:",
  "workspaceDirectory.askingWhereItsDirectoriesLead":
    "Η ερώτηση για το πού οδηγούν οι κατάλογοί της απορρίφθηκε με άρνηση:",
  "workspaceDirectory.nothingWasOpened": "Δεν άνοιξε τίποτα.",
  "workspaceDirectory.theLayoutFileChanged": "το αρχείο διάταξης άλλαξε",
  "workspaceDirectory.theRepositoryRootChanged": "η ρίζα του repository άλλαξε",
  "workspaceDirectory.whereADirectoryLeadsChanged": "άλλαξε το πού οδηγεί ένας κατάλογος",
  "workspaceDirectory.nothingWasOpenedSinceThis":
    "Δεν άνοιξε τίποτα: από τότε που σχεδιάστηκε αυτή η αξιολόγηση, άλλαξε το έργο ή το πού οδηγούν οι απαντήσεις. Ζητείται ξανά πιο κάτω.",
  "workspaceDirectory.nothingWasOpened2": "Δεν άνοιξε τίποτα:",
  "workspaceDirectory.theProjectChangedFrom": "Το έργο άλλαξε από",
  "workspaceDirectory.changedTo": "σε",
  "workspaceDirectory.sinceThisReviewWasDrawn":
    "από τότε που σχεδιάστηκε αυτή η αξιολόγηση, οπότε δεν άνοιξε τίποτα. Η αξιολόγηση πιο κάτω διαβάζεται ξανά για το έργο στο οποίο βρίσκεται το παράθυρο.",
  "workspaceDirectory.whileOpenWasCheckingSo":
    "όσο το Άνοιγμα έκανε έλεγχο, οπότε δεν άνοιξε τίποτα. Η αξιολόγηση πιο κάτω διαβάζεται ξανά για το έργο στο οποίο βρίσκεται το παράθυρο.",
  "workspaceDirectory.nothingWasOpenedSinceThis2":
    "Δεν άνοιξε τίποτα: από τότε που σχεδιάστηκε αυτή η αξιολόγηση, {changed}. Η αξιολόγηση πιο κάτω διαβάζεται ξανά από όσα υπάρχουν τώρα.",
  "workspaceDirectory.reviewOfACommittedLayout": "Αξιολόγηση διάταξης με commit",
  "workspaceDirectory.layout": "Διάταξη",
  "workspaceDirectory.repositoryRoot": "Ρίζα του repository",
  "workspaceDirectory.readingTheLayoutAndAsking":
    "Ανάγνωση της διάταξης και ερώτηση στον host πού οδηγούν οι κατάλογοί της…",
  "workspaceDirectory.openAsksTheHostAgain":
    "Το Άνοιγμα ρωτά ξανά τον host, και ανοίγει αυτά μόνο αν δεν άλλαξε τίποτα πιο πάνω. {count}",
  "workspaceDirectory.openAsksTheHostAgain2":
    "Το Άνοιγμα ρωτά ξανά τον host, και ανοίγει αυτά τα πλαίσια μόνο αν δεν άλλαξε τίποτα πιο πάνω. Οι εντολές πληκτρολογούνται και περιμένουν Return.",
  "workspaceDirectory.askingTheHostAgain": "Νέα ερώτηση στον host…",
  "workspaceDirectory.theHostDidNotSay":
    "Ο host δεν είπε πού οδηγεί κάθε κατάλογος, οπότε δεν μπορεί να ανοίξει τίποτα.",
  "workspaceDirectory.theTwoAnswersNamedDifferent":
    "Οι δύο απαντήσεις κατονόμασαν διαφορετικές ρίζες repository, οπότε δεν μπορεί να ανοίξει τίποτα.",
  "workspaceDirectory.nothingInThisLayoutCan": "Τίποτα σε αυτήν τη διάταξη δεν μπορεί να ανοίξει.",
  "workspaceDirectory.back": "Πίσω",
  "workspaceDirectory.open": "Άνοιγμα",
  "panehead.pane": "πλαίσιο {ordinal}",
  "panehead.paneName": "Όνομα πλαισίου",
  "command.esc": "esc",
  "dialog.close": "Κλείσιμο",
  "sidebar.toggleSidebar": "Εναλλαγή πλαϊνής στήλης",
  "contrast.aaLarge": "AA μεγάλο",
  "contrast.belowAaLarge": "κάτω από AA μεγάλο",
  "ground.dark": "Σκοτεινό",
  "ground.light": "Ανοιχτό",
  "board.noAgent": "Χωρίς agent",
  "board.assignAgent": "Ανάθεση agent",
  "board.anAgentIsOnThis": "Ένας agent δουλεύει σε αυτό το Task σε Thread που αυτό το παράθυρο δεν κρατά.",
  "board.taskActions": "Ενέργειες Task",
  "board.role": "Ρόλος: {name}",
  "board.spec": "Spec",
  "board.reconnect": "Νέα σύνδεση",
  "board.fetchBranch": "Λήψη branch",
  "board.checksRunning": "Οι έλεγχοι εκτελούνται",
  "board.stoppedAt": "Σταμάτησε στο {stoppedAt}",
  "board.sendBack": "Επιστροφή",
  "board.runChecksAgain": "Νέα εκτέλεση των ελέγχων",
  "board.openReview": "Άνοιγμα αξιολόγησης",
  "board.openTerminal": "Άνοιγμα terminal",
  "chart.noDataYetThisSeries":
    "Δεν υπάρχουν ακόμη δεδομένα. Αυτή η σειρά ξεκινά μόλις την αναφέρει ένα runtime.",
  "codeMap.noCargoTomlPackageJson":
    "Δεν υπάρχει Cargo.toml, package.json, pnpm-workspace.yaml ή graphify-out/graph.json στη ρίζα αυτού του έργου. Από αυτά τα αρχεία διαβάζεται ένας χάρτης, και το Tervin δεν αναλύει το ίδιο πηγαίο κώδικα, οπότε χωρίς ένα από αυτά δεν υπάρχει τίποτα να σχεδιαστεί.",
  "codeMap.noMapReadYetNothing":
    "Δεν έχει διαβαστεί ακόμη χάρτης. Δεν διαβάστηκε και δεν εκτελέστηκε τίποτα: κάθε πηγή πιο πάνω λέει τι κάνει το πάτημά της.",
  "diagnostics.diagnostics": "Διαγνωστικά",
  "diffView.saveLine": "Αποθήκευση γραμμής",
  "diffView.saveLines": "Αποθήκευση γραμμών",
  "diffView.removeLine": "Αφαίρεση γραμμής",
  "diffView.removeLines": "Αφαίρεση γραμμών",
  "diffView.cancel": "Ακύρωση",
  "diffView.returnSavesEscapeGivesBack":
    "Το ⌘Return αποθηκεύει, το Escape τα δίνει πίσω. Η Επεξεργασία ως εδώ, σε άλλη γραμμή, ανοίγει τις γραμμές ως εκεί.",
  "diffView.commentOnLine": "Σχόλιο στη γραμμή {n} της πλευράς {side}",
  "diffView.whatYouTyped": "Όσα πληκτρολογήσατε",
  "diffView.changedSinceYouOpenedThis":
    "Το {name} άλλαξε από τότε που το ανοίξατε. Δεν αποθηκεύτηκε τίποτα. Αυτό πληκτρολογήσατε:",
  "diffView.discardIt": "Απόρριψή του",
  "diffView.editLinesTo": "Επεξεργασία γραμμών {min} έως {max}",
  "diffView.editLine": "Επεξεργασία γραμμής {n}",
  "diffView.editToHere": "Επεξεργασία ως εδώ",
  "diffView.edit": "Επεξεργασία",
  "graph.running": "Εκτελούνται",
  "graph.waiting": "Σε αναμονή",
  "graph.noPackagesOnThisMap": "Δεν υπάρχουν πακέτα σε αυτόν τον χάρτη",
  "graph.noAgentsRunning": "Δεν εκτελούνται agent",
  "graph.threads": "Thread",
  "graph.recordedHandoffs": "{laid} {view}, {laid2} καταγεγραμμένα handoff",
  "history.history": "Ιστορικό",
  "history.aboutTheseResults": "Για αυτά τα αποτελέσματα",
  "history.slowestHere": "Τα πιο αργά εδώ",
  "history.searchRunsOverCommandText": "Αναζήτηση στα run σε κείμενο εντολών",
  "history.and": "και",
  "history.outputAShellsHistoryHolds":
    "έξοδο. Το ιστορικό ενός shell κρατά μόνο όσα πληκτρολογήσατε, οπότε η επιλογή που διόρθωσε ένα build πριν από έξι μήνες βρίσκεται εδώ και πουθενά αλλού.",
  "lanes.arenaLanes": "Λωρίδες Arena",
  "lanes.picked": "Επιλέχθηκε",
  "literal.codePoint": "code point {code}",
  "picker.filterModels": "Φιλτράρισμα μοντέλων",
  "previewGrantSheet.letAnAgentDriveThis": "Να οδηγεί ένας agent αυτήν την προεπισκόπηση",
  "previewGrantSheet.startOpensANewWindow":
    "Η Έναρξη ανοίγει ένα νέο παράθυρο σε αυτήν τη σελίδα για το Thread που επιλέγετε. Δεν κρατά τίποτα και δεν είναι συνδεδεμένο πουθενά. Ο agent μπορεί να κάνει κλικ, να πληκτρολογεί και να πηγαίνει σε άλλες σελίδες στο",
  "previewGrantSheet.thePageCanSendWhat":
    ". Η σελίδα μπορεί να στείλει όσα πληκτρολογεί ο agent σε εκείνη τη διεύθυνση. Η Διακοπή εδώ ή στη γραμμή εκείνου του παραθύρου τερματίζει τη συνεδρία και το κλείνει.",
  "previewGrantSheet.chooseARunningThread": "Επιλέξτε ένα Thread που εκτελείται",
  "previewGrantSheet.noThreadIsRunning": "Δεν εκτελείται κανένα Thread.",
  "previewGrantSheet.refuse": "Άρνηση",
  "previewGrantSheet.starting": "Έναρξη…",
  "previewGrantSheet.start": "Έναρξη",
  "review.changeSet": "Σύνολο αλλαγών",
  "review.per": "Κατά τον {reviewer}, {where}{severity}: {text} {cut}{state}.",
  "review.changeSets": "Σύνολα αλλαγών",
  "review.confirm": "Επιβεβαίωση",
  "review.blame": "Blame",
  "review.fromReviewers": "Από αξιολογητές",
  "review.arguments": "Ορίσματα",
  "review.in": "Στο {cwd}",
  "review.filesSent": "Αρχεία που στέλνονται",
  "review.run": "Εκτέλεση",
  "review.cancel": "Ακύρωση",
  "review.stop": "Διακοπή",
  "review.failingCase": "Περίπτωση που αποτυγχάνει: {failingCase}",
  "review.evidence": "Τεκμήρια: {evidence}",
  "review.verify": "Επαλήθευση",
  "review.fillAPaneWithThe": "Γέμισμα πλαισίου με την περίπτωση που αποτυγχάνει",
  "review.commentWithIt": "Σχόλιο με αυτό",
  "review.drop": "Αφαίρεση",
  "review.comments": "Σχόλια",
  "review.writeTheCommentFirst": "Πρώτα γράψτε το σχόλιο",
  "review.addComment": "Προσθήκη σχολίου",
  "review.remove": "Αφαίρεση",
  "review.includeItWhenSending": "Να περιληφθεί στην αποστολή",
  "reviewCommit.whatGitPrinted": "Τι τύπωσε το git",
  "reviewCommit.copyOfTheRepo": "Αντίγραφο του repo",
  "reviewCommit.copiesOfTheRepo": "Αντίγραφα του repo",
  "reviewCommit.commit": "Commit",
  "reviewCommit.commitMessage": "Μήνυμα commit",
  "reviewCommit.writeAMessageFirst": "Πρώτα γράψτε ένα μήνυμα.",
  "reviewCommit.push": "Push",
  "reviewCommit.commitsThatGo": "Commit που θα πάνε",
  "reviewCommit.staged": "Σε stage",
  "reviewCommit.compareWithABranch": "Σύγκριση με branch",
  "reviewCommit.branches": "Branch",
  "reviewCommit.branchTagOrCommit": "Branch, ετικέτα ή commit",
  "reviewCommit.compare": "Σύγκριση",
  "reviewCommit.committedHere": "Με commit εδώ",
  "reviewGit.overlap": "Επικάλυψη",
  "reviewGit.reach": "Εμβέλεια",
  "reviewGit.confirm": "Επιβεβαίωση",
  "reviewGit.cancel": "Ακύρωση",
  "reviewGit.circuitBreaker": "Circuit breaker",
  "reviewGit.hypotheses": "Υποθέσεις",
  "reviewGit.experiments": "Πειράματα",
  "reviewGit.gates": "Gate",
  "reviewGit.conflicts": "Συγκρούσεις",
  "reviewGit.discardIt": "Απόρριψή του",
  "reviewGit.noLines": "Καμία γραμμή",
  "reviewGit.useThis": "Χρήση αυτού",
  "reviewHistory.checkout": "Checkout",
  "reviewHistory.checkouts": "Checkout",
  "reviewHistory.file": "Αρχείο",
  "reviewHistory.read": "Ανάγνωση",
  "reviewPull.branchesOnOrigin": "Branch στο origin",
  "reviewPull.copyOfTheRepo": "Αντίγραφο του repo",
  "reviewPull.copiesOfTheRepo": "Αντίγραφα του repo",
  "reviewPull.from": "Από",
  "reviewPull.branchToOpenItFrom": "Branch από το οποίο θα ανοίξει",
  "reviewPull.chooseAPushedBranch": "Επιλέξτε ένα branch που έχει γίνει push",
  "reviewPull.into": "σε",
  "reviewPull.branchItGoesInto": "Branch στο οποίο πηγαίνει",
  "reviewPull.chooseABranch": "Επιλέξτε branch",
  "reviewPull.pullRequest": "Pull request",
  "reviewPull.commitsItHolds": "Commit που περιέχει",
  "reviewPull.commitAndPush": "Commit και push",
  "reviewPull.newPullRequest": "Νέο pull request",
  "reviewPull.title": "Τίτλος",
  "reviewPull.text": "Κείμενο",
  "reviewPull.createRunsThisOnceWith":
    "Η Δημιουργία το εκτελεί μία φορά, με τον τίτλο και το κείμενο πιο πάνω. Δεν κάνει push σε τίποτα, και η δουλειά χωρίς commit δεν είναι μέσα.",
  "reviewPull.writeATitleFirst": "Πρώτα γράψτε έναν τίτλο.",
  "reviewRewrite.applyTo": "Εφαρμογή σε",
  "reviewRewrite.notText": "Όχι κείμενο.",
  "reviewRewrite.copyOfTheRepo": "Αντίγραφο του repo",
  "reviewRewrite.copiesOfTheRepo": "Αντίγραφα του repo",
  "reviewRewrite.whatBecomesOf": "Τι γίνεται με το {subject}",
  "reviewRewrite.newMessageFor": "Νέο μήνυμα για το {subject}",
  "reviewVoice.reviewVoice": "Review Voice",
  "reviewVoice.against": "Έναντι",
  "reviewVoice.stop": "Διακοπή",
  "reviewVoice.stopping": "Διακοπή…",
  "reviewVoice.filesInTheDiff": "Αρχεία στο diff",
  "reviewVoice.changedAndLeftOutOf": "Άλλαξαν, και αφαιρέθηκαν από το diff από το review-voice",
  "reviewVoice.sentAsThisRepositorysConventions": "{path}, στάλθηκε ως οι συμβάσεις αυτού του repository",
  "reviewVoice.cutByReviewVoiceAs": ", κομμένο από το review-voice όπως φαίνεται",
  "reviewVoice.run": "Εκτέλεση",
  "reviewVoice.cancel": "Ακύρωση",
  "reviewVoice.dismiss": "Παράβλεψη",
  "reviewVoice.whyItIsNotA": "Γιατί δεν είναι εύρημα, προαιρετικό",
  "reviewVoice.neverFlag": "Ποτέ σήμανση",
  "reviewVoice.whyItShouldNotBe": "Γιατί δεν πρέπει να ξανατεθεί, προαιρετικό",
  "reviewVoice.rewrite": "Αναδιατύπωση",
  "reviewVoice.theWordsToUseInstead": "Οι λέξεις που θα χρησιμοποιηθούν",
  "reviewVoice.aRewriteNeedsItsWords": "Μια αναδιατύπωση χρειάζεται τις λέξεις της.",
  "reviewVoice.keep": "Διατήρηση",
  "reviewVoice.raiseSeverity": "Αύξηση σοβαρότητας",
  "reviewVoice.lowerSeverity": "Μείωση σοβαρότητας",
  "reviewVoice.onlyInThisRepository": "Μόνο σε αυτό το repository",
  "reviewVoice.whyTheseFindings": "Γιατί αυτά τα ευρήματα",
  "rowMenu.moreActions": "Περισσότερες ενέργειες",
  "runs.filterRuns": "Φιλτράρισμα run",
  "runs.taskId": "Id Task",
  "runs.specHash": "Hash του Spec",
  "runs.applyFilters": "Εφαρμογή φίλτρων",
  "runs.resetFilters": "Επαναφορά φίλτρων",
  "runs.refreshRuns": "Ανανέωση run",
  "runs.verifyChain": "Έλεγχος αλυσίδας",
  "runs.tamperEvidentNotSignedAnything":
    "Δείχνει αν παραποιήθηκε, χωρίς υπογραφή. Οτιδήποτε μπορεί να γράψει σε αυτήν τη βάση δεδομένων μπορεί και να ξανασφραγίσει τις γραμμές της.",
  "runs.walkingTheChain": "Διάσχιση της αλυσίδας…",
  "runs.readingRuns": "Ανάγνωση των run...",
  "runs.selectARunToRead": "Επιλέξτε ένα Run για να διαβάσετε το ίχνος του.",
  "runs.recordedRuns": "Καταγεγραμμένα run",
  "runs.run": "Run",
  "runs.actor": "Δράστης",
  "runs.outcome": "Αποτέλεσμα",
  "runs.gate": "Gate",
  "runs.started": "Ξεκίνησε",
  "runs.duration": "Διάρκεια",
  "runs.task": "Task {task}",
  "runs.thisBuildCannotReadThis": "Αυτή η έκδοση δεν μπορεί να διαβάσει αυτό το gate.",
  "runs.tervinCouldStopThisAction": "Το Tervin μπορούσε να σταματήσει αυτήν την ενέργεια.",
  "runs.thisWasNotAnEnforceable": "Αυτό δεν ήταν gate που μπορούσε να επιβληθεί.",
  "runs.olderRuns": "Παλιότερα run",
  "runs.readingTheSelectedTrace": "Ανάγνωση του επιλεγμένου ίχνους...",
  "runs.copyAsMarkdown": "Αντιγραφή ως Markdown",
  "runs.copyAsInTotoStatement": "Αντιγραφή ως in-toto statement",
  "runs.copyingTheSelectedTrace": "Αντιγραφή του επιλεγμένου ίχνους…",
  "runs.theStoredInlineOutputCould":
    "Η αποθηκευμένη ενσωματωμένη έξοδος δεν ήταν δυνατό να αποκωδικοποιηθεί.",
  "runs.checkpoints": "Checkpoint",
  "runs.openInReview": "Άνοιγμα στο Review",
  "runs.after": "μετά την {command}",
  "runs.replay": "Αναπαραγωγή",
  "runs.replay2": "Αναπαραγωγή του {name}",
  "runs.replayIsDeterministic": "Η αναπαραγωγή είναι ντετερμινιστική",
  "runs.tervinReRunsTheRecorded":
    "Το Tervin ξανατρέχει τα καταγεγραμμένα συμβάντα με τη σειρά. Δεν καλεί μοντέλο και δεν γράφει αρχείο, οπότε μια αναπαραγωγή αποδεικνύει τι συνέβη, όχι τι θα συνέβαινε τώρα.",
  "runs.to": "{a} έως {b}",
  "runs.pipelineSteps": "Βήματα pipeline",
  "runs.noStepSummaryBesideThis":
    "Δεν υπάρχει σύνοψη βημάτων δίπλα σε αυτό το Block: εκτελέστηκε πριν υπάρξει το run.json, ή ήταν --dry-run. Αναζητήθηκε το {lookedAt}.",
  "runs.perRunJsonWrittenBy": "ανά run.json, γραμμένο από το script",
  "runs.refused": "αρνήθηκε",
  "runs.ran": "εκτελέστηκε",
  "runs.exit": "έξοδος {exit}",
  "runs.byScriptsWardenMjs": "από το scripts/warden.mjs: {refusedBecause}",
  "runs.selectedRunTrace": "Ίχνος του επιλεγμένου run",
  "runs.run2": "Run {id}",
  "runs.tervinObservedThisActionAnd":
    "Το Tervin παρατήρησε αυτήν την ενέργεια και δεν μπορούσε να τη σταματήσει.",
  "runs.thisBuildCannotReadThe": "Αυτή η έκδοση δεν μπορεί να διαβάσει το gate που κατέγραψε αυτή η γραμμή.",
  "runs.noGateWasAsked": "Δεν ζητήθηκε gate.",
  "runs.ended": "Τελείωσε",
  "runs.exitCode": "Κωδικός εξόδου",
  "runs.noExitCodeWasRecorded": "Δεν καταγράφηκε κωδικός εξόδου.",
  "runs.role": "Ρόλος",
  "runs.noRoleWasRecordedOn": "Δεν καταγράφηκε ρόλος σε αυτό το Run.",
  "runs.task2": "Task",
  "runs.noTaskWasRecordedOn":
    "Δεν καταγράφηκε Task σε αυτό το Run. Μια εκκίνηση από το Board καταγράφει ένα.",
  "runs.noSpecWasRecordedOn":
    "Δεν καταγράφηκε Spec σε αυτό το Run. Μια εκκίνηση από το Board καταγράφει ένα όπου το Task έχει εγκεκριμένο Spec.",
  "runs.cost": "Κόστος",
  "runs.noCostWasRecordedOn": "Δεν καταγράφηκε κόστος σε αυτό το Run.",
  "runs.tervinRecordsNoLinkFrom":
    "Το Tervin δεν καταγράφει σύνδεσμο από ένα Run σε άλλο, οπότε δεν σχεδιάζεται κανένας εδώ.",
  "runs.theSealCoversTheRun":
    "Η σφραγίδα καλύπτει τη γραμμή του Run, όχι τα μεταβλητά συμβάντα του Block ή του Thread του.",
  "runs.recordedRunRowAndSeal": "Καταγεγραμμένη γραμμή Run και σφραγίδα",
  "runs.findingsItLeftOnA": "Ευρήματα που άφησε σε ένα Task",
  "runs.theSidecarsClaimsKeptOn":
    "Οι ισχυρισμοί του sidecar, κρατημένοι στο Task στο «Από αξιολογητές» στο Review. Η σφραγίδα δεν τους καλύπτει.",
  "runs.onlyTheFirst200Are": "Διαβάζονται μόνο τα πρώτα 200.",
  "runs.onTask": "{path}:{line} ({side}){kept}: {text} {state}, στο Task {taskId}.",
  "runs.namedBlock": "Κατονομασμένο Block",
  "runs.blockExit": "Block {id} · {status} · έξοδος",
  "runs.notRecorded": "δεν καταγράφηκε",
  "runs.ms": "{durationMs} ms",
  "runs.durationNotRecorded": "η διάρκεια δεν καταγράφηκε",
  "runs.storedInlineOutputOnlySpill":
    "Μόνο αποθηκευμένη ενσωματωμένη έξοδος. Τα αρχεία υπερχείλισης δεν διαβάζονται. Καταγράφηκαν {totalBytes} byte συνολικά.",
  "runs.outputWasTruncated": "Η έξοδος περικόπηκε.",
  "runs.recordedBlockFields": "Καταγεγραμμένα πεδία Block",
  "runs.thisRunNamesNoBlock": "Αυτό το Run δεν κατονομάζει Block.",
  "runs.theNamedBlockIsNot": "Το κατονομασμένο Block δεν είναι διαθέσιμο: {blockId}.",
  "runs.threadEvents": "Συμβάντα Thread",
  "runs.theseAreTheThreadsEvents":
    "Αυτά είναι τα συμβάντα του Thread με τη σειρά που αποθηκεύτηκαν, όχι αιτιακό χρονολόγιο αυτού του Run.",
  "runs.storedEventRowsReadLimit":
    "Διαβάστηκαν {eventRowsRead} αποθηκευμένες γραμμές συμβάντων, όριο {eventLimit}. {n} αποκωδικοποιήθηκαν.",
  "runs.couldNotBeDecoded": "{unreadable} δεν μπόρεσαν να αποκωδικοποιηθούν.",
  "runs.theReadReachedItsLimit": "Η ανάγνωση έφτασε στο όριό της. Ίσως μένουν περισσότερα συμβάντα Thread.",
  "runs.thisRunNamesNoThread": "Αυτό το Run δεν κατονομάζει Thread.",
  "runs.theThreadRecordIsNot": "Η καταγραφή του Thread δεν υπάρχει.",
  "runs.noThreadEventsWereRetained":
    "Δεν διατηρήθηκαν συμβάντα Thread σε αυτήν την ανάγνωση. Η πολιτική διατήρησης ίσως τα αφαίρεσε. Αυτό δεν σημαίνει ότι δεν συνέβη τίποτα.",
  "runs.handoff": "handoff",
  "runs.observedTervinCouldNotStop": "παρατηρήθηκε: το Tervin δεν μπορούσε να σταματήσει αυτήν την ενέργεια",
  "runs.recordedEvent": "Καταγεγραμμένο συμβάν",
  "sparkline.noTokensReported": "δεν αναφέρθηκαν token",
  "tabMenu.renameTab": "Μετονομασία καρτέλας",
  "tabMenu.colour": "Χρώμα: {c}",
  "tabMenu.noColour": "Χωρίς χρώμα",
  "tabMenu.group": "Ομάδα…",
  "tabMenu.group2": "Ομάδα: {g}",
  "tabMenu.leaveGroup": "Έξοδος από την ομάδα",
  "tabMenu.closeTab": "Κλείσιμο καρτέλας",
  "timeline.approvalRequested": "ζητήθηκε έγκριση",
  "timeline.at": "{kind} στις {at}",
  "timeline.playhead": "Κεφαλή αναπαραγωγής",
  "timeline.pause": "Παύση",
  "timeline.play": "Αναπαραγωγή",
  "timeline.playbackSpeedTimesPressTo": "Ταχύτητα αναπαραγωγής, {speed} φορές. Πατήστε για εναλλαγή.",
  "timeline.playbackSpeed": "Ταχύτητα αναπαραγωγής",
  "timeline.live": "Ζωντανά",
  "timeline.scrubbed": "Μετά από μετακίνηση",
  "toast.dismiss": "Παράβλεψη",
  "themefile.readAndNotKeptAs":
    "Διαβάστηκαν και δεν κρατήθηκαν, επειδή μια παλέτα δεν έχει θέση για αυτά: {dropped}.",
  "themefile.anIdMayHoldLowercase":
    "Ένα id μπορεί να έχει πεζά γράμματα, ψηφία, - και _, να αρχίζει με γράμμα ή ψηφίο και να φτάνει τους {mAXTHEMEID} χαρακτήρες. Το {jSON} δεν μπορεί να είναι όνομα αρχείου, και μια παλέτα εξάγεται με το id της.",
  "themefile.thatFileIsNotJson": "Αυτό το αρχείο δεν είναι JSON: {reason}",
  "themefile.lineOfThatFileIs":
    "Η γραμμή {what} αυτού του αρχείου δεν είναι γραμμή key = value, οπότε δεν είναι θέμα Ghostty.",
  "themefile.thatFileSetsWhichTervin":
    "Αυτό το αρχείο ορίζει το {key}, το οποίο το Tervin δεν διαβάζει. Διαβάζεται μόνο ένα θέμα Ghostty που έχει μόνο τα χρώματά του, οπότε μια ολόκληρη διαμόρφωση απορρίπτεται αντί να χρησιμοποιηθεί κατά το ήμισυ.",
  "themefile.paletteIsNotOneOf":
    "Το \"palette = {value}\" δεν είναι ένα από palette 0 έως 15 ακολουθούμενο από χρώμα.",
  "themefile.thatFileSetsTwiceAnd":
    "Αυτό το αρχείο ορίζει το {slot} δύο φορές, και δεν υπάρχει τρόπος να ξέρει κανείς ποια εννοούνταν.",
  "themefile.thatFileGivesAsWhich": "Αυτό το αρχείο δίνει το {slot} ως {jSON}, που δεν είναι χρώμα #rrggbb.",
  "themefile.thatGhosttyThemeHasNo": "Αυτό το θέμα Ghostty δεν έχει {missing}.",
  "themefile.thatFileIsNotA":
    "Αυτό το αρχείο δεν είναι λίστα ιδιοτήτων με ένα λεξικό, οπότε δεν είναι σχήμα χρωμάτων iTerm2.",
  "themefile.thatFileHoldsWhichIs":
    "Αυτό το αρχείο έχει {jSON}, που δεν είναι χρώμα. Διαβάζεται μόνο ένα σχήμα χρωμάτων iTerm2, οπότε ένα ολόκληρο αρχείο προτιμήσεων απορρίπτεται αντί να χρησιμοποιηθεί κατά το ήμισυ.",
  "themefile.thatFileGivesItsTwice":
    "Αυτό το αρχείο δίνει στο {slot} το {field} του δύο φορές, και δεν υπάρχει τρόπος να ξέρει κανείς ποια εννοούνταν.",
  "themefile.thatFileGivesWithoutA":
    "Αυτό το αρχείο δίνει το {slot} χωρίς κόκκινη, πράσινη και μπλε συνιστώσα μεταξύ 0 και 1.",
  "themefile.thatIterm2ColourSchemeHas": "Αυτό το σχήμα χρωμάτων iTerm2 δεν έχει {missing}.",
  "themes.dark": "Σκοτεινό",
  "themes.light": "Ανοιχτό",
  "themes.aStoredTheme": "ένα αποθηκευμένο θέμα",
  "themes.notAnObject": "δεν είναι αντικείμενο",
  "themes.noId": "χωρίς id",
  "themes.paletteHasNoName": "η παλέτα {id} δεν έχει όνομα",
  "themes.paletteHasNoNote": "η παλέτα {id} δεν έχει σημείωση",
  "themes.paletteDoesNotSayWhether": "η παλέτα {id} δεν λέει αν σχεδιάστηκε για σκοτεινό ή ανοιχτό φόντο",
  "themes.paletteHasNoAnsiColours": "η παλέτα {id} δεν έχει χρώματα ANSI",
  "themes.paletteIsNotAHex": "παλέτα {id}: το {key} δεν είναι χρώμα hex",
  "themes.paletteBackgroundIsNotA": "παλέτα {id}: το φόντο δεν είναι χρώμα hex",
  "themes.paletteAnsiIsNotA": "παλέτα {id}: το ansi.{key} δεν είναι χρώμα hex",
  "themes.moreThanCustomPalettesThe":
    "πάνω από {mAXCUSTOMPALETTES} προσαρμοσμένες παλέτες. Οι υπόλοιπες δεν φορτώθηκαν",
  "themes.paletteUsesTheIdOf": "η παλέτα {jSON} χρησιμοποιεί το id μιας ενσωματωμένης παλέτας",
  "themes.paletteUsesAnIdKept": "η παλέτα {jSON} χρησιμοποιεί id που κρατείται για επεκτάσεις",
  "themes.paletteUsesAnIdKept2":
    "η παλέτα {jSON} χρησιμοποιεί id που κρατείται για τη διαμόρφωση Ghostty σας",
  "themes.paletteIsListedTwice": "η παλέτα {jSON} καταγράφεται δύο φορές",
  "api.inThisWorktree": "σε αυτό το worktree",
  "api.inTheProjectOutsideThis": "στο έργο, έξω από αυτό το worktree",
  "api.inYourHomeDirectory": "στον αρχικό σας κατάλογο",
  "api.outsideTheProject": "έξω από το έργο",
  "api.inASystemDirectory": "σε κατάλογο συστήματος",
  "api.partOfThisLineCould":
    "Μέρος αυτής της γραμμής δεν ήταν δυνατό να διαβαστεί, επειδή τα εισαγωγικά δεν ισοσκελίζουν, οπότε τυχόν διαδρομή σε αυτό δεν είναι στη λίστα πιο κάτω.",
  "api.isExpandedByTheShell":
    "Το `{text}` αναπτύσσεται από το shell, οπότε το τι κατονομάζει αποφασίζεται αφού το Tervin έχει κοιτάξει.",
  "api.isASubstitutionSoWhat":
    "Το `{text}` είναι υποκατάσταση, οπότε το τι κατονομάζει το αποφασίζει το shell και μπορεί να είναι οπουδήποτε.",
  "api.wasGivenARecursiveFlag":
    "Στο `{program}` δόθηκε αναδρομική επιλογή, οπότε φτάνει σε όλα όσα βρίσκονται κάτω από τις διαδρομές πιο κάτω, όχι μόνο στις ίδιες τις διαδρομές.",
  "api.allowedByAGate": "Επιτράπηκε από gate",
  "api.refusedByAGate": "Gate το αρνήθηκε",
  "api.heldAndNobodyAnswered": "Κρατήθηκε, και δεν απάντησε κανείς",
  "api.observedNotGated": "Παρατηρήθηκε, χωρίς gate",
  "api.nothingAsked": "Δεν ζητήθηκε τίποτα",
  "api.aGateThisBuildCannot": "Gate που αυτή η έκδοση δεν μπορεί να διαβάσει",
  "api.succeeded": "Πέτυχε",
  "api.failed": "Απέτυχε",
  "api.interrupted": "Διακόπηκε",
  "api.endedUnobserved": "Τελείωσε, χωρίς παρατήρηση",
  "api.neverRan": "Δεν εκτελέστηκε ποτέ",
  "api.anEndingThisBuildCannot": "Τέλος που αυτή η έκδοση δεν μπορεί να διαβάσει",
  "api.endedNoExitStatus": "Τελείωσε, χωρίς κατάσταση εξόδου",
  "arena.notObservedRunningInThis": "δεν παρατηρήθηκε να εκτελείται σε αυτό το παράθυρο",
  "arena.tokensOnlyTok": "μόνο token, {tokens} token",
  "arena.notReported": "δεν αναφέρθηκε",
  "board.backlog": "Backlog",
  "board.inProgress": "Σε εξέλιξη",
  "board.reviewAndApproval": "Αξιολόγηση και έγκριση",
  "board.toDo": "Προς εκτέλεση",
  "board.inReview": "Σε αξιολόγηση",
  "board.done": "Έγιναν",
  "board.workNobodyHasStartedHas": "δουλειά που δεν ξεκίνησε κανείς δεν έχει τίποτα προς αξιολόγηση",
  "board.aHeldCardHasNot": "μια κάρτα σε αναμονή δεν έχει δουλευτεί, οπότε δεν υπάρχει αποτέλεσμα να κριθεί",
  "board.queuedForAnAgentIs": "σε ουρά για agent δεν είναι το ίδιο με ολοκληρωμένο από agent",
  "board.aBlockedCardIsUnblocked":
    "μια μπλοκαρισμένη κάρτα ξεμπλοκάρεται πριν αξιολογηθεί, δεν αξιολογείται όσο είναι κολλημένη",
  "board.thisMoveIsNotIn":
    "αυτή η μετακίνηση δεν είναι στον πίνακα μεταβάσεων, και δεν έχει καταγραφεί λόγος γι’ αυτό",
  "broadcasttabs.aShell": "ένα shell",
  "broadcasttabs.pane": "{name} (πλαίσιο {ids})",
  "disclosure.guided": "Καθοδηγούμενο",
  "disclosure.standard": "Τυπικό",
  "disclosure.expert": "Ειδικού",
  "disclosure.tervinHasNoLevelThat": "Το Tervin δεν έχει επίπεδο που να αφαιρεί μια επιβεβαίωση ασφαλείας.",
  "disclosure.yourDisclosureLevelWasStored":
    "Το επίπεδο εμφάνισής σας ήταν αποθηκευμένο ως {quoted}, που δεν είναι επίπεδο του Tervin, οπότε ισχύει το {disclosure}.{bypass} Η επιλογή ενός στις Ρυθμίσεις το αντικαθιστά.",
  "ghostty.aLaterLineReplacesIt": "Μια μεταγενέστερη γραμμή το αντικαθιστά.",
  "ghostty.aLaterLineClearsIt": "Μια μεταγενέστερη γραμμή το καθαρίζει.",
  "ghostty.itCountsBytesAndTervin":
    "Μετρά byte και το Tervin μετρά γραμμές. Χρησιμοποιείται το scrollback-limit-lines.",
  "ghostty.programsInAPaneCan":
    "Τα προγράμματα σε πλαίσιο μπορούν να χρησιμοποιούν το ποντίκι στο Tervin, και η Εναλλαγή αναφοράς ποντικιού το κρατά μακριά από ένα πλαίσιο κάθε φορά.",
  "ghostty.settingsAppearancePasteWithA":
    "Οι Ρυθμίσεις, Εμφάνιση, Επικόλληση με κλικ, έχουν το μεσαίο κουμπί. Το Tervin κάνει επικόλληση με ένα κουμπί.",
  "ghostty.aDimmedPaneFadesToward": "Ένα ξεθωριασμένο πλαίσιο σβήνει προς το φόντο του ίδιου του terminal.",
  "ghostty.tervinAsksYouEachTime":
    "Το Tervin σας ρωτά κάθε φορά που ένα πρόγραμμα θέλει να διαβάσει το πρόχειρο, και κανένα αρχείο δεν το αλλάζει.",
  "ghostty.whetherAProgramMayWrite":
    "Το αν ένα πρόγραμμα μπορεί να γράψει στο πρόχειρο ερωτάται ή απορρίπτεται στο Tervin, και κανένα αρχείο δεν το αλλάζει.",
  "ghostty.tervinsOwnQuestionBeforeA":
    "Η ερώτηση του ίδιου του Tervin πριν από μια επικόλληση μένει, ό,τι κι αν λέει ένα αρχείο.",
  "ghostty.tervinHasItsOwnSetting":
    "Το Tervin έχει δική του ρύθμιση γι’ αυτό, που δεν λαμβάνεται από το Ghostty.",
  "ghostty.tervinHasItsOwnSettings":
    "Το Tervin έχει δικές του ρυθμίσεις για το κουδούνι, που δεν λαμβάνονται από το Ghostty.",
  "ghostty.tervinLeavesWhatIsOver":
    "Το Tervin αφήνει ό,τι περισσεύει από ολόκληρες στήλες και γραμμές δεξιά και κάτω.",
  "ghostty.tervinDrawsThatSpaceAs": "Το Tervin σχεδιάζει αυτόν τον χώρο ως το φόντο του ίδιου του terminal.",
  "ghostty.usedAsTheLeastTervin": "Χρησιμοποιείται ως {least}, το ελάχιστο που επιτρέπει το Tervin.",
  "ghostty.usedAsTheMostTervin": "Χρησιμοποιείται ως {most}, το μέγιστο που επιτρέπει το Tervin.",
  "ghostty.tervinTakesOnlyTheName": "Το Tervin παίρνει εδώ μόνο το όνομα ενός βάρους, όπως Light ή SemiBold.",
  "ghostty.ofAFontsAxesTervin":
    "Από τους άξονες μιας γραμματοσειράς το Tervin ορίζει το βάρος, wght, και κανέναν άλλο.",
  "ghostty.itIsNotAWeight": "Δεν είναι βάρος.",
  "ghostty.ofAFontWithFixed": "Σε γραμματοσειρά με σταθερά βάρη το Tervin σχεδιάζει το πλησιέστερο.",
  "ghostty.tervinCopiesToTheClipboard": "Το Tervin αντιγράφει στο πρόχειρο. Δεν έχει δεύτερο για επιλογές.",
  "ghostty.ghosttyCopiesToASecond":
    "Το Ghostty αντιγράφει εδώ σε δεύτερο πρόχειρο, που το Tervin δεν έχει, οπότε δεν αντιγράφεται τίποτα.",
  "ghostty.itIsNotOneOf": "Δεν είναι μία από τις τιμές του Ghostty.",
  "ghostty.itAsksFirstAsV": "Ρωτά πρώτα όπως το ⌘V, και όχι όσο ένα πρόγραμμα χρησιμοποιεί το ποντίκι.",
  "ghostty.aRightClickOpensThe":
    "Ένα δεξί κλικ ανοίγει το μενού του πλαισίου στο Tervin, ή κάνει επικόλληση.",
  "ghostty.itIsNotAnOpacity": "Δεν είναι αδιαφάνεια.",
  "ghostty.dimmedByTheMostTervin": "Ξεθωριασμένο κατά {dim}%, το μέγιστο που επιτρέπει το Tervin.",
  "ghostty.itIsNotASize": "Δεν είναι μέγεθος.",
  "ghostty.itIsNotANumber": "Δεν είναι αριθμός γραμμών.",
  "ghostty.itIsNotAContrast": "Δεν είναι λόγος αντίθεσης.",
  "ghostty.itIsNotANumber2": "Δεν είναι αριθμός στιγμών, ή δύο.",
  "ghostty.theLeftAndTheRight": "το αριστερό και το δεξί",
  "ghostty.theTopAndTheBottom": "το πάνω και το κάτω",
  "ghostty.usedAsForBothTervin":
    "Χρησιμοποιείται ως {space} και για τα δύο: το Tervin έχει έναν αριθμό για {sides}.",
  "ghostty.tervinDrawsABlockA": "Το Tervin σχεδιάζει μπλοκ, μπάρα ή υπογράμμιση.",
  "ghostty.itIsNotTrueOr": "Δεν είναι true ή false.",
  "ghostty.line": "{config}, γραμμή {line}",
  "ghostty.thisLine": "Αυτή η γραμμή",
  "ghostty.notUsed": "Δεν χρησιμοποιείται: {problem}.",
  "ghostty.tervinHasNoSettingFor": "Το Tervin δεν έχει ρύθμιση γι’ αυτό.",
  "ghostty.tervinsPaletteHoldsTheColours": "Η παλέτα του Tervin κρατά τα χρώματα 0 έως 15.",
  "ghostty.itHoldsACharacterA": "Περιέχει χαρακτήρα που το όνομα μιας γραμματοσειράς δεν μπορεί να έχει.",
  "ghostty.ghosttyUsesItOnlyWith":
    "Το Ghostty το χρησιμοποιεί μόνο με ένα font-family, και δεν έχει οριστεί κανένα.",
  "ghostty.theLineSetsTheWeight": "Η γραμμή {key} ορίζει το βάρος.",
  "ghostty.tervinTakesTheBackgroundThe":
    "Το Tervin παίρνει από ένα θέμα το φόντο, το κείμενο, τον δρομέα και τα χρώματα 0 έως 15.",
  "ghostty.tervinStopsAtTheFirst":
    "Το Tervin σταματά στην πρώτη καρτέλα, ενώ το Ghostty γυρίζει στην τελευταία.",
  "ghostty.tervinStopsAtTheLast":
    "Το Tervin σταματά στην τελευταία καρτέλα, ενώ το Ghostty γυρίζει στην πρώτη.",
  "ghostty.tervinHasNoKeyTables":
    "Το Tervin δεν έχει πίνακες πλήκτρων, όπου ένα πλήκτρο σημαίνει κάτι άλλο μέχρι να βγείτε από τον πίνακα.",
  "ghostty.thatActionTakesNoParameter": "Αυτή η ενέργεια δεν δέχεται παράμετρο.",
  "ghostty.itDoesNotSayBy": "Δεν λέει κατά πόσο.",
  "ghostty.itWouldSendSomethingTo":
    "Θα έστελνε κάτι στο terminal, και το Tervin δεν παίρνει τέτοιο πλήκτρο από αρχείο.",
  "ghostty.withFewerTabsTervinSays":
    "Με λιγότερες καρτέλες το Tervin το λέει, ενώ το Ghostty πηγαίνει στην τελευταία.",
  "ghostty.tervinsStepIs1": "Το βήμα του Tervin είναι 1.",
  "ghostty.tervinsStepIsItsOwn": "Το βήμα του Tervin είναι δικό του.",
  "ghostty.tervinsQuickTerminalHasA":
    "Το γρήγορο terminal του Tervin έχει δικό του πλήκτρο σε όλο το σύστημα, στις Ρυθμίσεις, Πληκτρολόγιο.",
  "ghostty.copyIsMacossOwnC": "Η Αντιγραφή είναι το ⌘C του ίδιου του macOS στο Tervin.",
  "ghostty.tervinHasNoActionFor": "Το Tervin δεν έχει ενέργεια γι’ αυτό.",
  "ghostty.itAsksForTheKey":
    "Ζητά πίσω το πλήκτρο όταν δεν συμβαίνει τίποτα, κάτι που το Tervin κάνει μόνο για κλείσιμο, μετακίνηση και μετάβαση σε καρτέλα ή πλαίσιο με αριθμό.",
  "ghostty.itClearsTheLinesAbove":
    "Καθαρίζει τις γραμμές πάνω από αυτό, πράγμα που γίνεται. Τα πλήκτρα του ίδιου του Tervin μένουν. Αλλάζουν από τις Ρυθμίσεις, Πληκτρολόγιο.",
  "ghostty.theKeyItAddsAn": "Το πλήκτρο στο οποίο προσθέτει ενέργεια δεν χρησιμοποιείται.",
  "ghostty.tervinCannotGoOnIn": "Το Tervin δεν μπορεί να συνεχίσει σε παράθυρο που μόλις άνοιξε.",
  "ghostty.aChainLineAddsAn":
    "Μια γραμμή chain του προσθέτει ενέργεια που το Tervin δεν μπορεί, και η μισή δεν είναι όσα λέει η διαμόρφωσή σας.",
  "ghostty.itActsOnThePane": "Ενεργεί στο πλαίσιο που θα έχει τότε το πληκτρολόγιο.",
  "ghostty.aKeyHeldSystemWide": "Ένα πλήκτρο σε όλο το σύστημα ορίζεται στις Ρυθμίσεις, Πληκτρολόγιο.",
  "ghostty.tervinSendsAKeysAction": "Το Tervin στέλνει την ενέργεια ενός πλήκτρου σε ένα πλαίσιο.",
  "ghostty.tervinDoesNotBothAct": "Το Tervin δεν ενεργεί σε ένα πλήκτρο και συγχρόνως το προωθεί.",
  "ghostty.tervinsOwnKeysStaySettings":
    "Τα πλήκτρα του ίδιου του Tervin μένουν. Αλλάζουν από τις Ρυθμίσεις, Πληκτρολόγιο.",
  "ghostty.tervinCannotNameThatKey": "Το Tervin δεν μπορεί να κατονομάσει αυτό το πλήκτρο.",
  "ghostty.escapeLetsGoOfA": "Το Escape αφήνει μια ακολουθία στο Tervin.",
  "ghostty.tervinHasNoActionThat": "Το Tervin δεν έχει ενέργεια που να μην κάνει τίποτα.",
  "ghostty.youChoseTheKeyFor": "Επιλέξατε το πλήκτρο για το «{label}» στο Tervin.",
  "ghostty.youGaveToInTervin": "Δώσατε το {keys} στο «{label}» στο Tervin.",
  "ghostty.yourGhosttyConfigCouldNot": "Η διαμόρφωση Ghostty σας δεν ήταν δυνατό να διαβαστεί: {e}",
  "ghostty.tervinIsUsingYourGhostty":
    "Το Tervin χρησιμοποιεί τη διαμόρφωση Ghostty σας. Οι Ρυθμίσεις, Εμφάνιση, λένε τι πήρε από αυτήν και την απενεργοποιούν.",
  "ghostty.tervinCanUseYourGhostty":
    "Το Tervin μπορεί να χρησιμοποιήσει τη διαμόρφωση Ghostty σας: γραμματοσειρά, θέμα, δρομέα, scrollback και πλήκτρα. Ενεργοποιήστε το στις Ρυθμίσεις, Εμφάνιση.",
  "hostinstall.installOnMuse": "Εγκατάσταση του {plugin} στο Muse",
  "hostinstall.installOn": "Εγκατάσταση του {plugin} στο {host}",
  "hostinstall.activateOnMuse": "Ενεργοποίηση του {plugin} στο Muse",
  "keymap.newPane": "Νέο πλαίσιο",
  "keymap.splitRight": "Διαχωρισμός δεξιά",
  "keymap.splitDown": "Διαχωρισμός κάτω",
  "keymap.closePane": "Κλείσιμο πλαισίου",
  "keymap.focusNextPane": "Εστίαση στο επόμενο πλαίσιο",
  "keymap.focusPreviousPane": "Εστίαση στο προηγούμενο πλαίσιο",
  "keymap.focusPaneLeft": "Εστίαση στο πλαίσιο αριστερά",
  "keymap.focusPaneRight": "Εστίαση στο πλαίσιο δεξιά",
  "keymap.focusPaneUp": "Εστίαση στο πλαίσιο πάνω",
  "keymap.focusPaneDown": "Εστίαση στο πλαίσιο κάτω",
  "keymap.moveDividerLeft": "Μετακίνηση διαχωριστικού αριστερά",
  "keymap.moveDividerRight": "Μετακίνηση διαχωριστικού δεξιά",
  "keymap.moveDividerUp": "Μετακίνηση διαχωριστικού πάνω",
  "keymap.moveDividerDown": "Μετακίνηση διαχωριστικού κάτω",
  "keymap.undoLayoutChange": "Αναίρεση αλλαγής διάταξης",
  "keymap.redoLayoutChange": "Επανάληψη αλλαγής διάταξης",
  "keymap.evenOutPanes": "Ισομερισμός πλαισίων",
  "keymap.focusWaitingPane": "Εστίαση σε πλαίσιο που περιμένει",
  "keymap.swapPaneWithNext": "Ανταλλαγή πλαισίου με το επόμενο",
  "keymap.movePaneLeft": "Μετακίνηση πλαισίου αριστερά",
  "keymap.movePaneRight": "Μετακίνηση πλαισίου δεξιά",
  "keymap.movePaneUp": "Μετακίνηση πλαισίου πάνω",
  "keymap.movePaneDown": "Μετακίνηση πλαισίου κάτω",
  "keymap.duplicatePane": "Διπλότυπο πλαισίου",
  "keymap.reopenClosedTabOrPane": "Άνοιγμα ξανά κλεισμένης καρτέλας ή πλαισίου",
  "keymap.detachPaneToNewTab": "Αποσύνδεση πλαισίου σε νέα καρτέλα",
  "keymap.floatPaneOrPutBack": "Αιώρηση πλαισίου, ή επαναφορά",
  "keymap.dockPaneLeft": "Αγκύρωση πλαισίου αριστερά",
  "keymap.dockPaneRight": "Αγκύρωση πλαισίου δεξιά",
  "keymap.dockPaneBottom": "Αγκύρωση πλαισίου κάτω",
  "keymap.focusFloatingOrDocked": "Εστίαση σε αιωρούμενο ή αγκυρωμένο",
  "keymap.newSpace": "Νέος χώρος",
  "keymap.nextSpace": "Επόμενος χώρος",
  "keymap.previousSpace": "Προηγούμενος χώρος",
  "keymap.newTabInThisSplit": "Νέα καρτέλα σε αυτόν τον διαχωρισμό",
  "keymap.joinAnotherSplitsTabs": "Ένωση με τις καρτέλες άλλου διαχωρισμού",
  "keymap.leaveThisSplitsTabs": "Έξοδος από τις καρτέλες αυτού του διαχωρισμού",
  "keymap.movePaneToNewWindow": "Μετακίνηση πλαισίου σε νέο παράθυρο",
  "keymap.moveTabToNewWindow": "Μετακίνηση καρτέλας σε νέο παράθυρο",
  "keymap.newTab": "Νέα καρτέλα",
  "keymap.newTabInAGit": "Νέα καρτέλα σε Git worktree",
  "keymap.newTerminal": "Νέο terminal",
  "keymap.newWindow": "Νέο παράθυρο",
  "keymap.closeTab": "Κλείσιμο καρτέλας",
  "keymap.nextTab": "Επόμενη καρτέλα",
  "keymap.previousTab": "Προηγούμενη καρτέλα",
  "keymap.cycleTabs": "Εναλλαγή καρτελών",
  "keymap.cycleTabsBackwards": "Εναλλαγή καρτελών αντίστροφα",
  "keymap.moveTabEarlier": "Μετακίνηση καρτέλας νωρίτερα",
  "keymap.moveTabLater": "Μετακίνηση καρτέλας αργότερα",
  "keymap.commandPalette": "Παλέτα εντολών",
  "keymap.palettePreviousChord": "Παλέτα, προηγούμενος συνδυασμός",
  "keymap.findInTerminal": "Εύρεση στο terminal",
  "keymap.searchEverywhere": "Αναζήτηση παντού",
  "keymap.savedCommands": "Αποθηκευμένες εντολές",
  "keymap.jumpToADirectory": "Μετάβαση σε κατάλογο",
  "keymap.commandHistory": "Ιστορικό εντολών",
  "keymap.describeACommand": "Περιγραφή εντολής",
  "keymap.dictateOrStop": "Υπαγόρευση, ή διακοπή",
  "keymap.pasteHistory": "Ιστορικό επικόλλησης",
  "keymap.findNext": "Εύρεση επόμενου",
  "keymap.findPrevious": "Εύρεση προηγούμενου",
  "keymap.keyboardReference": "Αναφορά πληκτρολογίου",
  "keymap.closeOverlay": "Κλείσιμο επικάλυψης",
  "keymap.pinTheAgentsPanel": "Καρφίτσωμα του πίνακα Agents",
  "keymap.toggleFileExplorer": "Εναλλαγή εξερευνητή αρχείων",
  "keymap.hideOrShowTabStrip": "Απόκρυψη ή εμφάνιση γραμμής καρτελών",
  "keymap.settings": "Ρυθμίσεις",
  "keymap.terminalSurface": "Επιφάνεια Terminal",
  "keymap.boardSurface": "Επιφάνεια Board",
  "keymap.agentsSurface": "Επιφάνεια Agents",
  "keymap.reviewSurface": "Επιφάνεια Review",
  "keymap.historySurface": "Επιφάνεια Ιστορικό",
  "keymap.graphSurface": "Επιφάνεια Graph",
  "keymap.usageSurface": "Επιφάνεια Χρήση",
  "keymap.diagnosticsSurface": "Επιφάνεια Διαγνωστικά",
  "keymap.settingsSurface": "Επιφάνεια Ρυθμίσεις",
  "keymap.connections": "Συνδέσεις",
  "keymap.newThread": "Νέο Thread",
  "keymap.switchAgentProfile": "Αλλαγή προφίλ agent",
  "keymap.interruptTheCurrentTurn": "Διακοπή του τρέχοντος γύρου",
  "keymap.denyThisPanesRequest": "Απόρριψη του αιτήματος αυτού του πλαισίου",
  "keymap.interruptFromComposer": "Διακοπή από το πεδίο μηνύματος",
  "keymap.cycleAgentMode": "Εναλλαγή λειτουργίας agent",
  "keymap.sendToAgent": "Αποστολή σε agent",
  "keymap.routeToAgentOrTerminal": "Δρομολόγηση σε agent ή terminal",
  "keymap.selectAll": "Επιλογή όλων",
  "keymap.clearTerminal": "Καθαρισμός terminal",
  "keymap.copyWithLinesJoined": "Αντιγραφή με ενωμένες γραμμές",
  "keymap.showACoveredValue": "Εμφάνιση καλυμμένης τιμής",
  "keymap.toggleMouseReporting": "Εναλλαγή αναφοράς ποντικιού",
  "keymap.increaseFontSize": "Αύξηση μεγέθους γραμματοσειράς",
  "keymap.decreaseFontSize": "Μείωση μεγέθους γραμματοσειράς",
  "keymap.resetFontSize": "Επαναφορά μεγέθους γραμματοσειράς",
  "keymap.completeThisCommand": "Συμπλήρωση αυτής της εντολής",
  "keymap.broadcastInputToThisTab": "Μετάδοση εισόδου σε αυτήν την καρτέλα",
  "keymap.viModeScrollback": "Scrollback σε λειτουργία vi",
  "keymap.hintLinksPathsAndHashes": "Υπόδειξη συνδέσμων, διαδρομών και hash",
  "keymap.takeSuggestedWord": "Λήψη προτεινόμενης λέξης",
  "keymap.ignoreThisSuggestion": "Παράβλεψη αυτής της πρότασης",
  "keymap.previousBlock": "Προηγούμενο Block",
  "keymap.nextBlock": "Επόμενο Block",
  "keymap.previousBookmark": "Προηγούμενος σελιδοδείκτης",
  "keymap.nextBookmark": "Επόμενος σελιδοδείκτης",
  "keymap.aSpaceAtEitherEnd":
    "Ένα κενό σε οποιοδήποτε άκρο θα ήταν αόρατο στην ετικέτα της σύνδεσης πλήκτρου. Γράψτε \\x20 όπου εννοείται κενό στην άκρη, ώστε η γραμμή να δείχνει τι στέλνει.",
  "keymap.xNeedsTwoHexDigits": "Το \\x χρειάζεται δύο δεκαεξαδικά ψηφία, όπως \\x1b.",
  "keymap.xIsPastTheOne":
    "Το \\x{hex} ξεπερνά το εύρος ενός byte που καλύπτει αυτή η διαφυγή (00–7F). Για code point πάνω από αυτό γράψτε \\uXXXX, ή τον ίδιο τον χαρακτήρα.",
  "keymap.uNeedsFourHexDigits": "Το \\u χρειάζεται τέσσερα δεκαεξαδικά ψηφία, όπως \\u00e9.",
  "keymap.uIsHalfOfA":
    "Το \\u{hex} είναι το ένα μισό ενός surrogate pair, που καμία ακολουθία byte UTF-8 δεν μπορεί να μεταφέρει μόνη της. Γράψτε τον ίδιο τον χαρακτήρα.",
  "keymap.theTextEndsInA":
    "Το κείμενο τελειώνει με μία μοναχική ανάστροφη κάθετο. Γράψτε \\\\ για κυριολεκτική.",
  "keymap.isNotAnEscapeThis":
    "Το \\{next} δεν είναι διαφυγή που διαβάζει αυτό το πεδίο. Ολόκληρη η λίστα: \\\\, \\r, \n, \\t, \\xHH και \\uXXXX.",
  "keymap.goToATabBy": "Μετάβαση σε καρτέλα κατά τη θέση της",
  "keymap.goToTab": "Μετάβαση στην καρτέλα {arg}",
  "keymap.sendTextToThePane": "Αποστολή κειμένου στο πλαίσιο",
  "keymap.theTextAsItWill":
    "Το κείμενο όπως θα σταλεί, με κάθε byte ορατό: κυριολεκτικοί χαρακτήρες και \\\\, \\r, \n, \\t, \\xHH (00-7F) και \\uXXXX. Δεν προστίθεται τίποτα, οπότε μια σύνδεση πλήκτρου που εννοεί να πατήσει Return τελειώνει σε \\r.",
  "keymap.then": "μετά {label}",
  "keymap.movesToTheStartOf": "πηγαίνει στην αρχή της γραμμής",
  "keymap.interruptsTheRunningCommand": "διακόπτει την εντολή που εκτελείται",
  "keymap.signalsEndOfFile": "σηματοδοτεί τέλος αρχείου",
  "keymap.movesToTheEndOf": "πηγαίνει στο τέλος της γραμμής",
  "keymap.killsToTheEndOf": "διαγράφει ως το τέλος της γραμμής",
  "keymap.searchesHistoryBackwards": "αναζητά το ιστορικό προς τα πίσω",
  "keymap.killsTheLine": "διαγράφει τη γραμμή",
  "keymap.deletesTheWordBeforeThe": "διαγράφει τη λέξη πριν από τον δρομέα",
  "keymap.suspendsTheRunningCommand": "αναστέλλει την εντολή που εκτελείται",
  "keymap.anOverlayIsAField": "μια επικάλυψη είναι ένα πεδίο με μια λίστα από κάτω",
  "keymap.theComposerIsABox": "το πεδίο μηνύματος είναι ένα πλαίσιο όπου πληκτρολογείτε ένα prompt",
  "keymap.aChordWithNoModifier":
    "Ένας συνδυασμός χωρίς πλήκτρο τροποποίησης είναι κανονική πληκτρολόγηση, και {field}: το πλήκτρο θα απαντούσε σε αυτήν την ενέργεια αντί να φτάσει στο πεδίο. {advice}",
  "keymap.aBindingHereWouldTake": "{named} Μια σύνδεση πλήκτρου εδώ θα το έπαιρνε από το terminal. {advice}",
  "keymap.aChordWithNoModifier2":
    "Ένας συνδυασμός χωρίς πλήκτρο τροποποίησης είναι κανονική πληκτρολόγηση, και το terminal δεν θα λάμβανε ποτέ το πλήκτρο. {advice}",
  "keymap.ctrlAtAShellPrompt":
    "Το Ctrl-{chord} {taken} σε προτροπή shell. Αν το συνδέσετε εδώ, το παίρνετε από το terminal.",
  "keymap.isNotAValidChord": "Το «{keys}» δεν είναι έγκυρος συνδυασμός ή ακολουθία συνδυασμών.",
  "layouts.theTerminalProfileIsNo":
    "Το προφίλ terminal {profileId} δεν είναι πια στο terminals.toml, οπότε τα {titles} στο «{name}» ανοίγουν χωρίς το θέμα και τη γραμματοσειρά του. Όσα εκτελούν δεν επηρεάζονται: η εντολή, ο κατάλογος και το περιβάλλον αποθηκεύτηκαν με τη διαμόρφωση.",
  "layouts.and": "{quoted} και {quoted2}",
  "layouts.aControlCharacterWhichA":
    "έναν χαρακτήρα ελέγχου, που ένας επεξεργαστής γραμμής διαβάζει ως πλήκτρο",
  "layouts.aBidirectionalFormattingCharacterWhich":
    "έναν χαρακτήρα αμφίδρομης μορφοποίησης, που αλλάζει τη σειρά με την οποία σχεδιάζεται η εντολή",
  "layouts.aLineOrParagraphSeparator":
    "ένα διαχωριστικό γραμμής ή παραγράφου, που μια προβολή μπορεί να σχεδιάσει ως τέλος γραμμής",
  "layouts.aLoneSurrogateHalfOf": "ένα μοναχικό surrogate, μισό χαρακτήρα, που θα πληκτρολογούνταν ως U+FFFD",
  "layouts.notTypedItHoldsThe":
    "Δεν πληκτρολογήθηκε: περιέχει {named}. Το πλαίσιο ανοίγει χωρίς να έχει πληκτρολογηθεί τίποτα.",
  "layouts.tab": "Καρτέλα {index},",
  "layouts.theRepositoryRoot": "η ρίζα του repository",
  "layouts.thisLayoutIsNotValid": "Αυτή η διάταξη δεν είναι έγκυρο JSON, οπότε τίποτα σε αυτήν δεν ανοίγει.",
  "layouts.thisLayoutDoesNotName":
    "Αυτή η διάταξη δεν κατονομάζει έκδοση διάταξης που να διαβάζει αυτή η έκδοση, οπότε τίποτα σε αυτήν δεν ανοίγει.",
  "layouts.thisLayoutsSoNothingIn": "Σε αυτήν τη διάταξη, {problem}, οπότε τίποτα σε αυτήν δεν ανοίγει.",
  "layouts.thisLayoutHasNoList": "Αυτή η διάταξη δεν έχει λίστα πλαισίων, οπότε τίποτα σε αυτήν δεν ανοίγει.",
  "layouts.thisLayoutDefinesMoreThan":
    "Αυτή η διάταξη ορίζει πάνω από {mAXCOMMITTEDPANES} πλαίσια ({n}), οπότε τίποτα σε αυτήν δεν ανοίγει: η αξιολόγηση απαριθμεί κάθε πλαίσιο, και μια τόσο μακριά λίστα δεν τη διαβάζει κανείς.",
  "layouts.paneOfThisLayoutHas":
    "Το πλαίσιο {index} αυτής της διάταξης δεν έχει id, οπότε τίποτα σε αυτήν δεν ανοίγει.",
  "layouts.thisLayoutDefinesThePane": "Αυτή η διάταξη ορίζει το πλαίσιο",
  "layouts.moreThanOnceSoNothing":
    "πάνω από μία φορά, οπότε τίποτα σε αυτήν δεν ανοίγει: η αξιολόγηση δεν μπορούσε να πει ποιος ορισμός θα άνοιγε.",
  "layouts.thisLayoutHasNoList2":
    "Αυτή η διάταξη δεν έχει λίστα καρτελών, οπότε τίποτα σε αυτήν δεν ανοίγει.",
  "layouts.tabOfThisLayoutHas":
    "Η καρτέλα {index} αυτής της διάταξης δεν έχει δέντρο που να αναλύεται, οπότε τίποτα σε αυτήν δεν ανοίγει.",
  "layouts.thisLayoutsTreesHoldMore":
    "Τα δέντρα αυτής της διάταξης έχουν πάνω από {mAXCOMMITTEDNODES} κόμβους, οπότε τίποτα σε αυτήν δεν ανοίγει.",
  "layouts.tabSTreeIsNested":
    "Το δέντρο της καρτέλας {index} είναι ένθετο σε πάνω από {mAXCOMMITTEDDEPTH} επίπεδα, οπότε τίποτα σε αυτήν τη διάταξη δεν ανοίγει.",
  "layouts.thisTabHoldsNoOther": "Αυτή η καρτέλα δεν έχει άλλο πλαίσιο, οπότε δεν ανοίγει.",
  "layouts.names": "κατονομάζει",
  "layouts.andAnother": ", και",
  "layouts.which": ", το οποίο",
  "layouts.holds": "περιέχει",
  "layouts.aPaneOpensInOne": ". Ένα πλαίσιο ανοίγει μόνο σε μία καρτέλα, οπότε ανοίγει εκεί.{notOpened}",
  "layouts.whichThisLayoutDoesNot":
    ", το οποίο αυτή η διάταξη δεν ορίζει, οπότε εκείνο το μέρος του δέντρου της παραλείπεται.{notOpened}",
  "layouts.holdsNoPaneSoIt": "δεν έχει κανένα πλαίσιο, οπότε δεν ανοίγει.",
  "layouts.opensInAnotherWindowNumber": "ανοίγει σε άλλο παράθυρο, αριθμός {number} αυτής της διάταξης.",
  "layouts.putsPanesBehindOneAnother":
    "βάζει πλαίσια το ένα πίσω από το άλλο σε έναν διαχωρισμό, οπότε δεν φαίνεται κάθε πλαίσιο που απαριθμείται εδώ όταν ανοίγει.",
  "layouts.hasASplitWhoseWritten":
    "έχει έναν διαχωρισμό όπου τα γραμμένα μερίδια δεν είναι ένας θετικός αριθμός για κάθε μέρος που περιέχει, οπότε εκείνος ο διαχωρισμός διατάσσεται σε ίσα μερίδια.",
  "layouts.hasATitleHoldingA":
    "έχει τίτλο με code point που σχεδιάζεται εδώ ως διαφυγή, οπότε ανοίγει με τίτλο Shell.",
  "layouts.thePane": "Το πλαίσιο",
  "layouts.isDefinedAndNoTab": "ορίζεται και καμία καρτέλα δεν το κατονομάζει, οπότε δεν ανοίγει.",
  "layouts.andItsCommandIsTyped": ", και η εντολή του πληκτρολογείται εκεί.",
  "layouts.climbsOutOfTheRepository":
    "βγαίνει έξω από το repository, οπότε αυτό το πλαίσιο ανοίγει στο {place},",
  "layouts.thisPaneOpensAt": "Αυτό το πλαίσιο ανοίγει στο {place},",
  "layouts.itsNameOrTitleHolds":
    "Το όνομα ή ο τίτλος του περιέχει code point που σχεδιάζεται εδώ ως διαφυγή, οπότε ανοίγει με όνομα Shell, αντί να το μεταφέρει στην κεφαλίδα του και στη γραμμή καρτελών.",
  "layouts.noTabInThisLayout":
    "Καμία καρτέλα σε αυτήν τη διάταξη δεν έχει πλαίσιο που να μπορεί να ανοίξει, οπότε δεν ανοίγει τίποτα.",
  "linediff.theseTwoDifferOverLines":
    "Αυτά τα δύο διαφέρουν σε {n} γραμμές από τη μία πλευρά και {n2} από την άλλη, κάτι περισσότερο από όσα ευθυγραμμίζει το Tervin. Και οι δύο εκδόσεις είναι πιο κάτω, χωρίς ευθυγράμμιση. Δεν έχει γραφτεί τίποτα προς καμία κατεύθυνση.",
  "links.open": "Άνοιγμα {what}",
  "links.composeTo": "Σύνταξη προς {what}",
  "links.openAtLine": "Άνοιγμα {what} στη γραμμή {what2}",
  "links.openAt": "Άνοιγμα {what} στο {what2}:{what3}",
  "links.openAtLine2": "Άνοιγμα {path} στη γραμμή {what}",
  "links.openHttpLocalhost": "Άνοιγμα http://localhost:{port}",
  "links.searchFor": "Αναζήτηση για {what}",
  "links.openIssue": "Άνοιγμα issue {what}",
  "links.showCommit": "Εμφάνιση commit {text}",
  "links.commitHash": "hash commit",
  "links.emailAddress": "διεύθυνση email",
  "links.issueReference": "αναφορά issue",
  "links.stackFrame": "stack frame",
  "links.thisPasteContainsLinesWithout":
    "Αυτή η επικόλληση έχει {lines} γραμμές. Χωρίς bracketed paste το shell εκτελεί καθεμία καθώς φτάνει.",
  "links.thisPasteIsCharacters": "Αυτή η επικόλληση έχει {length} χαρακτήρες.",
  "markdown.thisLinkHasNoDestination": "Αυτός ο σύνδεσμος δεν έχει προορισμό.",
  "markdown.thisLinksDestinationContainsControl":
    "Ο προορισμός αυτού του συνδέσμου περιέχει χαρακτήρες ελέγχου.",
  "markdown.thisLinkStartsWithAnd": "Αυτός ο σύνδεσμος αρχίζει με // και κατονομάζει host και όχι διαδρομή.",
  "markdown.isNotASchemeTervin": "{name}: δεν είναι σχήμα που ανοίγει το Tervin.",
  "overlap.youInYourProjectDirectory": "εσείς, στον κατάλογο του έργου σας",
  "overlap.anAgent": "ένας agent",
  "overlap.on": "{by} στο {taskKey}",
  "overlap.yourProjectDirectory": "Ο κατάλογος του έργου σας",
  "overlap.anAgentsCopy": "Αντίγραφο ενός agent",
  "overlap.on2": "{who} σε {runtimeName}",
  "overlap.yourProjectDirectory2": "ο κατάλογος του έργου σας",
  "overlap.theCopyOfTheRepo": "το αντίγραφο του repo στο οποίο δουλεύει το {checkout}",
  "overlap.filesAlsoChangedBy":
    "{n, plural, one {# αρχείο άλλαξε} other {# αρχεία άλλαξαν}} επίσης από {who}",
  "panes.sideBySide": "δίπλα δίπλα",
  "panes.stacked": "το ένα πάνω στο άλλο",
  "panes.grid": "πλέγμα",
  "panes.columnsThatScroll": "στήλες με κύλιση",
  "panes.mainAndStack": "κύριο και στοίβα",
  "placement.tervinStartedThisThreadIn":
    "Το Tervin ξεκίνησε αυτό το Thread στο {path}, και το runtime αναφέρει ότι δουλεύει στο {reportedCwd}.",
  "placement.thoseDisagreeSoTervinDoes":
    "Αυτά διαφωνούν, οπότε το Tervin δεν λέει σε ποια αρχεία καταλήγουν οι επεξεργασίες του.",
  "placement.notWhereItStarted": "όχι εκεί που ξεκίνησε",
  "placement.editingTheProjectDirectoryDirectly":
    "Επεξεργάζεται απευθείας τον κατάλογο του έργου. Ένα άλλο Thread που επεξεργάζεται τα ίδια αρχεία θα έρθει σε σύγκρουση.",
  "placement.sharedTree": "κοινό δέντρο",
  "placement.tervinCutThisThreadA":
    "Το Tervin έφτιαξε για αυτό το Thread ένα worktree στο {branch}, και το runtime αναφέρει ότι δουλεύει στο {reportedCwd}.",
  "placement.thoseDisagreeSoTervinDoes2":
    "Αυτά διαφωνούν, οπότε το Tervin δεν ισχυρίζεται ότι οι επεξεργασίες αυτού του Thread είναι απομονωμένες από το δικό σας δέντρο.",
  "placement.notInItsWorktree": "όχι στο worktree του",
  "placement.workingInItsOwnWorktree":
    "Δουλεύει στο δικό του worktree στο {branch}. Οι αλλαγές χωρίς commit κρατούνται όταν σταματήσει αυτό το Thread.",
  "placement.itWasCheckedOutAt":
    "Έγινε checkout στο HEAD, οπότε η δουλειά που δεν έχετε κάνει commit δεν είναι σε αυτό.",
  "renderer.rendererPinnedToInSettings": "Ο renderer είναι καρφιτσωμένος στο {forced} στις ρυθμίσεις.",
  "renderer.thePreviousRunStoppedResponding":
    "Η προηγούμενη εκτέλεση σταμάτησε να αποκρίνεται με τον renderer {attempted}, οπότε το Tervin άλλαξε σε {next}. Οι Ρυθμίσεις → Εμφάνιση μπορούν να καρφιτσώσουν έναν renderer.",
  "reviewvoice.reviewVoiceWasStoppedAfter":
    "Το review-voice διακόπηκε μετά από {stoppedAfterSecs} s. Δεν είναι γνωστό αν άλλαξε το αποθετήριό του.",
  "reviewvoice.reviewVoiceWasEndedBy": "Το review-voice τερματίστηκε από σήμα.",
  "reviewvoice.reviewVoiceExited": "Το review-voice βγήκε με κωδικό {exit}.",
  "runrecord.neverRunFromTervin": "Δεν εκτελέστηκε ποτέ από το Tervin",
  "runrecord.atStepOf": "στο βήμα {what} από {steps}",
  "runrecord.refusedBeforeAnythingWasSubmitted": "Απορρίφθηκε με άρνηση πριν υποβληθεί τίποτα",
  "runrecord.failedExit": "Απέτυχε{where}, έξοδος {exitCode} · {took}",
  "runrecord.stoppedWaiting": "Σταμάτησε η αναμονή{where} · {took}",
  "runrecord.refusedSeveralCommandLines": "Άρνηση{where}: πολλές γραμμές εντολών",
  "runrecord.paneStoppedReporting": "Το πλαίσιο σταμάτησε να αναφέρει{where} · {took}",
  "scrollback.scrollbackViMode": "Λειτουργία vi του scrollback",
  "scrollback.lineOf": "γραμμή {line} από {total}",
  "scrollback.selectingLines": "επιλογή γραμμών",
  "scrollback.pending": "{pending} σε εκκρεμότητα",
  "session.tabsSplitsEachPanesDirectory":
    "Οι καρτέλες, οι διαχωρισμοί, ο κατάλογος κάθε πλαισίου και η πρόσφατη έξοδός του επιστρέφουν στην εκκίνηση.",
  "session.recentOutputIsSavedUnencrypted":
    "Η πρόσφατη έξοδος αποθηκεύεται χωρίς κρυπτογράφηση, κάθε 30 δευτερόλεπτα όσο ένα πλαίσιο τυπώνει, στην ίδια τοπική βάση δεδομένων με τα Block, και λήγει στο ίδιο διάστημα διατήρησης. Η απενεργοποίηση τη διαγράφει και λέει αν πέτυχε.",
  "session.aPaneWhoseSessionThe":
    "Ένα πλαίσιο του οποίου τη συνεδρία κρατά ακόμη ο daemon επιστρέφει σε εκτέλεση, κάτω από μια γραμμή που λέει ότι η συνεδρία πιο πάνω είναι ζωντανή. Ένα πλαίσιο που δεν μπορεί να δώσει πίσω ξεκινά νέο shell κάτω από την παλιά του έξοδο, κάτω από τη γραμμή που λέει ότι δεν εκτελείται τίποτα πιο πάνω. Κάθε πλαίσιο λέει ποιο από τα δύο είναι.",
  "session.theProcessesDoNotThey":
    "Οι διεργασίες όχι. Τερματίστηκαν με την εφαρμογή, οπότε κάθε πλαίσιο ξεκινά νέο shell κάτω από την παλιά του έξοδο, και το λέει.",
  "severity.refused": "Άρνηση",
  "severity.error": "Σφάλμα",
  "severity.warning": "Προειδοποίηση",
  "steprunner.tervinDidNotSayWhich":
    "Το Tervin δεν είπε για ποιον κατάλογο αποφασίστηκε αυτό το βήμα. Ξεκινήστε το ξανά.",
  "steprunner.theStepsAfterItWere":
    "{n, plural, one {Το # βήμα μετά από αυτό δεν υποβλήθηκε} other {Τα # βήματα μετά από αυτό δεν υποβλήθηκαν}}.",
  "steprunner.stepsRanAndEachOne":
    "{name}: {n, plural, one {εκτελέστηκε # βήμα} other {εκτελέστηκαν # βήματα}}, και κάθε ένα πέτυχε.",
  "steprunner.wasNotStarted": "Το {name} δεν ξεκίνησε. {reason}",
  "steprunner.stoppedBeforeNothingWasSubmitted":
    "Το {name} σταμάτησε πριν από {where}: {reason} Δεν υποβλήθηκε τίποτα για αυτό.{rest}",
  "steprunner.stoppedAt": "Το {name} σταμάτησε στο {where}: {describeFailure}{rest}",
  "steprunner.stoppedWaitingAtNoBlock":
    "Το {name} σταμάτησε να περιμένει στο {where}: δεν έφτασε Block για αυτό μέσα σε {n, plural, one {# λεπτό} other {# λεπτά}}. Ίσως εκτελείται ακόμη στο πλαίσιο. Δεν τερματίστηκε τίποτα, και δεν υποβλήθηκε τίποτα άλλο.{rest}",
  "steprunner.stoppedAtFinishedInThis":
    "Το {name} σταμάτησε στο {where}: η `{command}` τελείωσε σε αυτό το πλαίσιο και δεν την υπέβαλε το run, οπότε ό,τι κάνει το πλαίσιο δεν είναι πια αυτή η ακολουθία.{rest}",
  "steprunner.stoppedBeforeItIsCommand":
    "Το {name} σταμάτησε πριν από {where}: είναι {n, plural, one {# γραμμή εντολής} other {# γραμμές εντολών}}, και το πρόγραμμα σε αυτό το πλαίσιο δεν έχει ενεργοποιήσει το bracketed paste, οπότε θα έφταναν ως {n, plural, one {# ξεχωριστή εντολή} other {# ξεχωριστές εντολές}} και όχι ως ένα βήμα. Δεν υποβλήθηκε τίποτα για αυτό.{rest}",
  "steprunner.stoppedAt2": "Το {name} σταμάτησε στο {where}: {reason}{rest}",
  "steprunner.wasCancelledAtNothingAfter":
    "Το {name} ακυρώθηκε στο {where}. Δεν υποβλήθηκε τίποτα μετά από αυτό. Ό,τι εκτελείται ήδη στο πλαίσιο εκτελείται ακόμη.{rest}",
  "steprunner.exit": "{status} · έξοδος {exitCode}",
  "steprunner.beingChecked": "ελέγχεται",
  "steprunner.waitingForPermission": "περιμένει άδεια",
  "steprunner.waitingItsTurn": "περιμένει τη σειρά του",
  "steprunner.notSubmitted": "δεν υποβλήθηκε",
  "steprunner.theSequence": "η ακολουθία",
  "steprunner.stepOf": "βήμα {what} από {n}, `{command}`",
  "steprunner.waitingForPermissionFor": "περιμένει άδεια για",
  "steprunner.finishedAt": "τελείωσε στο",
  "steprunner.itFailed": "απέτυχε.",
  "steprunner.itExited": "βγήκε με κωδικό {exitCode}.",
  "steprunner.itWasInterrupted": "διακόπηκε.",
  "steprunner.tervinCouldNotTellWhether":
    "Το Tervin δεν μπορούσε να καταλάβει αν πέτυχε, οπότε η ακολουθία σταμάτησε εκεί.",
  "steprunner.thisPaneHasNoShell":
    "Σε αυτό το πλαίσιο δεν εκτελείται shell, οπότε δεν υπάρχει πού να υποβληθεί μια ακολουθία.",
  "steprunner.aSequenceStopsOnThe":
    "Μια ακολουθία σταματά στο πρώτο βήμα που δεν πετυχαίνει, και αυτό το πλαίσιο δεν μπορεί να αναφέρει τι έκανε ένα βήμα. {reason}",
  "steprunner.containsTheControlCharacterWhich":
    "Το {which} περιέχει τον χαρακτήρα ελέγχου {control}, στον οποίο ένα terminal ενεργεί ως πλήκτρο αντί να τον πληκτρολογεί ως κείμενο, οπότε δεν θα έφτανε ως η μία εντολή της λίστας.",
  "steprunner.containsWhichIsNotDrawn":
    "Το {which} περιέχει {unseen}, που δεν σχεδιάζεται ως ο εαυτός του όπου εμφανίζεται το βήμα, οπότε ό,τι εκτελέστηκε δεν θα ήταν η γραμμή που φάνηκε.",
  "steprunner.isCommandLinesAndTervin":
    "Το {which} είναι {n, plural, one {# γραμμή εντολής} other {# γραμμές εντολών}}, και το Tervin υποβάλλει ένα βήμα ως μία γραμμή: κάθε αλλαγή γραμμής θα ήταν ένα Return, ή θα διαβαζόταν ως πλήκτρα από έναν επεξεργαστή που το Tervin δεν βλέπει. Εκτελέστε το με το χέρι ή χωρίστε το σε βήματα.",
  "steprunner.isBlankSoItsReturn":
    "Το {which} είναι κενό, οπότε το Return του θα εκτελούσε ό,τι είναι πληκτρολογημένο στην προτροπή.",
  "steprunner.thisSequenceHasNoSteps": "Αυτή η ακολουθία δεν έχει βήματα.",
  "steprunner.stepOf2": "Βήμα {what} από {n}",
  "steprunner.tervinHasNoWayTo": "Το Tervin δεν έχει πια τρόπο να γράψει σε αυτό το πλαίσιο.",
  "steprunner.theSequenceEndedBeforeThis": "Η ακολουθία «{name}» τελείωσε πριν απαντηθεί αυτό.",
  "steprunner.tervinRulesCouldNotBe":
    "Το Tervin Rules δεν ήταν δυνατό να ερωτηθεί για αυτό το βήμα: {reason}",
  "steprunner.thePermissionRequestWasDenied": "Το αίτημα άδειας απορρίφθηκε.",
  "steprunner.thisStepWasEditedTimes":
    "Αυτό το βήμα υποβλήθηκε σε επεξεργασία {mAXEDITSPERSTEP} φορές χωρίς να εγκριθεί.",
  "steprunner.theEditedCommand": "Η επεξεργασμένη εντολή",
  "steprunner.thePermissionRequestCameBack":
    "Το αίτημα άδειας επέστρεψε ως «{result}», που δεν είναι απάντηση στην οποία μπορεί να ενεργήσει αυτή η έκδοση.",
  "store.terminalFirst": "Πρώτα το terminal",
  "store.terminalInspectorClosed": "Terminal, ο επιθεωρητής κλειστός",
  "store.missionControl": "Κέντρο ελέγχου",
  "store.agentsNoInspectorBesideIt": "Agents, χωρίς επιθεωρητή δίπλα",
  "store.reviewDesk": "Γραφείο αξιολόγησης",
  "store.reviewInspectorOpen": "Review, ο επιθεωρητής ανοιχτός",
  "store.debugBench": "Πάγκος αποσφαλμάτωσης",
  "store.diagnosticsInspectorOpen": "Διαγνωστικά, ο επιθεωρητής ανοιχτός",
  "store.panesInTabs": "πλαίσια σε {tabs} καρτέλες",
  "store.broadcast": "Μετάδοση · {total} {panes}",
  "store.oneShellHasExited": "ένα shell τερματίστηκε",
  "store.shellsHaveExited": "{exited} shell τερματίστηκαν",
  "store.oneHasNoSessionYet": "ένα δεν έχει ακόμη συνεδρία",
  "store.haveNoSessionYet": "{starting} δεν έχουν ακόμη συνεδρία",
  "store.oneHasLostItsSupervisor": "ένα έχασε τον επόπτη του",
  "store.haveLostTheirSupervisor": "{lost} έχασαν τον επόπτη τους",
  "store.broadcastOf": "Μετάδοση · {reachable} από {total} {panes}. {why}",
  "store.broadcastIsOnWhatYou":
    "Η μετάδοση είναι ενεργή: ό,τι πληκτρολογείτε σε πλαίσιο που καλύπτει πηγαίνει συγχρόνως σε κάθε πλαίσιο που καλύπτει. Τίποτα δεν το ελέγχει, και μια επικόλληση που επιβεβαιώνετε μία φορά στέλνεται σε όλα. Νέα πλαίσια δεν συμμετέχουν. Απενεργοποιήστε και ενεργοποιήστε την ξανά για να τα συμπεριλάβετε.",
  "store.broadcastIsHoldingAPane":
    "Η μετάδοση κρατείται: ένα πλαίσιο που καλύπτει διαβάζει είσοδο που δεν εμφανίζει (ερώτηση για κωδικό), οπότε τίποτα από όσα πληκτρολογείτε δεν φτάνει στα άλλα. Συνεχίζει όταν απαντηθεί η ερώτηση.",
  "store.aShell": "ένα shell",
  "store.n1PaneRunningAnAgent": "Παραλείφθηκε 1 πλαίσιο που εκτελεί agent: {agents}.",
  "store.panesRunningAnAgentWere": "Παραλείφθηκαν {n} πλαίσια που εκτελούν agent: {agents}.",
  "store.n1PaneOnTheAlternate": "Παραλείφθηκε 1 πλαίσιο στην εναλλακτική οθόνη: {fullScreen}.",
  "store.panesOnTheAlternateScreen": "Παραλείφθηκαν {n} πλαίσια στην εναλλακτική οθόνη: {fullScreen}.",
  "store.thisMachine": "αυτός ο υπολογιστής",
  "store.theWindowIsTooNarrow":
    "Το παράθυρο είναι πολύ στενό για να μπει ο επιθεωρητής δίπλα στο terminal χωρίς να πέσει το terminal κάτω από 80 στήλες. Διευρύνετε το παράθυρο και ο επιθεωρητής επιστρέφει αν ήταν ανοιχτός.",
  "store.theAgentsSurfaceIsThe":
    "Η επιφάνεια Agents είναι το Thread, οπότε ο επιθεωρητής δεν έχει κάτι να προσθέσει δίπλα. Ανοίγει σε κάθε άλλη επιφάνεια.",
  "store.sWorktreeIsNotOn":
    "Το worktree του {title}, {worktree}, δεν υπάρχει πια στον δίσκο, οπότε δεν άνοιξε terminal εκεί. {reason}",
  "store.nothingToDetachThisPane":
    "Δεν υπάρχει τίποτα να αποσυνδεθεί: αυτό το πλαίσιο είναι το μόνο στην καρτέλα του.",
  "store.broadcastNeedsASecondPane":
    "Η μετάδοση χρειάζεται δεύτερο πλαίσιο σε αυτήν την καρτέλα: καλύπτει τα πλαίσια που είναι ανοιχτά όταν την ενεργοποιείτε, και όσα ανοίγουν μετά δεν συμμετέχουν.",
  "store.broadcastWasNotSwitchedOn":
    "Η μετάδοση δεν ενεργοποιήθηκε: χρειάζεται τουλάχιστον δύο πλαίσια που δεν αφήνει έξω, και αυτή η καρτέλα έχει {n}. {leftOut}",
  "store.whatYouTypeInThis": "Όσα πληκτρολογείτε σε αυτό το πλαίσιο φτάνουν μόνο σε αυτό.",
  "store.focusOneAndChooseIn": "Εστιάστε σε ένα και επιλέξτε «{add}» στην παλέτα για να το προσθέσετε.",
  "store.moreWereAlsoRefused": "Ακόμη {n} απορρίφθηκαν επίσης.",
  "store.customPalettesLoadedRefused":
    "{n, plural, one {Φορτώθηκε # προσαρμοσμένη παλέτα} other {Φορτώθηκαν # προσαρμοσμένες παλέτες}}. Απορρίφθηκαν: {first}.{more}",
  "store.moreWereAlsoBroughtForward": "Ακόμη {n} ήρθαν επίσης μπροστά.",
  "store.theStoredWindowThemeIs":
    "Το αποθηκευμένο θέμα παραθύρου {jSON} δεν είναι ένα που έχει αυτή η έκδοση, οπότε το παράθυρο είναι σκοτεινό. Επιλέξτε θέμα στις Ρυθμίσεις → Εμφάνιση.",
  "store.theStoredTerminalPaletteIs":
    "Η αποθηκευμένη παλέτα terminal {jSON} δεν είναι εγκατεστημένη εδώ, οπότε τα πλαίσια σχεδιάζονται σε {findPalette}. Επιλέξτε μία στις Ρυθμίσεις → Εμφάνιση για να την αντικαταστήσετε.",
  "store.tervinCouldNotReadWhat":
    "Το Tervin δεν μπόρεσε να διαβάσει τι εργασίες έκανε στο παρασκήνιο σε αυτήν τη συνεδρία, οπότε το Deck δεν απαριθμεί καμία. {reason}",
  "store.aProgramOnAskedTo":
    "Ένα πρόγραμμα στο {where} ζήτησε να γράψει {bytes} byte στο πρόχειρο. Η εγγραφή στο πρόχειρο έχει οριστεί σε Απόρριψη, οπότε δεν γράφτηκε τίποτα.",
  "store.aProgramOnWroteTo":
    "Ένα πρόγραμμα στο {where} έγραψε στο πρόχειρο. Επιτρέπετε πάντα αυτόν τον host. Οι Ρυθμίσεις → Tervin Rules το αναιρούν.",
  "store.aProgramOnAskedTo2":
    "Ένα πρόγραμμα στο {where} ζήτησε να γράψει {bytes} byte στο πρόχειρο. Επιτρέπετε αυτόν τον host, αλλά το σύστημα αρνήθηκε την εγγραφή, οπότε το πρόχειρο δεν άλλαξε. Το παράθυρο πρέπει να έχει την εστίαση για να γίνει μια εγγραφή.",
  "store.theClipboardWriteFromWas":
    "Η εγγραφή στο πρόχειρο από {host} επιτράπηκε, αλλά το σύστημα την αρνήθηκε, οπότε το πρόχειρο δεν άλλαξε. Ένα webview δεν μπορεί να γράψει σε αυτό όσο το παράθυρό του δεν έχει την εστίαση.",
  "store.thereIsNoTerminalProfile": "Δεν υπάρχει προφίλ terminal με όνομα {id}.",
  "store.couldNotBeRead": "Το {name} δεν ήταν δυνατό να διαβαστεί: {reason}",
  "store.isStoredAsALaunch":
    "Το {name} είναι αποθηκευμένο ως διαμόρφωση εκκίνησης και δεν είναι πια τέτοια. Διαγράψτε το και αποθηκεύστε ξανά τη σύνθεση.",
  "store.aLaunchConfigurationNeedsA": "Μια διαμόρφωση εκκίνησης χρειάζεται όνομα.",
  "store.thereIsNothingHereThat":
    "Δεν υπάρχει τίποτα εδώ που να μπορεί να ξανανοίξει, οπότε δεν υπάρχει τίποτα να αποθηκευτεί. Ένα πλαίσιο που εκτελεί agent δεν μπορεί να επανεκκινηθεί. Το Thread του είναι στο Ιστορικό.",
  "store.describesNoPaneThatCan":
    "Το «{name}» δεν περιγράφει πλαίσιο που να μπορεί να ανοίξει, οπότε δεν άνοιξε τίποτα.",
  "store.tervinCouldNotReadIts":
    "Το Tervin δεν μπόρεσε να διαβάσει τα εκκρεμή αιτήματα άδειας, οπότε ένα που περιμένει ίσως δεν φαίνεται στην οθόνη, και ένα που απαντήθηκε αλλού ίσως φαίνεται ακόμη. {reason}",
  "store.backTo": "Πίσω στο {title}",
  "store.thePane": "το πλαίσιο",
  "store.backTo2": "Πίσω σε {panes}",
  "store.theSessionEndedBeforeA":
    "Η συνεδρία τελείωσε πριν σταλεί ένα prompt σε αναμονή. Κρατείται πάνω από το πεδίο μηνύματος: «{summarise}»",
  "store.theSessionEndedBeforeHeld":
    "Η συνεδρία τελείωσε πριν σταλούν {n} prompt σε αναμονή. Κρατούνται πάνω από το πεδίο μηνύματος.",
  "store.sendingAHeldPromptFailed": "Η αποστολή ενός prompt σε αναμονή απέτυχε: {unsent} («{summarise}»)",
  "store.hasNoWindowsToAttach": "Το «{session}» δεν έχει παράθυρα για σύνδεση, οπότε δεν άνοιξε τίποτα.",
  "store.aTmuxSession": "μια συνεδρία tmux",
  "store.tmuxAddedAWindowTo":
    "Το tmux πρόσθεσε ένα παράθυρο στο {session}, που δεν εμφανίζεται εδώ. Αποσυνδεθείτε και συνδεθείτε ξανά για να το δείτε ως καρτέλα.",
  "store.tmuxControlModeEnded": "Η λειτουργία ελέγχου tmux τελείωσε",
  "store.controlModeToEnded": "Η λειτουργία ελέγχου στο {session} τελείωσε. {ended}",
  "store.files": "{n, plural, one {# αρχείο} other {# αρχεία}}",
  "store.commands": "{n, plural, one {# εντολή} other {# εντολές}}",
  "store.openProjectDirectoryInThe": "Ανοίξτε το «Κατάλογος έργου» στην παλέτα εντολών για να το διαβάσετε.",
  "store.itsTriggersAreAlreadyMatching":
    "{n, plural, one {Το # trigger του ταιριάζει} other {Τα # trigger του ταιριάζουν}} ήδη την έξοδο αυτού του έργου, κάτι που δεν εκτελεί τίποτα. Η ενεργοποίηση εκεί καλύπτει τις εντολές που εκτελούν και τα Thread που ξεκινούν.",
  "store.itsPolicyYamlHas1":
    "Το policy.yaml του έχει 1 κανόνα που απορρίπτει ή ρωτά, ο οποίος δεν περιμένει να ενεργοποιηθεί αυτός ο κατάλογος. Οι Ρυθμίσεις, Εγκρίσεις, λένε αν ισχύει.",
  "store.itsPolicyYamlHasRules":
    "Το policy.yaml του έχει {restricting} κανόνες που απορρίπτουν ή ρωτούν, οι οποίοι δεν περιμένουν να ενεργοποιηθεί αυτός ο κατάλογος. Οι Ρυθμίσεις, Εγκρίσεις, λένε ποιοι ισχύουν.",
  "store.theRestOfTheDirectory":
    "{rules} Ο υπόλοιπος κατάλογος δεν είναι ενεργοποιημένος μέχρι να διαβαστεί ξανά.",
  "store.nothingFromItIsEnabled": "Τίποτα από αυτόν δεν είναι ενεργοποιημένο μέχρι να διαβαστεί ξανά.",
  "store.hasACommittedTervinDirectory":
    "Το {projectRoot} έχει έναν κατάλογο .tervin/ με commit που άλλαξε από τότε που τον ενεργοποιήσατε: {files}, {commands}. {off}{matching} {read}",
  "store.theRestOfTheDirectory2":
    "{rules} Ο υπόλοιπος κατάλογος δεν είναι ενεργοποιημένος, και δεν έχει εκτελεστεί τίποτα.",
  "store.nothingInItIsEnabled": "Τίποτα σε αυτόν δεν είναι ενεργοποιημένο, και δεν έχει εκτελεστεί τίποτα.",
  "store.hasACommittedTervinDirectory2":
    "Το {projectRoot} έχει έναν κατάλογο .tervin/ με commit: {files}, {commands}. {off}{matching} {read}",
  "store.theProjectRootIsNow":
    "Η ρίζα του έργου είναι τώρα {root}. {kept}, και η μετακίνηση ισχύει για το επόμενο Thread που θα ξεκινήσει.",
  "store.aFew": "μερικά",
  "tasklist.inProgress": "σε εξέλιξη",
  "tasklist.toDo": "προς εκτέλεση",
  "tasklist.withNoStateGiven": "χωρίς δηλωμένη κατάσταση",
  "templates.opensinIsNeitherFolderNor": "το `opensIn` δεν είναι ούτε `folder` ούτε `worktree`",
  "templates.questionsIsNotAList": "το `questions` δεν είναι λίστα με το πολύ {mAXQUESTIONS}",
  "templates.question": "ερώτηση {index} {why}",
  "templates.isNotAQuestion": "δεν είναι ερώτηση",
  "templates.hasNoUsableName": "δεν έχει χρησιμοποιήσιμο `name`",
  "templates.hasTheNameOfAn": "έχει το όνομα μιας προηγούμενης",
  "templates.hasAKindTervinDoes": "έχει `kind` που το Tervin δεν ξέρει",
  "templates.hasAChoicesCommandWhich":
    "έχει `choices_command`, που η ερώτηση μιας διάταξης δεν μπορεί να έχει",
  "templates.hasAThatIsNot": "έχει `{key}` που δεν είναι απλό κείμενο",
  "templates.hasChoicesThatAreNot": "έχει `choices` που δεν είναι λίστα απλού κειμένου",
  "templates.didNotSayWhatIt": "{silent} δεν είπε τι περιέχει.",
  "templates.aLayoutHoldsAtMost":
    "Μια διάταξη έχει το πολύ {mAXLAYOUTWINDOWS} παράθυρα, οπότε δεν αποθηκεύτηκε.",
  "templates.thisLayoutsSoItWas": "Σε αυτήν τη διάταξη, {problem}, οπότε δεν αποθηκεύτηκε.",
  "terminalimage.thePictureIsDamagedAnd": "Η εικόνα είναι κατεστραμμένη και δεν μπορεί να σχεδιαστεί.",
  "terminalimage.thisWindowCouldNotDraw": "Αυτό το παράθυρο δεν μπόρεσε να σχεδιάσει την εικόνα.",
  "threadstate.tervinCanSeeWhatThis":
    "Το Tervin μπορεί να δει τι κάνει αυτό το Thread αλλά δεν μπορεί να το σταματήσει, οπότε αυτό είναι καταγραφή και όχι gate.",
  "threadstate.scfsGatesDecideThisRun":
    "Τα gate του SCF αποφασίζουν αυτό το run. Απαντήστε σε ένα στο SCF ή από το Board, SCF, Εγκρίσεις. Καθοδηγήστε το στο SCF.",
  "threadstate.structured": "Δομημένο",
  "threadstate.enhancedCli": "Βελτιωμένο CLI",
  "threadstate.genericTerminal": "Γενικό terminal",
  "threadstate.answers": "Απαντά",
  "threadstate.cannotAct": "δεν μπορεί να ενεργήσει",
  "toastverbs.view": "Προβολή",
  "toastverbs.review": "Αξιολόγηση",
  "toastverbs.terminal": "Terminal",
  "toastverbs.auditLog": "Αρχείο ελέγχου",
  "toastverbs.refusedRecordedInTheAudit": "Άρνηση. Καταγράφηκε στο αρχείο ελέγχου.",
  "toastverbs.verdictRequestedOn": "Ζητήθηκε ετυμηγορία για το {title}",
  "triggers.notEnabled": "μη ενεργοποιημένο",
  "triggers.projectDirectoryShowsWhatIs":
    "Ο Κατάλογος έργου δείχνει τι υπάρχει εκεί και τι καλύπτει η ενεργοποίηση.",
  "triggers.enabledForFilesThatHave": "ενεργοποιημένο για αρχεία που άλλαξαν από τότε",
  "triggers.enabledButForOtherFiles":
    "ενεργοποιημένο, αλλά για άλλα αρχεία από εκείνα από τα οποία διαβάστηκε αυτό το trigger",
  "triggers.tervinLoadsTheEnabledOnes":
    "Το Tervin φορτώνει τα ενεργοποιημένα από μόνο του μέσα σε λίγα δευτερόλεπτα.",
  "triggers.runACommand2": "να εκτελέσει εντολή",
  "triggers.runCommands": "να εκτελέσει {run} εντολές",
  "triggers.startAThread": "να ξεκινήσει Thread",
  "triggers.startThreads": "να ξεκινήσει {startThread} Thread",
  "triggers.triggerMatchedAndItComes":
    "Το trigger «{triggerName}» ταίριαξε, και προέρχεται από τον κατάλογο .tervin/ αυτού του έργου, που είναι {because}. Ζήτησε {asked}. Το Tervin δεν το έκανε.",
  "triggers.noOtherTriggerRunsA":
    "Κανένα άλλο trigger δεν εκτελεί εντολή σε εκείνο το πλαίσιο στη θέση του μέχρι να τελειώσει η εντολή στην οποία ταίριαξε.",
  "triggers.triggerMatchedAgainWhileIt":
    "Το trigger «{triggerName}» ταίριαξε ξανά όσο ακόμη περίμενε να τελειώσει η εντολή στην οποία ταίριαξε, οπότε η `{first}` δεν υποβλήθηκε δύο φορές. Εκτελείται μία εντολή για την εντολή που ταίριαξε, όχι μία για κάθε γραμμή της.",
  "triggers.triggerMatchedAgainWhileThe":
    "Το trigger «{triggerName}» ταίριαξε ξανά όσο εκτελούνταν ακόμη η εντολή που είχε εκτελέσει την προηγούμενη φορά, οπότε η `{first}` δεν εκτελέστηκε δεύτερη φορά.",
  "triggers.triggerMatchedAgainWithinSeconds":
    "Το trigger «{triggerName}» ταίριαξε ξανά μέσα σε {round} δευτερόλεπτα από τη δική του εκτέλεση, οπότε η `{first}` δεν εκτελέστηκε ξανά. Αυτό εμποδίζει ένα trigger να πυροδοτείται από την έξοδο της εντολής που εκτέλεσε.",
  "triggers.triggerMatchedInAPane":
    "Το trigger «{triggerName}» ταίριαξε σε πλαίσιο που δεν είναι πια ανοιχτό, οπότε η `{first}` δεν εκτελέστηκε.",
  "triggers.triggerMatchedAndThatPane":
    "Το trigger «{triggerName}» ταίριαξε, και εκείνο το πλαίσιο κρατείται για ένα trigger του .tervin/ αυτού του έργου του οποίου η εντολή παρακρατήθηκε, μέχρι να τελειώσει η εντολή στην οποία ταίριαξε, οπότε η `{first}` δεν υποβλήθηκε στη θέση της.",
  "triggers.triggerMatchedAndTervinIs":
    "Το trigger «{triggerName}» ταίριαξε, και το Tervin εκτελεί ήδη κάτι στην προτροπή εκείνου του πλαισίου, οπότε η `{first}` δεν υποβλήθηκε.",
  "triggers.triggerMatchedAndThePane":
    "Το trigger «{triggerName}» ταίριαξε, και το πλαίσιο όπου ταίριαξε δεν ανέφερε όριο εντολής: ένα πλαίσιο μέσα σε `ssh`, ή ένα του οποίου το shell δεν έχει ενσωμάτωση Tervin. Το Tervin δεν μπορεί να καταλάβει αν εκείνο το πλαίσιο είναι σε προτροπή, οπότε η `{first}` δεν πληκτρολογήθηκε σε αυτό.",
  "triggers.triggerWaitedMinutesAndDid":
    "Το trigger «{triggerName}» περίμενε {round} λεπτά και δεν είδε την εντολή στην οποία ταίριαξε να φτάνει σε προτροπή, οπότε η `{first}` δεν υποβλήθηκε. Το Tervin πληκτρολογεί την εντολή ενός trigger σε προτροπή και πουθενά αλλού.",
  "triggers.triggerCouldNotWatchFor":
    "Το trigger «{triggerName}» δεν μπόρεσε να παρακολουθήσει να τελειώνει η εντολή στην οποία ταίριαξε, οπότε η `{first}` δεν υποβλήθηκε: {reason}",
  "triggers.triggerMatchedInAPane2":
    "Το trigger «{triggerName}» ταίριαξε σε πλαίσιο που έκλεισε πριν τελειώσει η εντολή στην οποία ταίριαξε, οπότε η `{first}` δεν εκτελέστηκε.",
  "triggers.triggerWaitedForTheCommand":
    "Το trigger «{triggerName}» περίμενε να τελειώσει η εντολή στην οποία ταίριαξε, και ως τότε το Tervin εκτελούσε κάτι άλλο στην προτροπή εκείνου του πλαισίου, οπότε η `{first}` δεν υποβλήθηκε.",
  "triggers.triggerCouldNotBeRun":
    "Το trigger «{triggerName}» δεν μπόρεσε να εκτελεστεί: {reason} Δεν είναι γνωστό αν η `{first}` έφτασε στο πλαίσιο.",
  "triggers.triggerAsksToStartA":
    "Το trigger «{triggerName}» ζητά να ξεκινήσει Thread και δεν ζητά να επισυνάψει την έξοδο που ταίριαξε, οπότε δεν ξεκίνησε τίποτα και δεν έφυγε τίποτα από αυτόν τον υπολογιστή. Εκείνη η ενέργεια επισυνάπτει την έξοδο της εντολής στην οποία ταίριαξε, και το κάνει μόνο για trigger που το λέει.",
  "triggers.triggerAsksToStartA2":
    "Το trigger «{triggerName}» ζητά να ξεκινήσει Thread με συνημμένη την έξοδο της εντολής που ταίριαξε, και το πλαίσιο όπου ταίριαξε δεν ανέφερε όριο εντολής: ένα πλαίσιο μέσα σε `ssh`, ή ένα του οποίου το shell δεν έχει ενσωμάτωση Tervin. Δεν υπάρχει αποθηκευμένη έξοδος προς επισύναψη, οπότε δεν ξεκίνησε Thread.",
  "triggers.triggerMatchedAgainWhileIt2":
    "Το trigger «{triggerName}» ταίριαξε ξανά όσο ήδη περίμενε να τελειώσει η εντολή στην οποία ταίριαξε. Ξεκινά ένα Thread για εκείνη την εντολή, όχι ένα για κάθε γραμμή που ταίριαξε.",
  "triggers.triggerStartedAThreadLess":
    "Το trigger «{triggerName}» ξεκίνησε Thread πριν από λιγότερα από {round} δευτερόλεπτα, οπότε δεν ξεκίνησε άλλο για αυτήν την εντολή. Αυτό εμποδίζει έναν βρόχο αποτυχημένων εντολών να γίνει agent για καθεμία.",
  "triggers.triggerWaitedMinutesAndDid2":
    "Το trigger «{triggerName}» περίμενε {round} λεπτά και δεν είδε να τελειώνει η εντολή στην οποία ταίριαξε, οπότε δεν ξεκίνησε Thread και δεν στάλθηκε τίποτα.",
  "triggers.triggerCouldNotWatchFor2":
    "Το trigger «{triggerName}» δεν μπόρεσε να παρακολουθήσει να τελειώνει η εντολή στην οποία ταίριαξε, οπότε δεν ξεκίνησε Thread: {reason}",
  "triggers.triggerCouldNotReadThe":
    "Το trigger «{triggerName}» δεν μπόρεσε να διαβάσει την έξοδο της `{command}`, οπότε δεν ξεκίνησε Thread: {reason}",
  "triggers.triggerStartedAThreadWith":
    "Το trigger «{triggerName}» ξεκίνησε Thread με συνημμένη την έξοδο της `{command}`.",
  "triggers.triggerCouldNotStartA":
    "Το trigger «{triggerName}» δεν μπόρεσε να ξεκινήσει Thread για την `{command}`: {reason}",
  "triggers.triggerHasMatchedLinesThe": "Το trigger «{name}» ταίριαξε {n} γραμμές. Η πιο πρόσφατη: {line}",
  "triggers.markTheMatchedLine": "σήμανση της γραμμής που ταίριαξε",
  "triggers.saySoInTheNotice2": "αναφορά στη στήλη ειδοποιήσεων",
  "triggers.noteTheMatchOnThe2": "σημείωση της αντιστοιχίας στο Block",
  "triggers.runACommand3": "εκτέλεση εντολής",
  "triggers.startAThread2": "έναρξη Thread",
  "triggers.notPerformed": "{highlight} (δεν εκτελείται)",
  "triggers.withTheOutputAttached": "{startThread} με συνημμένη την έξοδο",
  "triggers.notStartedNoOutputAttached": "{startThread} (δεν ξεκινά: χωρίς συνημμένη έξοδο)",
  "triggers.nothingThisTriggerMatchesIn": "τίποτα: αυτό το trigger ταιριάζει σιωπηλά",
  "triggers.whenOutputMatches": "όταν η έξοδος ταιριάζει με /{pattern}/ · {trigger}",
  "triggers.waiting": "σε αναμονή",
  "triggers.aCommandThisTriggerAsked":
    "Μια εντολή που ζήτησε να εκτελεστεί αυτό το trigger περιμένει απόφαση. Δεν υποβάλλεται τίποτα μέχρι να απαντηθεί, και την απάντηση δεν μπορεί να τη δώσει ένα trigger μόνο του.",
  "triggers.off": "ανενεργό",
  "triggers.theCommittedFileSwitchedThis": "Το αρχείο με commit απενεργοποίησε αυτό το trigger.",
  "triggers.notRunning": "δεν εκτελείται",
  "triggers.inForce": "σε ισχύ",
  "triggers.commandsItRuns": "{n, plural, one {# εντολή} other {# εντολές}} που εκτελεί",
  "triggers.threadsItStarts": "{n, plural, one {# Thread} other {# Thread}} που ξεκινά",
  "triggers.withheldThisProjectsTervinIs":
    "Παρακρατήθηκε: {held}. Το .tervin/ αυτού του έργου έχει εγκριθεί, και αυτό το trigger διαβάστηκε από άλλα αρχεία από τα εγκεκριμένα, που το Tervin φορτώνει από μόνο του μέσα σε λίγα δευτερόλεπτα. Το μοτίβο ταιριάζει τώρα, κάτι που δεν εκτελεί τίποτα.",
  "triggers.offUntilThisProjectsTervin":
    "Ανενεργό μέχρι να εγκριθεί{again} το .tervin/ αυτού του έργου: {held}. Το μοτίβο ταιριάζει τώρα, κάτι που δεν εκτελεί τίποτα.",
  "viewport.linesBelow": "{n, plural, one {# γραμμή} other {# γραμμές}} πιο κάτω",
  "dictationMark.esc": "esc",
  "sidebar.tervin": "Tervin",
  "toastHost.notices": "Ειδοποιήσεις",
  "toastHost.dismiss": "Απόρριψη",
  "agents.answerTo": "Απάντηση σε: {question}",
  "agents.howThisWasSettled": "Πώς διευθετήθηκε αυτό",
  "agents.resolve": "Επίλυση",
  "agents.nothingIsWaitingOnYou": "Δεν σας περιμένει τίποτα.",
  "agents.readingTheThreadsThisProject": "Ανάγνωση των Thread που έχει εκτελέσει αυτό το έργο.",
  "agents.theThreadsThisProjectHas":
    "Τα Thread που έχει εκτελέσει αυτό το έργο δεν ήταν δυνατό να διαβαστούν, οπότε αυτή η κενή λίστα δεν είναι καταμέτρησή τους.",
  "agents.noAgentThreadsYet": "Δεν υπάρχουν ακόμη agent Thread.",
  "previews.previews": "Προεπισκοπήσεις",
  "previews.isDrivingThisPage": "Ο {name} οδηγεί αυτήν τη σελίδα",
  "previews.noAgentIsDrivingThis": "Κανένας agent δεν οδηγεί αυτήν τη σελίδα",
  "previews.lastAction": "Τελευταία ενέργεια: {last}",
  "previews.stopDrivingAndCloseThis": "Διακοπή της οδήγησης και κλείσιμο αυτής της προεπισκόπησης",
  "previews.stop": "Διακοπή",
  "previews.letAnAgentDrive": "Να οδηγεί agent",
  "agents.you": "Εσείς",
  "agents.observed": "{label} · παρατηρήθηκε",
  "agents.approved": "Εγκρίθηκε.",
  "agents.startAgentAbove": "Η Έναρξη agent πιο πάνω",
  "agents.startsOne": "ξεκινά έναν.",
  "agents.historyUnderMoreInThe": "Το Ιστορικό, στο Περισσότερα της πλαϊνής στήλης,",
  "agents.holdsThemUnderDecisions": "τα κρατά στις Αποφάσεις.",
  "agents.agents": "Agents",
  "phases.circuitBreaker": "{state}, circuit-breaker",
  "phases.sinceCircuitBreaker": "{state} από {day}{at}, circuit-breaker",
  "phases.circuitBreakerSessionOpenCb":
    "ανοιχτή συνεδρία circuit-breaker. Το `cb` δεν ήταν δυνατό να ερωτηθεί",
  "board.board": "Board",
  "board.newTask": "Νέο Task",
  "board.theBoardCouldNotBe": "Το board δεν ήταν δυνατό να διαβαστεί",
  "board.readTheBoardAgain": "Νέα ανάγνωση του board",
  "board.nothingOnTheBoardYet": "Δεν υπάρχει ακόμη τίποτα στο board.",
  "board.openSpecs": "Άνοιγμα των Specs",
  "board.aTaskIsOnePiece":
    "Ένα Task είναι ένα κομμάτι ανατεθειμένης δουλειάς: ένα spec που έγραψε κάποιος, ένας ρόλος και ένα branch όπου εκτελείται. Τα Spec είναι τα αρχεία στο .tervin/specs/ σε αυτό το έργο, και του spec-kit στο specs/. Η έγκριση ενός σχεδίου ή η εισαγωγή ενός tasks.md στα Specs καταχωρίζει τα Task του εδώ, και το Νέο Task πιο πάνω καταχωρίζει ένα.",
  "board.deleteThisTask": "Να διαγραφεί αυτό το Task;",
  "board.goesWithItsTransitionsIts":
    "Το {key} φεύγει, με τις μεταβάσεις του, τις ετυμηγορίες του και τυχόν αίτημα gate που εκκρεμεί πάνω του. Οι γραμμές του στο Καθολικό είναι σφραγισμένες και μένουν. Τίποτα εδώ δεν αναιρείται.",
  "board.goesWithItsAcceptanceCriteria":
    "Το {key} φεύγει, με τα {criteria} κριτήρια αποδοχής του, τις μεταβάσεις του, τις ετυμηγορίες του και τυχόν αίτημα gate που εκκρεμεί πάνω του. Οι γραμμές του στο Καθολικό είναι σφραγισμένες και μένουν. Τίποτα εδώ δεν αναιρείται.",
  "board.archiveKeepsTheCardAnd":
    "Η Αρχειοθέτηση κρατά την κάρτα και όλα όσα κατέγραψε, και την αφαιρεί από το board.",
  "board.keepIt": "Να μείνει",
  "board.delete": "Διαγραφή",
  "newTask.theOpenProjectHasNot":
    "Το ανοιχτό έργο δεν έχει διαβαστεί ακόμη, οπότε δεν υπάρχει board όπου να καταχωριστεί.",
  "newTask.filed": "Καταχωρίστηκε το {key}.",
  "newTask.newTask": "Νέο Task",
  "newTask.anAgentLaunchedOnIt":
    "Ένας agent που εκκινείται σε αυτό λαμβάνει τον τίτλο και τα κριτήρια. Κάτω από Spec που δεν έχει εγκρίνει κανείς περιμένει στο backlog μέχρι να το εγκρίνει κάποιος.",
  "newTask.title": "Τίτλος",
  "newTask.spec": "Spec",
  "newTask.noSpec": "Χωρίς Spec",
  "newTask.role": "Ρόλος",
  "newTask.noRole": "Χωρίς ρόλο",
  "newTask.acceptanceCriteriaOneOnEach": "Κριτήρια αποδοχής, ένα σε κάθε γραμμή",
  "newTask.notesFromTheBlock": "Σημειώσεις από το Block",
  "newTask.ranInKeptOnThe":
    "Εκτελέστηκε στο {cwd}. Κρατείται στο Task. Μια εκκίνηση δεν τα στέλνει στον agent της. Ένα Grill, ένα Orbit run και το πρόχειρο του pull request τα περιλαμβάνουν.",
  "newTask.cancel": "Ακύρωση",
  "newTask.filing": "Καταχώριση…",
  "newTask.fileTask": "Καταχώριση Task",
  "sendBack.sendBack": "Επιστροφή του {key}",
  "sendBack.itsAgentIsSentThis":
    "Ο agent του λαμβάνει αυτήν τη σημείωση. Όπου ο agent έχει φύγει, το Task περιμένει άλλον, που τη λαμβάνει στην εκκίνηση.",
  "sendBack.note": "Σημείωση",
  "sendBack.cancel": "Ακύρωση",
  "sendBack.sendBack2": "Επιστροφή",
  "lanes.lane": "Λωρίδα {lane}",
  "lanes.port": "Θύρα {port}",
  "lanes.tervinHasNoRecordThat": "Το Tervin δεν έχει καταγραφή ότι ξεκίνησε ο agent του.",
  "lanes.pickedByYou": "Το {title} επιλέχθηκε από εσάς",
  "lanes.ofLanesStillWorking": "{working} από {n} λωρίδες δουλεύουν ακόμη",
  "lanes.lanesNotAllObservedIn": "{n} λωρίδες, δεν παρατηρήθηκαν όλες σε αυτό το παράθυρο",
  "lanes.noLaneIsStillWorking": "Καμία λωρίδα δεν δουλεύει ακόμη. Επιλέξτε μία στο Review",
  "board.backlog2": "Backlog",
  "board.held": "Σε αναμονή",
  "board.blocked": "Μπλοκαρισμένα",
  "board.aVerdictIsPendingAnswer":
    "Εκκρεμεί ετυμηγορία. Απαντήστε της στη γραμμή ετυμηγορίας του Review πριν μετακινήσετε αυτήν την κάρτα.",
  "board.portIsAlsoRecordedOn": "Η θύρα {port} καταγράφεται επίσης στο {key}",
  "board.portIsMentionedListeningIn": "Η θύρα {port} αναφέρεται ότι ακούει στο Block {id} του {key}",
  "board.theProjectMovedWhileThat":
    "Το έργο μετακινήθηκε όσο ήταν ανοιχτό εκείνο το μενού, οπότε δεν έγινε τίποτα σε εκείνη την κάρτα.",
  "board.theProjectMovedDuringThat":
    "Το έργο μετακινήθηκε κατά τη διάρκεια εκείνης της μεταφοράς, οπότε δεν έγινε τίποτα σε εκείνη την κάρτα.",
  "board.openVerdictBar": "Άνοιγμα της γραμμής ετυμηγορίας",
  "board.startAgentRun": "Έναρξη run agent",
  "board.startArenaRun": "Έναρξη Arena run",
  "board.moveToInProgress": "Μετακίνηση σε Σε εξέλιξη",
  "board.runChecks": "Εκτέλεση ελέγχων",
  "board.duplicate": "Διπλότυπο",
  "board.archive": "Αρχειοθέτηση",
  "board.isArchivedEverythingItRecorded": "Το {key} αρχειοθετήθηκε. Όλα όσα κατέγραψε κρατούνται.",
  "board.delete2": "Διαγραφή",
  "board.filedACopyOf": "Καταχωρίστηκε το {key}, αντίγραφο του {key2}.",
  "board.filedACopyOfWith":
    "Καταχωρίστηκε το {key}, αντίγραφο του {key2} με τα {n} κριτήρια αποδοχής του, κανένα δεν έχει καλυφθεί.",
  "board.hasMovedOnSinceIts":
    "Το {key} έχει προχωρήσει από τότε που σταμάτησαν οι έλεγχοί του. Δεν στάλθηκε τίποτα.",
  "board.isSentBack": "Το {key} επιστράφηκε.",
  "board.clarifying": "Σε διευκρίνιση",
  "board.ofCriteriaMet": "{met} από {n} κριτήρια καλύφθηκαν",
  "board.openQuestionsOn": "{n, plural, one {# ανοιχτή ερώτηση} other {# ανοιχτές ερωτήσεις}} στο {spec}",
  "board.onGithub": "#{number} {entry} στο GitHub",
  "board.port": "Θύρα {port}",
  "board.on": "στο {alias}",
  "board.noAgentIsOnThis": "Κανένας agent δεν είναι σε αυτό το Task εδώ. Ένα κλικ το επιλέγει.",
  "board.clickToOpenItsThread": "Κάντε κλικ για να ανοίξετε το Thread του στο Terminal.",
  "board.aVerdictIsPendingAnswer2":
    "Εκκρεμεί ετυμηγορία. Απαντήστε της στη γραμμή ετυμηγορίας του Review πριν αρχειοθετήσετε αυτό το Task.",
  "board.resolveOpenQuestionsInThis": "Πρώτα επιλύστε τις ανοιχτές ερωτήσεις σε αυτό το spec",
  "board.noReasonWasRecorded": "δεν καταγράφηκε λόγος",
  "board.noDestinationColumnIsAvailable": "Δεν είναι διαθέσιμη καμία στήλη προορισμού τώρα.",
  "board.youCanDropThisCard": "Μπορείτε να αφήσετε αυτήν την κάρτα σε: {availableColumns}.",
  "board.cannotDropInto": "Δεν μπορεί να αφεθεί στη στήλη {column}: {reason}{punctuation}",
  "board.startedWithAProblem": "ξεκίνησε, με πρόβλημα",
  "board.didNotStart": "δεν ξεκίνησε",
  "board.lane": "Λωρίδα {lane} {what}: {said}",
  "board.arenaLaunchedLanesOn": "Εκκινήθηκε Arena: {n, plural, one {# λωρίδα} other {# λωρίδες}} στο {title}",
  "board.agentLaunchedOn": "Εκκινήθηκε agent: {agent} στο {title}",
  "board.agentLaunchedOn2": "Εκκινήθηκε agent στο {title}",
  "board.andItsCriteriaAreGone": "Το {key} και τα κριτήριά του διαγράφηκαν. Οι γραμμές του στο Καθολικό όχι.",
  "debug.opensInReview": "ανοίγει στο Review",
  "debug.noRoute": "χωρίς διαδρομή",
  "debug.noPathReported": "δεν αναφέρθηκε διαδρομή",
  "debug.numbers": "αριθμοί",
  "debug.noLogLinesYet": "Δεν υπάρχουν ακόμη γραμμές καταγραφής.",
  "debug.newThreadInTheCommand": "Το Νέο Thread στην παλέτα εντολών",
  "debug.startsAThreadWhoseEvents": "ξεκινά ένα Thread του οποίου τα συμβάντα καταγράφονται εδώ.",
  "debug.noLineMatchesThisFilter": "Καμία γραμμή δεν ταιριάζει με αυτό το φίλτρο.",
  "debug.severityAndSourceMatchExactly":
    "Η σοβαρότητα και η πηγή ταιριάζουν ακριβώς. Το κείμενο ταιριάζει οπουδήποτε στη γραμμή.",
  "debug.all": "Όλα",
  "debug.noCommandInThisList": "Καμία εντολή σε αυτήν τη λίστα δεν ανέφερε σφάλμα ή προειδοποίηση.",
  "debug.terminalInTheCommandPalette": "Το Terminal στην παλέτα εντολών",
  "debug.isWhereACommandRuns":
    "είναι εκεί όπου εκτελείται μια εντολή. Όσα κατονομάζει η έξοδός της εμφανίζονται εδώ.",
  "debug.tervinCouldNotReadThe":
    "Το Tervin δεν μπόρεσε να διαβάσει τις πρόσφατες εντολές, οπότε δεν μπορεί να πει τι ανέφερε καμία από αυτές.",
  "debug.terminal": "Terminal",
  "debug.commandsInThisListReported":
    "{n, plural, one {# εντολή} other {# εντολές}} σε αυτήν τη λίστα ανέφεραν σφάλμα ή προειδοποίηση και το Tervin δεν μπόρεσε να {n, plural, one {την} other {τις}} διαβάσει ξανά.",
  "debug.leavingThisSurfaceAndReturning":
    "Αν φύγετε από αυτήν την επιφάνεια και επιστρέψετε, γίνεται ξανά ερώτηση.",
  "debug.theLastLinesThisWindow":
    "Οι τελευταίες {mAXLOGLINES} γραμμές που έχει δει αυτό το παράθυρο, κρατημένες στη μνήμη. Τα συμβάντα είναι στον δίσκο.",
  "debug.rawKept": "διατηρήθηκε ακατέργαστο",
  "debug.time": "Ώρα",
  "debug.event": "Συμβάν",
  "debug.severity": "Σοβαρότητα",
  "debug.message": "Μήνυμα",
  "debug.payload": "Payload",
  "debug.theProgramsOwnNumberTervin":
    "ο αριθμός του ίδιου του προγράμματος. Το Tervin δεν σχεδιάζει μπάρα από αυτόν",
  "debug.diagnostics": "Διαγνωστικά",
  "debug.path": "Διαδρομή",
  "debug.source": "Πηγή",
  "debug.route": "Διαδρομή",
  "debug.readingCommands": "Ανάγνωση {n, plural, one {# εντολής} other {# εντολών}}…",
  "agentGraph.live": "Ζωντανά",
  "graph.graph": "Graph",
  "codemap.codexReportsChangesNotReads": "Το Codex αναφέρει αλλαγές, όχι αναγνώσεις",
  "codemap.thread": "Thread",
  "codemap.threads": "Thread",
  "fleet.started": "ξεκίνησε",
  "fleet.stillOpen": "ακόμη ανοιχτό",
  "fleet.ran": "εκτελέστηκε",
  "fleet.noVerdictYet": "καμία ετυμηγορία ακόμη",
  "fleet.deferred": "αναβλήθηκε",
  "fleet.handoff": "handoff",
  "fleet.spec": "SPEC {specById}",
  "history.noBlocksMatchThisFilter": "Κανένα Block δεν ταιριάζει με αυτό το φίλτρο.",
  "history.clearFilters": "Καθαρισμός φίλτρων",
  "history.clearTheSearchBoxAbove":
    "Καθαρίστε το πλαίσιο αναζήτησης πιο πάνω ή απενεργοποιήστε τα chip δίπλα του. Οποιοδήποτε από αυτά μπορεί να κρατά αυτήν τη λίστα άδεια.",
  "history.noBlocksYet": "Δεν υπάρχουν ακόμη Block.",
  "history.newTabInTheCommand": "Η Νέα καρτέλα στην παλέτα εντολών",
  "history.opensAShellAndEach":
    "ανοίγει ένα shell, και κάθε εντολή που εκτελείτε σε αυτό γίνεται Block. Αυτό χρειάζεται ενσωμάτωση shell: Ρυθμίσεις → Ενσωμάτωση shell δείχνει τη μία γραμμή που προσθέτει.",
  "history.nothingToSummariseYetOnce":
    "Δεν υπάρχει ακόμη τίποτα να συνοψιστεί. Μόλις εκτελεστούν εντολές, εδώ μετριούνται, οι αποτυχίες μεταξύ τους, πόση έξοδος κρατήθηκε και οι πέντε πιο αργές. Εμφανίζονται στη λίστα δίπλα, που λέει πώς να πάρετε την πρώτη.",
  "promptsAbout.aboutPromptHistory": "Σχετικά με το ιστορικό prompt",
  "promptsAbout.aShellRecordsWhatYou":
    "Ένα shell καταγράφει όσα πληκτρολογήσατε. Κανένας agent δεν καταγράφει όσα",
  "promptsAbout.asked": "ζητήσατε",
  "promptsAbout.inAFormYouCan": "σε μορφή που μπορείτε να αναζητήσετε.",
  "promptsAbout.everyThreadsPromptsAndReplies":
    "Τα prompt και οι απαντήσεις κάθε Thread κρατούνται εδώ και αναζητούνται με το κείμενό τους, όποιος agent κι αν τα παρήγαγε. Τα κομμάτια συλλογισμού παραλείπονται: είναι μακριά, ειδικά για κάθε μοντέλο, και θα έθαβαν όσα γράψατε κάτω από τη σκέψη ενός μοντέλου για αυτά.",
  "promptsAbout.retention": "Διατήρηση",
  "promptsAbout.commands": "Εντολές",
  "promptsAbout.andTheOutputRecordedIn":
    ", και η έξοδος που καταγράφεται στα Block τους, κρατούνται. Είναι μικρά και μένουν χρήσιμα για χρόνια.",
  "promptsAbout.prompts": "Prompt",
  "promptsAbout.withTheRestOfThe":
    ", μαζί με το υπόλοιπο ιστορικό agent, την αποθηκευμένη έξοδο πλαισίων και το αρχείο ελέγχου, λήγουν μετά από ένα διάστημα, τριάντα ημέρες από προεπιλογή, επειδή μια καταγραφή συνομιλίας είναι μεγάλη και παύει γρήγορα να είναι χρήσιμη. Ο έλεγχος είναι στο τέλος της λίστας.",
  "ledger.noRowsInTheLedger": "Δεν υπάρχουν γραμμές στο καθολικό.",
  "ledger.you": "Εσείς",
  "ledger.notKnown": "Άγνωστο",
  "ledger.exit": "έξοδος {exitCode}",
  "ledger.endedNoExitStatus": "τελείωσε, χωρίς κατάσταση εξόδου",
  "ledger.failedNoExitStatus": "απέτυχε, χωρίς κατάσταση εξόδου",
  "ledger.stoppedPartway": "σταμάτησε στη μέση",
  "ledger.noResultReported": "δεν αναφέρθηκε αποτέλεσμα",
  "ledger.stoppedBeforeItRan": "σταμάτησε πριν εκτελεστεί",
  "ledger.anEndingThisBuildCannot": "τέλος που αυτή η έκδοση δεν μπορεί να διαβάσει",
  "ledger.tervin": "Tervin",
  "ledger.all": "Όλα",
  "ledger.agents": "Agent",
  "ledger.notYou": "Όχι εσείς",
  "ledger.couldntStop": "Δεν ήταν δυνατή η διακοπή",
  "ledger.stopped": "Σταμάτησε",
  "ledger.failed": "Απέτυχε",
  "ledger.newTabInTheCommand": "Η Νέα καρτέλα στην παλέτα εντολών",
  "ledger.opensAShellCommandsAnd":
    "ανοίγει ένα shell. Εντολές και αρνήσεις εμφανίζονται εδώ καθώς τελειώνουν.",
  "ledger.oneCommandOrOneAgent":
    "Μία εντολή ή ένας γύρος agent, με κάθε γραμμή να σφραγίζει την προηγούμενη.",
  "ledger.tamperEvidentNotSignedAnything":
    "Δείχνει αν παραποιήθηκε, χωρίς υπογραφή. Οτιδήποτε μπορεί να γράψει σε αυτήν τη βάση δεδομένων μπορεί και να ξανασφραγίσει κάθε γραμμή της.",
  "ledger.who": "Ποιος",
  "ledger.whatTheyRan": "Τι εκτέλεσε",
  "ledger.when": "Πότε",
  "ledger.duration": "Διάρκεια",
  "ledger.whatHappened": "Τι συνέβη",
  "ledger.gate": "Gate",
  "ledger.ledgerRuns": "Run του καθολικού",
  "ledger.itsOwnCopyOfThe": ", δικό του αντίγραφο του repo",
  "ledger.in": "{intent}\nστο {cwd}{run}",
  "gitViews.backToChanges": "Πίσω στις αλλαγές",
  "gitViews.pullRequest": "Pull request",
  "gitViews.refresh": "Ανανέωση",
  "gitViews.commitGraph": "Γράφημα commit",
  "gitViews.blame": "Blame",
  "gitViews.stashes": "Stash",
  "gitViews.rebase": "Rebase",
  "gitViews.commitAndPush": "Commit και push",
  "gitViews.compare": "Σύγκριση",
  "gitViews.checkpoints": "Checkpoint",
  "review.review": "Review",
  "review.commitAndPush": "Commit και push",
  "review.compare": "Σύγκριση",
  "review.pullRequest": "Pull request",
  "verdictBar.pullRequest": "Pull request",
  "verdictBar.checks": "Έλεγχοι",
  "verdictBar.reviewThreads": "Νήματα αξιολόγησης",
  "verdictBar.draftPullRequest": "Πρόχειρο pull request",
  "verdictBar.createPullRequest": "Δημιουργία pull request",
  "verdictBar.mergeRunsThisAndTervin": "Το Merge εκτελεί αυτό, και το Tervin δεν μπορεί να το αναιρέσει:",
  "verdictBar.mergePullRequest": "Merge του pull request",
  "verdictBar.reading": "Ανάγνωση",
  "verdictBar.hide": "Απόκρυψη",
  "verdictBar.show": "Εμφάνιση",
  "verdictBar.whatCommitted": "{busy} όσα έκανε commit το {title}",
  "verdictBar.nothingIsCommittedOnThis": "Δεν έχει γίνει commit τίποτα σε αυτήν τη λωρίδα.",
  "verdictBar.notText": "Όχι κείμενο.",
  "verdictBar.pick": "Επιλογή του {title}",
  "verdictBar.taskVerdict": "Ετυμηγορία Task",
  "verdictBar.recordingTheVerdict": "Καταγραφή της ετυμηγορίας",
  "verdictBar.readingPendingVerdicts": "Ανάγνωση εκκρεμών ετυμηγοριών",
  "verdictBar.refreshVerdicts": "Ανανέωση ετυμηγοριών",
  "verdictBar.readingPendingVerdicts2": "Ανάγνωση εκκρεμών ετυμηγοριών.",
  "verdictBar.noTaskIsAwaitingA":
    "Κανένα Task δεν περιμένει ετυμηγορία. Μετακινήστε μια κάρτα σε εξέλιξη στην Αξιολόγηση και έγκριση στο Board.",
  "verdictBar.verdictNote": "Σημείωση ετυμηγορίας",
  "verdictBar.requiredForSendBackAnd":
    "Απαιτείται για την Επιστροφή και την Απόρριψη. Η Επιστροφή στέλνει αυτήν τη σημείωση, με τα σχόλια του συνόλου αλλαγών της, ως το επόμενο prompt.",
  "lineedit.line": "Γραμμή {first}",
  "lineedit.linesTo": "Γραμμές {first} έως {last}",
  "branchPull.readingThisBranchAndGithub": "Ανάγνωση αυτού του branch και του GitHub μέσω gh.",
  "branchPull.draft": ", πρόχειρο",
  "branchPull.thisBranchHasAPull": "Αυτό το branch έχει pull request: {state}{existing}, προς {base}.",
  "branchPull.repository": "Repository",
  "branchPull.from": "Από",
  "branchPull.atAsThisCloneLast": "{from} στο {head}, όπως το είδε τελευταία αυτό το clone στο origin",
  "branchPull.into": "Προς",
  "branchPull.holds": "Περιέχει",
  "branchPull.thisCloneHasNotSeen":
    "Αυτό το clone δεν έχει δει το {into} στο origin, οπότε δεν μπορεί να πει ποια commit.",
  "branchPull.thatDoesNotHave": "{count} που το {into} δεν έχει",
  "branchPull.olderOnesToo": "{n} παλιότερα επίσης.",
  "branchPull.onHereAreNotOn":
    "Τα {commits} στο {from} εδώ {n, plural, one {δεν είναι} other {δεν είναι}} στο origin, οπότε {n, plural, one {δεν είναι} other {δεν είναι}} σε αυτό.{push}",
  "branchPull.openingThePullRequest": "Άνοιγμα του pull request",
  "branchPull.createPullRequest": "Δημιουργία pull request",
  "branchPull.ghDidNotSayWhich": "Το gh δεν είπε ποιο pull request άνοιξε.",
  "branchPull.opened": "Άνοιξε το {url}.{made}",
  "breaker.showTheSessionOf": "Εμφάνιση της συνεδρίας του {title}",
  "breaker.theSessionInWhichHas": "Η συνεδρία στο {root}, που δεν έχει τίποτα χωρίς commit προς αξιολόγηση.",
  "breaker.backToTheCheckoutOn": "Πίσω στο checkout στην οθόνη",
  "breaker.circuitBreaker": "circuit-breaker, {state}: {words}.",
  "breaker.observedInBlock": "παρατηρήθηκε στο Block {seen}",
  "breaker.recordedByCircuitBreakerAs": "καταγράφηκε από το circuit-breaker ως ανθρώπου",
  "breaker.reportedByTheAgent": "αναφέρθηκε από τον agent",
  "breaker.circuitBreakersSessionCouldNot":
    "Η συνεδρία του circuit-breaker δεν ήταν δυνατό να διαβαστεί: {problem}",
  "breaker.aCircuitBreakerSessionIs":
    "Μια συνεδρία circuit-breaker είναι ανοιχτή εδώ και δεν ήταν δυνατό να διαβαστεί: {reason}",
  "breaker.noCircuitBreakerSessionIn": "Δεν υπάρχει συνεδρία circuit-breaker σε αυτό το worktree.",
  "breaker.aStateGitCouldNot": "μια κατάσταση που το git δεν μπόρεσε να κατονομάσει",
  "breaker.verificationAtTreeAt": "Επαλήθευση στο {measured}, δέντρο στο {treeNow}.",
  "breaker.noVerificationIsRecorded": "Δεν έχει καταγραφεί επαλήθευση.",
  "breaker.readAt": "Διαβάστηκε στις {at}.",
  "breaker.staleVerificationAtTreeAt": "Παλιά: επαλήθευση στο {measured}, δέντρο στο {treeNow}.",
  "breaker.cbCheckStop": "cb check-stop: {words}.",
  "breaker.nothingNamed": "δεν κατονομάστηκε τίποτα",
  "breaker.blames": "αποδίδει ευθύνη σε {blames}",
  "breaker.cites": "παραθέτει {cites}",
  "breaker.citesNothing": "δεν παραθέτει τίποτα",
  "breaker.verdict": "ετυμηγορία {verdict}",
  "breaker.claimReportedByTheAgent":
    "ισχυρισμός που αναφέρθηκε από τον agent. Η επιβεβαίωση καταγράφηκε από το circuit-breaker",
  "breaker.acknowledge": "Επιβεβαίωση {id}",
  "breaker.for": "για {hypothesis}",
  "breaker.notClassified": "χωρίς ταξινόμηση",
  "breaker.exit": "{id}{hypothesis}: {command}. exit {exit}. {classification}",
  "breaker.noEvidenceGiven": "δεν δόθηκαν τεκμήρια",
  "breaker.notRecorded": "δεν καταγράφηκε",
  "breaker.interrupt": "Διακοπή",
  "breaker.end": "Τερματισμός",
  "breaker.endClosesThisSessionAnd":
    "Ο Τερματισμός κλείνει αυτήν τη συνεδρία, και το circuit-breaker παύει να κρατά τους agent εδώ σε μια φάση.",
  "changes.noAgentReportedChangingThis":
    "Κανένας agent δεν ανέφερε ότι άλλαξε αυτό το αρχείο. Οι επεξεργασίες στο αντίγραφο του repo ενός agent, ή από εντολή shell, δεν αφήνουν εγγραφή εδώ. Το Tervin δεν μαντεύει συντάκτη.",
  "changes.authoredByInThread": "{uncommitted}. Συντάκτης: {runtimeName} στο thread {threadId}.",
  "changes.alsoChangedByInThread": "Άλλαξε επίσης από {runtimeName} στο thread {threadId}.",
  "changes.thisIsYourProjectDirectory":
    "Αυτός είναι ο κατάλογος του έργου σας, όχι αντίγραφο του repo που δόθηκε σε agent, οπότε κανένα Thread δεν τον έγραψε για να σταλεί κάτι σε αυτό.",
  "changes.noThreadIsRecordedFor":
    "Δεν έχει καταγραφεί Thread για αυτό το σύνολο αλλαγών, οπότε δεν υπάρχει πού να σταλεί.",
  "changes.theThreadThatWroteThis":
    "Το Thread που έγραψε αυτό το σύνολο αλλαγών δεν εκτελείται σε αυτό το παράθυρο.",
  "changes.tervinObservesThisThreadIn":
    "Το Tervin παρατηρεί αυτό το Thread σε πλαίσιο και δεν μπορεί να του στείλει.",
  "changes.ofWereNotSaved":
    "{what} του {path} {n, plural, one {δεν αποθηκεύτηκε} other {δεν αποθηκεύτηκαν}}. {failed}",
  "changes.theDiffCouldNotBe": "Το diff δεν ήταν δυνατό να διαβαστεί.",
  "changes.tryAgain": "Δοκιμάστε ξανά",
  "changes.readingChanges": "Ανάγνωση αλλαγών.",
  "changes.yourProjectDirectory": "Ο κατάλογος του έργου σας",
  "changes.theDiffHasNotAnswered": "το diff δεν έχει απαντήσει ακόμη",
  "changes.noUncommittedChangesInYour": "Δεν υπάρχουν αλλαγές χωρίς commit στον κατάλογο του έργου σας.",
  "changes.editingFilesFillsThisList":
    "η επεξεργασία αρχείων γεμίζει αυτήν τη λίστα. Το Tervin δεν κάνει ποτέ commit για λογαριασμό σας",
  "changes.sendBackCarriesCommentsFrom":
    "Η Επιστροφή μεταφέρει {n, plural, one {# σχόλιο} other {# σχόλια}} από τον δίσκο πιο κάτω με τη σημείωση, το καθένα με το hunk του.",
  "changes.copiesOfTheRepoFrom":
    "{n, plural, one {# αντίγραφο του repo από προηγούμενη συνεδρία είναι ακόμη στον δίσκο, και το Tervin δεν το διαβάζει εδώ.} other {# αντίγραφα του repo από προηγούμενες συνεδρίες είναι ακόμη στον δίσκο, και το Tervin δεν τα διαβάζει εδώ.}} Αφαιρέστε ένα με git worktree remove.",
  "changes.changed": "· {uncommitted} άλλαξαν",
  "changes.moreGitWorktreeListPrints": "{n} ακόμη. Το git worktree list τα τυπώνει όλα.",
  "changes.showingTheOpenProjectThe":
    "Εμφάνιση του {project}, του ανοιχτού έργου. Το εστιασμένο πλαίσιο είναι στο {paneCwd}, έξω από αυτό. Ανοίξτε το ως έργο για να το αξιολογήσετε.",
  "changes.allInYourProjectDirectory":
    "Όλα στον κατάλογο του έργου σας, όχι σε αντίγραφο του repo που επεξεργάζεται agent.",
  "changes.allInsideTheAgentsOwn": "Όλα μέσα στο δικό του αντίγραφο του repo του agent.",
  "changes.commitGraph": "Γράφημα commit",
  "changes.stashes": "Stash",
  "changes.launchpad": "Launchpad",
  "changes.rebase": "Rebase",
  "changes.checkpoints": "Checkpoint",
  "comments.sentButCouldNotBe":
    "Στάλθηκαν, αλλά τα {what} δεν ήταν δυνατό να αφαιρεθούν από το Task και θα εμφανιστούν ξανά: {list}",
  "comments.sentCommentsToAt": "Στάλθηκαν {n, plural, one {# σχόλιο} other {# σχόλια}} προς {to} στις {at}.",
  "comments.theSendFailedTheComments": "Η αποστολή απέτυχε: {reason} Τα σχόλια κρατούνται εδώ.",
  "comments.theCommentWasNotKept": "Το σχόλιο δεν κρατήθηκε: {reason}",
  "comments.theCommentWasNotRemoved": "Το σχόλιο δεν αφαιρέθηκε: {reason}",
  "comments.sending": "Αποστολή",
  "comments.everyCommentHereWasWritten":
    "Κάθε σχόλιο εδώ γράφτηκε πάνω σε προηγούμενο diff. Συμπεριλάβετε ένα για να το στείλετε.",
  "comments.readingTheCommentsKeptOn": "Ανάγνωση των σχολίων που κρατούνται σε αυτό το Task.",
  "comments.sendBackCarriesThemWith": "Η Επιστροφή τα μεταφέρει με τη σημείωσή της.",
  "comments.commentsAreKeptOnThe": "Τα σχόλια κρατούνται στο Task μέχρι να σταλούν.{threadId}",
  "comments.theCommentsKeptOnThis":
    "Τα σχόλια που κρατούνται σε αυτό το Task δεν ήταν δυνατό να διαβαστούν: {unread}",
  "comments.commentsAreHeldInThis":
    "{typeof}Τα σχόλια κρατούνται σε αυτό το παράθυρο μέχρι να φύγετε από το Review ή να αλλάξετε έργο. Δεν αποθηκεύονται στο Task.",
  "comments.commentOn": "Σχόλιο στο {draft}",
  "comments.writtenAgainstAnEarlierDiff":
    "Γράφτηκε πάνω σε προηγούμενο diff: το hunk στο οποίο ήταν άλλαξε ή χάθηκε. Δεν στέλνεται εκτός αν συμπεριληφθεί.",
  "comments.sendCommentsTo": "Αποστολή {n, plural, one {# σχολίου} other {# σχολίων}} προς {to}",
  "comments.sendComments": "Αποστολή σχολίων",
  "commit.readingWhatIsStaged": "Ανάγνωση όσων είναι σε stage.",
  "commit.nothingIsStagedAcceptA":
    "Δεν υπάρχει τίποτα σε stage. Αποδεχτείτε ένα αρχείο ή ένα hunk στις Αλλαγές ή χρησιμοποιήστε git add σε πλαίσιο: ένα αρχείο που το git δεν παρακολουθεί ακόμη μπορεί να προστεθεί μόνο εκεί.",
  "commit.on": ", στο {branch}",
  "commit.onNoBranch": ", σε κανένα branch",
  "commit.as": ", ως {author}",
  "commit.thisIsWhatTheCommit":
    "Αυτό παίρνει το commit{branch}{author}. Οι αλλαγές που δεν είναι σε stage μένουν όπως είναι.",
  "commit.noBranch": "χωρίς branch",
  "commit.committing": "Γίνεται commit",
  "commit.commit": "Commit",
  "commit.gitIsRunningWithYour":
    "Το git εκτελείται, με τα δικά σας hook και την υπογραφή σας. Το Tervin το διακόπτει μετά από 10 λεπτά.",
  "commit.committedNothingWasPushed": "Έγινε commit {commit}. Δεν έγινε push σε τίποτα.{made}",
  "commit.readingWhereThisBranchGoes": "Ανάγνωση του πού πηγαίνει αυτό το branch.",
  "commit.isFetchedFromAnotherAddress":
    "Το {remote} γίνεται fetch από άλλη διεύθυνση από εκείνη όπου πηγαίνει αυτό, οπότε αυτό το clone δεν μπορεί να πει τι υπάρχει εκεί. {n, plural, one {# commit εδώ δεν είναι} other {# commit εδώ δεν είναι}} σε εκείνη από την οποία κάνει fetch.",
  "commit.thisCloneHasNotSeen":
    "Αυτό το clone δεν έχει δει το {branch} στο {remote}, οπότε το push το δημιουργεί εκτός αν υπάρχει ως τώρα εκεί. {count}",
  "commit.thisAddsToLastSeen": "Αυτό προσθέτει στο {to}, που είδαμε τελευταία στο {known}. {count}",
  "commit.remote": "Remote",
  "commit.branch": "Branch",
  "commit.at": "{branch} στο {head}",
  "commit.upstream": "Upstream",
  "commit.noneYetThePushSets": "κανένα ακόμη. Το push το ορίζει σε {to}",
  "commit.whichThisDoesNotPush": "{upstream}, όπου αυτό δεν κάνει push",
  "commit.olderOnesGoToo": "{n} παλιότερα πηγαίνουν επίσης.",
  "commit.pushing": "Γίνεται push",
  "commit.pushTo": "Push στο {to}",
  "commit.gitIsRunningWithYour2":
    "Το git εκτελείται, με τα δικά σας hook. Το Tervin το διακόπτει μετά από 10 λεπτά.",
  "commit.pushedAtTo": "Έγινε push του {branch} στο {head} προς {to}.{pushed}",
  "commit.chooseABranchOrType": "Επιλέξτε ένα branch, ή πληκτρολογήστε ένα branch, μια ετικέτα ή ένα commit.",
  "commit.readingWhatChangedSince": "Ανάγνωση όσων άλλαξαν από το {against}.",
  "commit.noFileCommittedHereDiffers":
    "Κανένα αρχείο με commit εδώ δεν διαφέρει από το σημείο όπου έφυγε από το {against}.",
  "commit.whatWasCommittedHereSince":
    "Όσα έγιναν commit εδώ από τότε που έφυγε από το {against}, στο {base}. Η δουλειά χωρίς commit δεν είναι μέσα.",
  "conflicts.andMore": "{list} και {n} ακόμη",
  "conflicts.isMarkedResolved": "Το {path} σημειώθηκε ως επιλυμένο.",
  "conflicts.writtenStillHasSomethingTo": "Γράφτηκε. Το {path} έχει ακόμη κάτι να διευθετηθεί.",
  "conflicts.takeAllOf": "Λήψη όλων από {kind}",
  "conflicts.deleteItAsDid": "Διαγραφή, όπως έκανε {kind}",
  "conflicts.takesAllOfFrom": "παίρνει όλο το {path} από {kind}",
  "conflicts.deletes": "διαγράφει το {path}",
  "conflicts.thisTheOtherSidesChanges":
    "Αυτό το {exists}. Οι αλλαγές της άλλης πλευράς σε αυτό, και ό,τι επιλύθηκε σε αυτό ως τώρα, χάνονται.",
  "conflicts.markResolvedAsItIs": "Σήμανση ως επιλυμένου όπως είναι",
  "conflicts.thisTakesAsItIs": "Αυτό παίρνει το {path} όπως είναι τώρα στον δίσκο.",
  "conflicts.thisFileIsNotText": "Αυτό το αρχείο δεν είναι κείμενο, οπότε διευθετείται ολόκληρο.",
  "conflicts.blockOf": "Μπλοκ {block} από {n}",
  "conflicts.ours": "Δική μας",
  "conflicts.bothStartedFrom": "Και οι δύο ξεκίνησαν από",
  "conflicts.theirs": "Δική τους",
  "conflicts.takeOurs": "Λήψη της δικής μας",
  "conflicts.takeTheirs": "Λήψη της δικής τους",
  "conflicts.takeBoth": "Λήψη και των δύο",
  "conflicts.edit": "Επεξεργασία",
  "conflicts.whatHoldsInPlaceOf": "Τι περιέχει το {path} στη θέση του μπλοκ {block}",
  "conflicts.conflict": "Σύγκρουση",
  "conflicts.in": "{label} στο {checkout}",
  "conflicts.noMergeOrRebaseIs":
    "Δεν υπάρχει merge ή rebase σε εξέλιξη εδώ, οπότε δεν υπάρχει τίποτα να συνεχιστεί: μόλις επιλυθεί κάθε αρχείο, κάντε commit ως συνήθως.",
  "conflicts.tervinDoesNotFinishThis":
    "Το Tervin δεν το ολοκληρώνει αυτό: συνεχίστε ή ακυρώστε το με git σε πλαίσιο.",
  "conflicts.nothingIsLeftToResolve": "Δεν μένει τίποτα προς επίλυση.",
  "conflicts.inARebaseOursIs":
    "Σε ένα rebase, η δική μας είναι εκείνη πάνω στην οποία ξαναπαίζονται τα commit και η δική τους είναι το commit που ξαναπαίζεται.",
  "conflicts.oursIsWhatWasHere": "Η δική μας είναι ό,τι υπήρχε εδώ, και η δική τους ό,τι ήρθε.",
  "conflicts.continueThe": "Συνέχιση: {word}",
  "conflicts.gitGoesOnWithThe":
    "Το git συνεχίζει το {word} και κάνει commit όσα επιλύθηκαν εδώ, με το μήνυμα που ετοίμασε.",
  "conflicts.itThenRuns": "Μετά εκτελεί: {runs}",
  "conflicts.theWentOn": "Το {word} συνεχίστηκε.",
  "conflicts.abortThe": "Ακύρωση: {word}",
  "conflicts.thisPutsBackToBefore":
    "Αυτό επαναφέρει το {checkout} όπως ήταν πριν από το {word}. Κάθε επίλυση χάνεται",
  "conflicts.andSoIsAnythingUncommitted": ", όπως και ό,τι δεν έχει commit στο {lost}.",
  "conflicts.theWasAborted": "Το {word} ακυρώθηκε.",
  "conflicts.whatYouTypedForWhich":
    "Όσα πληκτρολογήσατε για το {path}, το οποίο άλλαξε από τότε. Αντιγράψτε τα για να τα χρησιμοποιήσετε.",
  "conflicts.conflictsCouldNotBeRead": "Οι συγκρούσεις δεν ήταν δυνατό να διαβαστούν: {problem}",
  "conflicts.readingConflicts": "Ανάγνωση συγκρούσεων.",
  "conflicts.noConflictInAnyCheckout": "Καμία σύγκρουση σε checkout που μπόρεσε να διαβάσει το git.",
  "conflicts.noConflictInAnyCheckout2":
    "Καμία σύγκρουση σε κανένα checkout, και κανένα merge ή rebase σε εξέλιξη.",
  "conflicts.notRead": "Δεν διαβάστηκε: {checkout}. {why}",
  "findings.theDiffHasChangedSince": "Το diff άλλαξε από αυτήν την αξιολόγηση.",
  "findings.on": "{at} στις {date}",
  "findings.theReviewersCouldNotBe": "Οι αξιολογητές δεν ήταν δυνατό να διαβαστούν: {reason}",
  "findings.theFindingsKeptOnThis":
    "Τα ευρήματα που κρατούνται σε αυτό το Task δεν ήταν δυνατό να διαβαστούν: {reason}",
  "findings.itDidNotRun": "Δεν εκτελέστηκε: {reason}",
  "findings.theProcessEndedOnSignal": "Η διεργασία τελείωσε με σήμα {signal}.",
  "findings.theProcessHadAlreadyExited":
    "Η διεργασία είχε ήδη βγει με {code}. Κάτι που ξεκίνησε ίσως εκτελείται ακόμη.",
  "findings.theProcessWasNotSeen": "Δεν παρατηρήθηκε να τελειώνει η διεργασία. Ίσως εκτελείται ακόμη.",
  "findings.stoppedNothingItPrintedWas": "Διακόπηκε. Δεν διαβάστηκε τίποτα από όσα τύπωσε. {a}",
  "findings.itsOutputPassed1Mib":
    "Η έξοδός του ξεπέρασε το 1 MiB, οπότε το Tervin το διέκοψε και δεν διάβασε τίποτα. {a}",
  "findings.itsOutputCouldNotBe":
    "Η έξοδός του δεν ήταν δυνατό να διαβαστεί, οπότε το Tervin το διέκοψε και δεν διάβασε τίποτα. {a}",
  "findings.endedBySignalNoFinding": "Τερματίστηκε από σήμα {signal}. Δεν προκύπτει εύρημα από αυτό.",
  "findings.exitNoFindingIsDrawn": "exit {code}. Δεν προκύπτει εύρημα από μερική έξοδο.",
  "findings.itClosedItsInputAfter":
    "Έκλεισε την είσοδό του αφού είχαν γραφτεί σε αυτήν {bytes} από {textEncoder} byte, οπότε δεν προκύπτει εύρημα από αυτό.",
  "findings.itsLastErrorOutput": "Η τελευταία έξοδος σφάλματός του: {stderrTail}",
  "findings.itsFindingsAreKeptOn":
    "Τα ευρήματά του κρατούνται στο Task που είχε αυτό το σύνολο αλλαγών όταν εκτελέστηκε, και που δεν το έχει πια.",
  "findings.notTheFindingsShape": "Δεν έχει τη μορφή ευρημάτων: {reason}",
  "findings.thatWasNotRecorded": "Αυτό δεν καταγράφηκε: {reason}",
  "findings.shortenedByTervin": "Συντομεύτηκε από το Tervin: {cut}.",
  "findings.listedUnderItsFileTervin":
    "Καταγράφεται κάτω από το αρχείο του: το Tervin δεν μπόρεσε να το τοποθετήσει στις αλλαγές αυτού του Task όταν το κατονόμασε το sidecar.",
  "findings.readItsOwnDiffSo":
    "Ο {reviewer} διάβασε το δικό του diff, οπότε αυτό δεν τοποθετείται σε αυτό που σχεδιάζεται εδώ.",
  "findings.orItsHunkIsOver": ", ή το hunk του ξεπερνά τα 64 KiB",
  "findings.listedUnderItsFileThat":
    "Καταγράφεται κάτω από το αρχείο του: εκείνη η γραμμή δεν είναι στο diff που αξιολόγησε{held}.",
  "findings.theHunkItIsOn": "Το hunk στο οποίο βρίσκεται άλλαξε από την αξιολόγηση.",
  "findings.candidateTheReviewersClaimNot": "Υποψήφιο: ο ισχυρισμός του αξιολογητή, μη επαληθευμένος",
  "findings.verifiedObservedInBlock": "Επαληθευμένο: παρατηρήθηκε στο Block {judgedBy},",
  "findings.anUnrecordedTime": "μη καταγεγραμμένη ώρα",
  "findings.at": "{judgedBy} στις {judgedAt}",
  "findings.perItRead": "Κατά τον {reviewer}, διάβασε το {head}.",
  "findings.moreFindingsWereNotDrawn": "{n} ακόμη ευρήματα δεν σχεδιάστηκαν.",
  "findings.reviewWith": "Αξιολόγηση με {name}",
  "findings.wasNotRead": "Το {file} δεν διαβάστηκε: {problem}",
  "findings.sendsThisDiffFilesTo":
    "Στέλνει αυτό το diff ({n, plural, one {# αρχείο} other {# αρχεία}}) στο {program}. Εκείνο το πρόγραμμα ίσως το στείλει αλλού.",
  "findings.theProjectDirectory": "ο κατάλογος του έργου",
  "findings.theChangeAgainstHeadStaged":
    "Η αλλαγή έναντι του HEAD, σε stage και εκτός μαζί, ακριβώς όπως θα σταλεί:",
  "findings.itIsHandedTheseArguments":
    "Λαμβάνει αυτά τα ορίσματα, αυτό το diff στην τυπική είσοδό του, τον κατάλογο πιο πάνω, το HOME σας και PATH=/usr/bin:/bin:/usr/sbin:/sbin. Εκτελείται ως εσείς, μπορεί να διαβάσει τα αρχεία σας και να φτάσει στο δίκτυο από μόνο του, και δεν έχει όριο χρόνου. Η Διακοπή τερματίζει τη διεργασία που ξεκίνησε το Tervin, όχι μια που αυτή ξεκινά στο παρασκήνιο.",
  "findings.perRun": "ανά {name}, run {id}",
  "findings.stopping": "Διακοπή",
  "findings.runningFor": "Εκτελείται εδώ και {elapsed}",
  "findings.perRun2": "ανά {reviewer}, run {id}",
  "gitHistory.noTervinRecordForThis": "καμία εγγραφή του Tervin για αυτό το commit",
  "gitHistory.whoseRoleIsNow": ", του οποίου ο ρόλος είναι τώρα {roleName}",
  "gitHistory.byPerTheCommitMessage": "{taskKey}{role}, από {runtimeId}, κατά το μήνυμα commit",
  "gitHistory.latestRunOf": "Τελευταίο Run του {taskKey}",
  "gitHistory.theHistoryCouldNotBe": "Το ιστορικό δεν ήταν δυνατό να διαβαστεί: {problem}",
  "gitHistory.readingTheHistory": "Ανάγνωση του ιστορικού.",
  "gitHistory.thereIsNoCommitHere": "Δεν υπάρχει ακόμη commit εδώ.",
  "gitHistory.theNewestCommitsGitLog": "Τα νεότερα {n} commit. Το git log έχει τα υπόλοιπα.",
  "gitHistory.isAtOlderThanThese": "Το {checkout} είναι στο {sha}, παλιότερο από αυτά.",
  "gitHistory.nameAFileByIts": "Κατονομάστε ένα αρχείο με τη διαδρομή του στο repository.",
  "gitHistory.reading": "Ανάγνωση του {path}.",
  "gitHistory.isNotText": "Το {path} δεν είναι κείμενο.",
  "gitHistory.isEmpty": "Το {path} είναι κενό.",
  "gitHistory.onlyItsFirst5000": "Διαβάζονται μόνο οι πρώτες 5,000 γραμμές του.",
  "gitHistory.asLastCommittedHereA":
    "Το {path} όπως έγινε τελευταία commit εδώ. Μια γραμμή που άλλαξε από τότε δεν σημειώνεται.{found}",
  "overlap.whoseSessionCanContinue": "του οποίου η συνεδρία μπορεί να συνεχιστεί",
  "overlap.notObservedRunningInThis": "δεν παρατηρήθηκε να εκτελείται σε αυτό το παράθυρο",
  "overlap.overlapCouldNotBeRead": "Η επικάλυψη δεν ήταν δυνατό να διαβαστεί: {problem}",
  "overlap.readingWhichFilesChanged": "Ανάγνωση των αρχείων που άλλαξαν.",
  "overlap.noFileIsChangedIn": "Κανένα αρχείο δεν αλλάζει σε περισσότερα από ένα ζωντανά checkout.",
  "overlap.noFileIsChangedIn2":
    "Κανένα αρχείο δεν αλλάζει σε περισσότερα από ένα από τα checkout που μπόρεσε να διαβάσει το git στις {at}.",
  "overlap.changedInMoreThanOne":
    "Άλλαξαν σε περισσότερα από ένα ζωντανά checkout, κατά το git στις {at}. Όποιο γίνει merge δεύτερο πρέπει να ενσωματώσει το πρώτο.",
  "overlap.notRead": "Δεν διαβάστηκε: {checkout}. {why}",
  "overlap.andBy": ", και από",
  "overlap.changedBy": "Άλλαξε από {changedIn}.",
  "overlap.open": "Άνοιγμα του {taskKey}",
  "pullRequest.githubMergedPullRequestThe":
    "{key}: το GitHub έκανε merge το pull request #{number}. Το worktree και το branch κρατούνται.",
  "pullRequest.sendsToGithubCom": "Στέλνει στο github.com {repo}.",
  "pullRequest.originIsAPathOn": "Το origin είναι διαδρομή σε αυτόν τον υπολογιστή, {path}, όχι host.",
  "pullRequest.originIsWhichIsNot": "Το origin είναι {url}, που δεν είναι github.com.",
  "pullRequest.thisRepositoryHasNoOrigin": "Αυτό το repository δεν έχει remote origin.",
  "pullRequest.took": ", πήρε {ms}",
  "pullRequest.startedBeforeThisRead": ", ξεκίνησε {ms} πριν από αυτήν την ανάγνωση",
  "pullRequest.aDeletedAccount": "ένας διαγραμμένος λογαριασμός",
  "pullRequest.opened": "Άνοιξε το {url}.",
  "pullRequest.githubTookTheMergeAnd":
    "Το GitHub δέχτηκε το merge και δεν το αναφέρει ακόμη ως ολοκληρωμένο. Η Ανανέωση το διαβάζει ξανά.",
  "pullRequest.noThreadIsRecordedFor":
    "Δεν έχει καταγραφεί Thread για αυτό το Task, οπότε δεν υπάρχει πού να σταλεί.",
  "pullRequest.thisTasksThreadIsNot": "Το Thread αυτού του Task δεν εκτελείται σε αυτό το παράθυρο.",
  "pullRequest.tervinObservesThisThreadIn":
    "Το Tervin παρατηρεί αυτό το Thread σε πλαίσιο και δεν μπορεί να του στείλει.",
  "pullRequest.sending": "Αποστολή",
  "pullRequest.anotherActionIsRunning": "Εκτελείται άλλη ενέργεια",
  "pullRequest.tickAFailedCheckOr":
    "Σημειώστε έναν αποτυχημένο έλεγχο ή ένα νήμα αξιολόγησης για να το στείλετε",
  "pullRequest.readingTheLog": "Ανάγνωση του αρχείου καταγραφής",
  "pullRequest.sentItemsToTheAgent":
    "Στάλθηκαν {n, plural, one {# στοιχείο} other {# στοιχεία}} στον agent στις {at}.",
  "pullRequest.openingThePullRequest": "Άνοιγμα του pull request",
  "pullRequest.merging": "Γίνεται merge",
  "pullRequest.recordingTheVerdict": "Καταγραφή της ετυμηγορίας",
  "pullRequest.readingThePullRequest": "Ανάγνωση του pull request",
  "pullRequest.originWasAtWhenThis":
    "Το origin/{branch} ήταν στο {pushedHead} όταν το είδε τελευταία αυτό το clone, και το branch εδώ είναι στο {localHead}.",
  "pullRequest.thisCloneHasNotSeen": "Αυτό το clone δεν έχει δει το {branch} στο origin.",
  "pullRequest.pushItUnderCommitAnd":
    "{view} Κάντε το push στο Commit και push, στο αντίγραφο του repo αυτού του Task, ή με git push -u origin {branch}.",
  "pullRequest.thePullRequestCouldNot": "Το pull request δεν ήταν δυνατό να διαβαστεί",
  "pullRequest.theBranchIsOnOrigin":
    "Το branch είναι στο origin, και αν έχει ανοιχτό pull request δεν ήταν δυνατό να διαβαστεί",
  "pullRequest.theTasksBranchCouldNot": "Το branch του Task δεν ήταν δυνατό να διαβαστεί",
  "pullRequest.theBranchThePullRequest":
    "Το branch στο οποίο κάνει merge το pull request δεν ήταν δυνατό να διαβαστεί",
  "pullRequest.pullRequestIsOpenApprove":
    "Το pull request #{number} είναι ανοιχτό. Η Έγκριση καταγράφει την ετυμηγορία στο commit {short} και αφήνει το branch ως έχει. Το Merge είναι πιο κάτω, μόλις εγκριθεί εκείνο το commit.",
  "pullRequest.uncommittedChangesInTheWorktree":
    "Οι αλλαγές χωρίς commit στο worktree δεν είναι μέρος εκείνου του commit. Η Απόρριψη και η Επιστροφή αφήνουν το pull request ανοιχτό στο GitHub.",
  "pullRequest.githubMergedPullRequestApprove":
    "Το GitHub έκανε merge το pull request #{number}. Η Έγκριση σημειώνει το Task ως Έγιναν και δεν κάνει merge τίποτα εδώ. Το worktree και το branch κρατούνται.",
  "pullRequest.theBranchHereIsAt":
    "Το branch εδώ είναι στο {localHead}, που δεν είναι το {head}, το commit που έκανε merge το GitHub.",
  "pullRequest.refreshPullRequest": "Ανανέωση pull request",
  "pullRequest.readThroughGhAt": "Διαβάστηκε μέσω gh στις {at}.",
  "pullRequest.whenItLastAnsweredPull":
    "Όταν απάντησε τελευταία, το pull request #{number} ήταν {state}: {url}",
  "pullRequest.draft": ", πρόχειρο",
  "pullRequest.intoAt": "{state}{draft}, προς {base}, στο {head}. {url}",
  "pullRequest.githubReportsNoChecks": "Το GitHub δεν αναφέρει ελέγχους.",
  "pullRequest.send": "Αποστολή {check}",
  "pullRequest.readingTheLog2": "Ανάγνωση του αρχείου καταγραφής.",
  "pullRequest.itsNameAndLinkAre": "{missing} Στέλνονται το όνομα και ο σύνδεσμός του.",
  "pullRequest.moreReviewThreadsWereNot": "{threadsUnread} ακόμη νήματα αξιολόγησης δεν διαβάστηκαν.",
  "pullRequest.githubReportsNoReviewThreads": "Το GitHub δεν αναφέρει νήματα αξιολόγησης.",
  "pullRequest.noAuthor": "Χωρίς συντάκτη",
  "pullRequest.on": "{said} στο {t}, {t2}",
  "pullRequest.moreCommentsWereNotRead": "{commentsUnread} ακόμη σχόλια δεν διαβάστηκαν.",
  "pullRequest.sendTheThreadOn": "Αποστολή του νήματος στο {t}",
  "pullRequest.sendTickedToTheAgent": "Αποστολή των σημειωμένων στον agent",
  "pullRequest.composingTheDraft": "Σύνταξη του πρόχειρου",
  "pullRequest.runsThisWithTheTitle": "Εκτελεί αυτό, με τον τίτλο και το κείμενο πιο πάνω:",
  "pullRequest.draftThePullRequestTo":
    "Ετοιμάστε πρόχειρο του pull request για να το διαβάσετε πριν το δημιουργήσετε.",
  "pullRequest.mergeIsNotOffered": "Το Merge δεν προσφέρεται. {reason}",
  "reach.anUnnamedCommit": "ένα ανώνυμο commit",
  "reach.dependentsAreNeitherChangedNor":
    "{n, plural, one {# εξαρτώμενο δεν έχει ούτε αλλάξει ούτε δοκιμαστεί} other {# εξαρτώμενα δεν έχουν ούτε αλλάξει ούτε δοκιμαστεί}}, από {total} που {m, plural, one {έχει το # αλλαγμένο σύμβολο} other {έχουν τα # αλλαγμένα σύμβολα}}, κατά το Proofmesh στο στιγμιότυπο {snapshot} ({commit}).",
  "reach.askingProofmesh": "Ερώτηση στο Proofmesh…",
  "reach.checkWhatThisChangeReaches": "Έλεγχος σε τι φτάνει αυτή η αλλαγή (Proofmesh)",
  "reach.proofmeshCouldNotAnswer": "Το Proofmesh δεν μπόρεσε να απαντήσει: {problem}",
  "reach.commits": "Commit {base}..{head}.",
  "reach.uncommittedWorkHereIsNot":
    "Η δουλειά χωρίς commit εδώ δεν καλύπτεται: το Proofmesh διαβάζει commit, οπότε ελέγχεται μόλις κάνει commit ο agent.",
  "reach.whichChangedNeitherChangedNor":
    "{name} {relation} {onName} ({onPath}:{onLine}), που άλλαξε. Δεν έχει ούτε αλλάξει ούτε δοκιμαστεί. Βάση: {basis}.",
  "reach.moreNotListed": "{n} ακόμη δεν εμφανίζονται.",
  "reach.proofmeshFoundNoTestThat": "Το Proofmesh δεν βρήκε test που να φτάνει σε αυτήν την αλλαγή.",
  "reach.testsThatReachThisChange": "Test που φτάνουν σε αυτήν την αλλαγή, κατά το Proofmesh: {tests}.",
  "reach.theListMayMissTests": "Η λίστα ίσως χάνει test: {testsIncomplete}",
  "reviewVoice.noSheetAndNothingWas": "Δεν υπάρχει φύλλο, και δεν στάλθηκε τίποτα: {reason}",
  "reviewVoice.itDidNotRun": "Δεν εκτελέστηκε: {reason}",
  "reviewVoice.tervinHasNoAnswerAbout":
    "Το Tervin δεν έχει απάντηση για αυτήν την αξιολόγηση, και ίσως εκτελέστηκε: {reason}",
  "reviewVoice.stopDidNotReachThe": "Η Διακοπή δεν έφτασε στην αξιολόγηση.",
  "reviewVoice.inReviewVoicesStore": "{stdout} Στο αποθετήριο του review-voice.",
  "reviewVoice.reviewVoiceGaveNoAccount": "Το review-voice δεν έδωσε αναφορά για το run {runId}. {out}",
  "reviewVoice.readingTheCommits": "Ανάγνωση των commit…",
  "reviewVoice.reviewCommitsWithReviewVoice": "Αξιολόγηση commit με το Review Voice",
  "reviewVoice.reviewAgainstWithReviewVoice":
    "Αξιολόγηση του {head} έναντι του {base} με το review-voice {version}",
  "reviewVoice.withTheConfigurationIn": "με τη διαμόρφωση στο {claudeConfigDir}",
  "reviewVoice.sendsTheDiffOfThe":
    "Στέλνει το diff των commit από το {mergeBase} έως το {head} ({length}) στο Claude, μέσω του Claude Code στο {claude}{sheet}. Χρεώνεται σε όποιον λογαριασμό είναι συνδεδεμένος εκείνο, κάτι που το Tervin δεν έχει ελέγξει.",
  "reviewVoice.itsAgentsMayReadAny":
    "Οι agent του μπορούν να διαβάσουν οποιοδήποτε αρχείο εκείνου του commit και όλα όσα βάζει το review-voice στον φάκελο της αξιολόγησης: τα αλλαγμένα αρχεία όπως ήταν πριν από αυτό, τα τελευταία δέκα commit στο καθένα, ποιος έγραψε τα commit, τις αναφορές του για την αλλαγή, και τη διαμόρφωσή του στο βασικό commit, με ονόματα αξιολογητών και εντολές. Όσα διαβάζουν πηγαίνουν και στο Claude.",
  "reviewVoice.excerptsOfPastReviewsFrom":
    "Ίσως πάνε μαζί αποσπάσματα προηγούμενων αξιολογήσεων από το {store}: δικές σας, και τυχόν άλλων ανθρώπων ή σε άλλα repository που το review-voice έχει συγχρονίσει εκεί. Η αξιολόγηση καταγράφεται εκεί, κάτω από το {repository}.",
  "reviewVoice.uncommittedChangesAreNotReviewed":
    "Οι αλλαγές χωρίς commit δεν αξιολογούνται. Δεν αναρτάται τίποτα στο GitHub, και οι εντολές του ίδιου του repository δεν εκτελούνται. Οι agent του εκτελούνται με τα όρια του review-voice, όχι με το Tervin Rules.",
  "reviewVoice.reviewVoiceLeftOutA": "Το review-voice άφησε έξω ένα έγγραφο συμβάσεων: {line}",
  "reviewVoice.reviewingAgainst": "Αξιολόγηση του {head} έναντι του {base}, {floor}:{seconds}",
  "reviewVoice.reviewVoiceOnAgainst": "review-voice {version} στο {short} έναντι του {base}",
  "reviewVoice.reviewVoiceLeftNoDiff": "Το review-voice δεν άφησε diff για σύγκριση με εκείνο του φύλλου.",
  "reviewVoice.theDiffReviewVoiceTook":
    "Το diff που πήρε το review-voice δεν είναι εκείνο που έδειξε το φύλλο.",
  "reviewVoice.heldBack": "Παρακρατήθηκε, {verdict}: {reason}",
  "reviewVoice.runInReviewVoicesStore": "Run {runId} στο αποθετήριο του review-voice.",
  "reviewVoice.thereIsNoReportTo": "Δεν υπάρχει αναφορά προς εμφάνιση. {out}",
  "reviewVoice.stoppedAfterSSoThese":
    "Διακόπηκε μετά από {stoppedAfterSecs} s, οπότε αυτά δεν είναι ολόκληρη αξιολόγηση.",
  "reviewVoice.onASignal": "με σήμα",
  "reviewVoice.reviewVoiceExitedSoThis":
    "Το review-voice βγήκε με {exit}, οπότε αυτή δεν είναι ολοκληρωμένη αξιολόγηση. {stderr}",
  "reviewVoice.reviewVoiceRaisedNoFinding": "Το review-voice δεν έθεσε κανένα εύρημα",
  "reviewVoice.raised": "{n} τέθηκαν",
  "reviewVoice.heldBack2": ", {n} παρακρατήθηκαν",
  "rewrite.yourProjectDirectory": "Ο κατάλογος του έργου σας",
  "rewrite.readingTheStashes": "Ανάγνωση των stash.",
  "rewrite.thereIsNoStashIn": "Δεν υπάρχει stash σε αυτό το repository.",
  "rewrite.stashesBelongToTheWhole":
    "Τα stash ανήκουν σε όλο το repository, όποιο checkout κι αν τα έφτιαξε.",
  "rewrite.apply": "Εφαρμογή",
  "rewrite.appliedToAndKept": "Εφαρμόστηκε στο {where}, και κρατήθηκε.",
  "rewrite.pop": "Pop",
  "rewrite.appliedToAndTakenOff":
    "Εφαρμόστηκε στο {where}, και αφαιρέθηκε από τη λίστα. Το git stash store {sha} το επαναφέρει.",
  "rewrite.drop": "Απόρριψη",
  "rewrite.thisTakesOffTheList": "Αυτό αφαιρεί το «{subject}» από τη λίστα χωρίς να το εφαρμόσει.",
  "rewrite.droppedUntilGitCleansUp":
    "Απορρίφθηκε. Μέχρι το git να κάνει εκκαθάριση, το git stash store {sha} το επαναφέρει.",
  "rewrite.pick": "Pick",
  "rewrite.squash": "Squash",
  "rewrite.reword": "Reword",
  "rewrite.drop2": "Drop",
  "rewrite.chooseWhoseCopyOfThe":
    "Επιλέξτε ποιου το αντίγραφο του repo θα γίνει rebase πάνω στον κατάλογο του έργου σας.",
  "rewrite.readingTheCommits": "Ανάγνωση των commit.",
  "rewrite.commitsOfOldestFirstOnto":
    "{n, plural, one {# commit} other {# commit}} του {branch}, από το παλιότερο, πάνω στο {target}, όπου είναι ο κατάλογος του έργου σας.",
  "rewrite.thisCopyOfTheRepo":
    "Αυτό το αντίγραφο του repo, ή ο κατάλογος του έργου σας, μετακινήθηκε από τότε που διαβάστηκαν αυτά τα commit. Ανανεώστε για να τα διαβάσετε ξανά.",
  "rewrite.runTheRebase": "Εκτέλεση του rebase",
  "rewrite.andLeavesOut": "και αφήνει έξω το {dropped}",
  "rewrite.tervinStoresEachNewMessage":
    "Το Tervin αποθηκεύει πρώτα κάθε νέο μήνυμα στο git. Η εντολή το κατονομάζει με το id του.",
  "rewrite.thisRewritesRunItWhen":
    "Αυτό ξαναγράφει το {branch}{dropped}. Εκτελέστε το όταν κανένας agent δεν δουλεύει σε αυτό το αντίγραφο του repo. Το git branch <name> {headSha} επαναφέρει ό,τι αντικατέστησε.{steps}",
  "rewrite.theRebaseStoppedPartwaySettle":
    "Το rebase σταμάτησε στη μέση. Διευθετήστε το στις Συγκρούσεις. {stopped}",
  "rewrite.theRebaseStoppedPartway": "Το rebase σταμάτησε στη μέση.",
  "rewrite.rebasedGitBranchNameBrings":
    "Έγινε rebase. Το git branch <name> {before} επαναφέρει ό,τι αντικατέστησε.",
  "rewrite.chooseWhoseCopyOfThe2": "Επιλέξτε ποιου αντίγραφου του repo τα checkpoint να δείτε.",
  "rewrite.readingTheCheckpoints": "Ανάγνωση των checkpoint.",
  "rewrite.noCheckpointYetOneIs":
    "Δεν υπάρχει ακόμη checkpoint. Λαμβάνεται ένα πριν πάει κάθε prompt στον agent, και μετά από κάθε εντολή που τελειώνει εδώ.",
  "rewrite.takenBeforeEachPromptWent":
    "Λήφθηκαν πριν πάει κάθε prompt στον agent και μετά από κάθε εντολή που τελείωσε εδώ, τα νεότερα πρώτα. Τα αρχεία που αγνοεί το git, και τα repository που έχουν κλωνοποιηθεί μέσα σε αυτό, δεν είναι σε αυτά, και μια αποκατάσταση δεν τα αγγίζει. Σταματήστε τον agent πριν από την αποκατάσταση.",
  "rewrite.restore": "Αποκατάσταση",
  "rewrite.thisPutsTheFilesIn":
    "Αυτό επαναφέρει τα αρχεία σε αυτό το αντίγραφο του repo όπως ήταν εδώ. Τα commit μένουν όπως είναι. Το Tervin πρώτα λαμβάνει ένα checkpoint των αρχείων όπως είναι τώρα, οπότε δεν χάνεται τίποτα.",
  "rewrite.restoredCheckpointHoldsTheFiles":
    "Αποκαταστάθηκε. Το checkpoint {before} κρατά τα αρχεία όπως ήταν, και η αποκατάστασή του τα επαναφέρει.",
  "verdict.currentRole": "{roleName} (τρέχων ρόλος)",
  "verdict.noRole": "Χωρίς ρόλο",
  "verdict.runtimeNotRecorded": "το runtime δεν καταγράφηκε",
  "verdict.runtimeLastRecorded": "{runtimeName} (runtime που καταγράφηκε τελευταία)",
  "verdict.testsReportedInTheOutput":
    ", test που αναφέρθηκαν στην έξοδο της {testsCommand}: {passed} πέρασαν, {failed} απέτυχαν",
  "verdict.noTestRunObserved": ", δεν παρατηρήθηκε εκτέλεση test",
  "verdict.on": "{role} στο {runtime}{tests}",
  "verdict.itsChangeCouldNotBe": "Η αλλαγή του δεν ήταν δυνατό να διαβαστεί",
  "verdict.changedSinceTheBase": "{files} άλλαξαν από τη βάση",
  "verdict.outsideThisProjectsDirectoryWhich":
    "{outside} έξω από τον κατάλογο αυτού του έργου, που μια έγκριση κάνει επίσης merge",
  "verdict.notCommittedWhichAnApproval": "{uncommitted} χωρίς commit, που μια έγκριση δεν κάνει merge",
  "verdict.testsReportedInTheOutput2":
    "Test που αναφέρθηκαν στην έξοδο της {testsCommand}: {passed} πέρασαν, {failed} απέτυχαν",
  "verdict.noTestRunObserved2": "Δεν παρατηρήθηκε εκτέλεση test",
  "verdict.pendingVerdictsCouldNotBe":
    "{failure} Οι εκκρεμείς ετυμηγορίες δεν ήταν δυνατό να ανανεωθούν: {reason}",
  "verdict.approve": "Έγκριση",
  "verdict.approveAndMerge": "Έγκριση και merge",
  "verdict.pickedOnTheVerdictIs": "Το {title} επιλέχθηκε στο {key}. Η ετυμηγορία αφορά τη δουλειά του.",
  "verdict.recordingTheVerdict": "Καταγραφή της ετυμηγορίας",
  "verdict.waitingForGithub": "Αναμονή για το GitHub",
  "verdict.readingPendingVerdicts": "Ανάγνωση εκκρεμών ετυμηγοριών",
  "verdict.chooseTheTaskThisVerdict": "Επιλέξτε το Task που αφορά αυτή η ετυμηγορία",
  "verdict.pickALaneFirst": "Πρώτα επιλέξτε λωρίδα",
  "verdict.thePickedLanesBranchCould": "Το branch της επιλεγμένης λωρίδας δεν ήταν δυνατό να διαβαστεί",
  "verdict.reconcileTheIncompleteLaunchBefore":
    "Συμβιβάστε την ελλιπή εκκίνηση πριν από την Έγκριση και merge",
  "verdict.writeANoteBeforeSend": "Γράψτε μια σημείωση πριν από την Επιστροφή ή την Απόρριψη",
  "verdict.writeTheReasonForApproving": "Γράψτε στη σημείωση τον λόγο για την έγκριση παρά το Unknot",
  "verdict.approvedAtNothingIsMerged": "{key}: Εγκρίθηκε στο {head}. Δεν έγινε merge σε τίποτα.",
  "verdict.approvedGithubHadAlreadyMerged":
    "Εγκρίθηκε. Το GitHub είχε ήδη κάνει merge. Το worktree και το branch κρατούνται.",
  "verdict.approvedAndSquashMergedThe":
    "Εγκρίθηκε και έγινε squash merge. Το worktree και το branch διαγράφηκαν.",
  "verdict.approvedNoWorktreeToDelete": "Εγκρίθηκε. Δεν υπάρχει worktree προς διαγραφή και δεν έγινε merge.",
  "verdict.rejectedAndCancelledAnyWorktree":
    "Απορρίφθηκε και ακυρώθηκε. Τυχόν worktree κρατείται μέχρι την αρχειοθέτηση.",
  "verdict.sentBackToInProgress": "Επιστράφηκε σε εξέλιξη με τη σημείωση ως το επόμενο prompt.",
  "verdict.sentBackToReadyFor":
    "Επιστράφηκε στο «Έτοιμο για agent» με τη σημείωση συνημμένη. Δεν υπάρχει Thread σε αυτό το παράθυρο για να λάβει prompt.",
  "verdict.itsCardSaysWhatBecame": "Η κάρτα του λέει τι έγιναν οι άλλες λωρίδες.",
  "verdict.pickTheLaneThisVerdict":
    "Επιλέξτε τη λωρίδα που αφορά αυτή η ετυμηγορία. Η δουλειά της γίνεται του Task και η επιλογή γίνεται μία φορά.",
  "verdict.rejectNeedsNoPickIt":
    "Η Απόρριψη δεν χρειάζεται επιλογή: σταματά κάθε λωρίδα και κρατά τα worktree τους μέχρι να αρχειοθετηθεί το Task.",
  "verdict.anyVerdictStopsTheOther":
    "Κάθε ετυμηγορία σταματά τις άλλες λωρίδες. Η Έγκριση τότε αφαιρεί τα worktree τους όπου δεν υπάρχει τίποτα χωρίς commit, και κρατά τα branch τους. Τα αρχεία που αγνοεί το git φεύγουν με το worktree.",
  "verdict.reconcileTheIncompleteLaunchBefore2":
    "Συμβιβάστε την ελλιπή εκκίνηση πριν από την Έγκριση και merge. Λείπει η εγγραφή του branch ή του worktree της.",
  "verdict.worktreeRejectKeepsItUntil":
    "Worktree: {worktree}. Η Απόρριψη το κρατά μέχρι την αρχειοθέτηση. Η Έγκριση και merge το διαγράφει, μαζί με το branch του, αφού ολοκληρωθεί το merge.",
  "verdict.noWorktreeToDeleteApprove":
    "Δεν υπάρχει worktree προς διαγραφή. Η Έγκριση καταγράφει την ετυμηγορία χωρίς να κάνει merge.",
  "verdict.or": "{approveLabel} ή",
  "verdict.aRunningThreadWasObserved":
    "Στην τελευταία ανανέωση παρατηρήθηκε ένα Thread που εκτελείται σε αυτό το παράθυρο. Η Επιστροφή ελέγχει ξανά πριν στείλει αυτήν τη σημείωση. {github}Η Απόρριψη του ζητά να σταματήσει.",
  "verdict.noThreadToPromptWas":
    "Στην τελευταία ανανέωση δεν παρατηρήθηκε σε αυτό το παράθυρο Thread που να μπορεί να λάβει prompt. Η Επιστροφή ελέγχει ξανά και επισυνάπτει τη σημείωση στο «Έτοιμο για agent» αν δεν εκτελείται κανένα.",
  "verdict.threadLivenessCoversThisWindow":
    "Η ένδειξη ότι ένα Thread εκτελείται καλύπτει μόνο αυτό το παράθυρο. Ένα Thread κάτω από daemon που αυτό το παράθυρο δεν ξεκίνησε ποτέ δεν παρατηρείται εδώ.",
  "verdict.squashIntoAsReviewLast": "Squash στο {landsOn}, όπως το διάβασε τελευταία το Review",
  "verdict.squashIntoTheProjectsBranch":
    "Squash στο branch του έργου, το οποίο κατονομάζεται εδώ μόλις διαβαστεί η αλλαγή του Task",
  "verdict.perProjectSquashMergeOr":
    "{landsOn}. Οι ρυθμίσεις squash, merge ή rebase ανά έργο δεν έχουν φτιαχτεί ακόμη.",
  "verdict.theCommitMessageUsesThe":
    "Το μήνυμα commit χρησιμοποιεί το κλειδί του Task, τον τίτλο και τη διαθέσιμη απόδοση. Η επεξεργασία του εδώ δεν έχει φτιαχτεί ακόμη.",
  "verdict.theLanesConvergedEveryOne":
    "Οι λωρίδες συνέκλιναν: όλες όσες εκτελέστηκαν έκαναν commit το ίδιο περιεχόμενο",
  "verdict.taskAwaitingVerdict": "Task που περιμένει ετυμηγορία",
  "verdict.chooseATask": "Επιλέξτε Task",
  "verdict.tasksInReview": "Task σε αξιολόγηση",
  "verdict.noGateWasRecordedFor": "Δεν καταγράφηκε gate για αυτό το Task",
  "verdict.sendBack": "Επιστροφή",
  "verdict.reject": "Απόρριψη",
  "runs.theRunsCouldNotBe": "Τα run δεν ήταν δυνατό να διαβαστούν",
  "runs.readRunsAgain": "Νέα ανάγνωση των run",
  "runs.noRunsMatchThisPage": "Κανένα run δεν ταιριάζει σε αυτήν τη σελίδα",
  "runs.showNewestRuns": "Εμφάνιση των νεότερων run",
  "runs.newTabInTheCommand": "Η Νέα καρτέλα στην παλέτα εντολών",
  "runs.opensAShellItsFinished": "ανοίγει ένα shell. Οι εντολές του που τελείωσαν εμφανίζονται εδώ.",
  "runs.theTraceCouldNotBe": "Το ίχνος δεν ήταν δυνατό να διαβαστεί",
  "runs.readTraceAgain": "Νέα ανάγνωση του ίχνους",
  "runCheckpoints.passed": "{passed} πέρασαν",
  "runCheckpoints.failed": "{failed} απέτυχαν",
  "runCheckpoints.theSameFilesAsThe": "Τα ίδια αρχεία με το commit σε checkout",
  "runCheckpoints.unchangedSinceTheCheckpointBefore": "Αμετάβλητο από το προηγούμενο checkpoint",
  "runCheckpoints.sinceTheCheckpointBefore": "{changed} από το προηγούμενο checkpoint",
  "runCheckpoints.checkpointsOnRun": "Checkpoint στο run_{thread}",
  "runCheckpoints.readingTheCheckpoints": "Ανάγνωση των checkpoint.",
  "runCheckpoints.noCheckpointsYetOneIs":
    "Δεν υπάρχουν ακόμη checkpoint. Λαμβάνεται ένα μετά από κάθε εντολή που τελειώνει στο αντίγραφο του repo αυτού του Thread.",
  "runCheckpoints.tervinHoldsNoCheckpointOf":
    "Το Tervin δεν κρατά checkpoint των εντολών αυτού του Thread. Λαμβάνονται μόνο για agent με δικό του αντίγραφο του repo, και χάνονται όταν αφαιρεθεί εκείνο το αντίγραφο.",
  "runs.you": "Εσείς",
  "runs.sidecarTervinStarted": "{name} (sidecar που ξεκίνησε το Tervin)",
  "runs.extensionsProgram": "{id} (πρόγραμμα επέκτασης)",
  "runs.notKnown": "άγνωστο",
  "runs.anActorThisBuildCannot": "δράστης που αυτή η έκδοση δεν μπορεί να διαβάσει",
  "runs.notObserved": "δεν παρατηρήθηκε",
  "runs.rowsCheckedEverySealAgreed": "Ελέγχθηκαν {checked} γραμμές. Κάθε σφραγίδα συμφώνησε.",
  "runs.firstBrokenSealRowRun":
    "Πρώτη σπασμένη σφραγίδα: γραμμή {atSeq}, Run {runId}. Ελέγχθηκαν {checked} γραμμές. {detail}",
  "runs.cannotReadRowRunRows":
    "Δεν μπορεί να διαβαστεί η γραμμή {atSeq}, Run {runId}. Ελέγχθηκαν {checked} γραμμές. {detail}",
  "runs.theEndDoesNotMatch": "Το τέλος δεν ταιριάζει: {detail}. Ελέγχθηκαν {checked} γραμμές.",
  "runs.sealCannotDecideAtRow":
    "Η σφραγίδα δεν μπορεί να κριθεί στη γραμμή {atSeq}, Run {runId}. Ελέγχθηκαν {checked} γραμμές. {detail}",
  "runs.theTraceCouldNotBe2": "Το ίχνος δεν ήταν δυνατό να αντιγραφεί: {reason}",
  "runs.theChainCouldNotBe": "Η αλυσίδα δεν ήταν δυνατό να ελεγχθεί: {reason}",
  "runs.runsRecordWhatHappenedThread":
    "Τα run καταγράφουν τι συνέβη. Τα συμβάντα Thread δείχνουν τι παρατηρήθηκε.",
  "runs.thisPageReachedItsLimit": ", αυτή η σελίδα έφτασε στο όριό της, οπότε ίσως μένουν περισσότερα",
  "runs.rowsReadNewestFirst": "{n} γραμμές διαβάστηκαν, οι νεότερες πρώτες{runs}.",
  "runs.traceCopiedAsMarkdown": "Το ίχνος αντιγράφηκε ως Markdown.",
  "runs.theClipboardRefusedTheTrace": "Το πρόχειρο αρνήθηκε το ίχνος.",
  "runs.copiedAsAnUnsignedIn":
    "Αντιγράφηκε ως μη υπογεγραμμένο in-toto statement. Αυτό δεν είναι υπογραφή: όποιος μπορεί να ξαναγράψει όλο το αρχείο μπορεί να ξαναγράψει και την αλυσίδα μαζί του.",
  "runs.theClipboardRefusedTheStatement": "Το πρόχειρο αρνήθηκε το statement.",
  "settings.typeACommandLineTo": "Πληκτρολογήστε πρώτα μια γραμμή εντολής για δοκιμή.",
  "about.theAgentNativeTerminalWorkspace": "Ο χώρος εργασίας terminal φτιαγμένος για agent.",
  "about.version": "Έκδοση {version}",
  "about.workspaceDatabaseBlocksEventsAnd":
    "Η βάση δεδομένων του χώρου εργασίας, τα Block, τα συμβάντα και το αρχείο ελέγχου αποθηκεύονται τοπικά.",
  "about.noTelemetryNoCloudSync": "Χωρίς τηλεμετρία. Χωρίς συγχρονισμό cloud. Χωρίς λογαριασμό.",
  "about.tervinItselfReachesTheNetwork":
    "Το ίδιο το Tervin φτάνει στο δίκτυο μόνο στα σημεία που απαριθμεί το SECURITY.md, το καθένα με όσα μεταφέρει. Ένας agent που εκτελείτε είναι ξεχωριστό πρόγραμμα και συνδέεται στον δικό του πάροχο. Για κάθε HTTP server MCP που ενεργοποιείτε, το Tervin δίνει σε συμβατό agent ACP το URL και τις κεφαλίδες, μαζί με τυχόν bearer token. Ο agent συνδέεται στον server.",
  "agents.tervinDidNotFindThe":
    "Το Tervin δεν βρήκε το {displayName}. Η σημείωση πιο κάτω λέει πώς να το εγκαταστήσετε.",
  "agents.tervinFoundReadyToStart":
    "Το Tervin βρήκε το {displayName} έτοιμο να ξεκινήσει. Η ανακάλυψη δεν εκτελεί γύρο, οπότε αυτό δεν αποδεικνύει ότι λειτουργεί.",
  "agents.tervinFoundAndItIs":
    "Το Tervin βρήκε το {displayName}, και δεν είναι έτοιμο. Η σημείωση πιο κάτω λέει γιατί.",
  "agents.duplicateId": "διπλό id: {shadowedProfileNote}",
  "agents.sharedAccount": "κοινός λογαριασμός",
  "agents.aVariableShownAs": "Μια μεταβλητή που εμφανίζεται ως",
  "agents.isReadFromTheEnvironment":
    "διαβάζεται από το περιβάλλον όπου εκκινήθηκε το Tervin. Το Tervin δεν αποθηκεύει την τιμή της. Αν δεν έχει οριστεί εκεί, το Thread δεν ξεκινά και λέει ποια λείπει.",
  "agents.profilesLiveIn": "Τα προφίλ βρίσκονται στον",
  "agents.theTervinConfigDirectory": "κατάλογο διαμόρφωσης του Tervin",
  "agents.andAnEditThatDoes":
    ", και μια επεξεργασία που δεν αναλύεται αναφέρεται, ενώ τα φορτωμένα προφίλ μένουν σε χρήση.",
  "agents.mcpServersForAcpAgents": "Οι server MCP για agent ACP βρίσκονται στο",
  "agents.readByEachSessionAs": ", και τους διαβάζει κάθε συνεδρία όταν ξεκινά.",
  "agents.addProfile": "Προσθήκη προφίλ",
  "agents.lookingForInstalledAgents": "Αναζήτηση εγκατεστημένων agent…",
  "agents.tervinGates": "Ελέγχει το Tervin",
  "agents.observed2": "Παρατηρήθηκε",
  "agents.theListsBelowAreThings":
    "Οι λίστες πιο κάτω είναι πράγματα που συνέβησαν, και ένα runtime χωρίς κανένα από τα δύο απουσιάζει αντί να εμφανίζεται ως μηδέν.",
  "agents.supportedWhereARuntimeSupports":
    "Υποστηρίζεται όπου το υποστηρίζει ένα runtime, και δεν απαιτείται πουθενά: το δικό του gate αδειών, το σχέδιο και τα συμβάντα εργαλείων του Tervin δεν ταξιδεύουν πάνω από MCP.",
  "agents.channelRelay": "Αναμετάδοση καναλιού {level}: {channelRelay}",
  "agents.servers": "{n} server",
  "agents.n1ToolInTheSession": "1 εργαλείο στη συνεδρία",
  "agents.toolsInTheSession": "{tools} εργαλεία στη συνεδρία",
  "agents.mcpServersForAcpAgents2": "Οι server MCP για agent ACP ρυθμίζονται στο",
  "agents.whichEachSessionReadsAs":
    ", το οποίο διαβάζει κάθε συνεδρία όταν ξεκινά. Ένας server εμφανίζεται πιο πάνω μόλις τον αναφέρει μια συνεδρία.",
  "agents.notSupported": "δεν υποστηρίζεται",
  "agents.askingTheHostWhetherThe": "Ερώτηση στον host αν ο server MCP είναι ενεργός…",
  "agents.add": "Προσθέστε το",
  "agents.asAnMcpServerIn":
    "ως server MCP στη διαμόρφωση του agent σας. Δεν ακούει τίποτα μέχρι να το ξεκινήσει ένας agent: κανένα socket και καμία θύρα, μόνο το stdin και το stdout εκείνης της διεργασίας.",
  "agents.askingTheHostWhetherProject": "Ερώτηση στον host αν παρέχονται οι σημειώσεις έργου…",
  "agents.askingTheHostWhetherPassages": "Ερώτηση στον host αν παρέχονται αποσπάσματα αρχείων έργου…",
  "agents.askingTheHostWhetherExternal": "Ερώτηση στον host αν ο εξωτερικός έλεγχος είναι ενεργός…",
  "agents.noSocketIsBoundSo":
    "Δεν έχει δεσμευτεί socket, οπότε το tervin ctl δεν έχει με τι να συνδεθεί. Τα δύο ρήματα AppleScript απαντούν ακόμη στα προγράμματα που δέχεται η επιλογή πιο κάτω. Απενεργοποιήστε το για να κλείσουν, ή απενεργοποιήστε και ενεργοποιήστε το ξανά για νέα προσπάθεια του socket.",
  "agents.messages": "{n} μηνύματα",
  "agents.mostRecent": "Πιο πρόσφατο, {row}",
  "agents.hideMessage": "Απόκρυψη μηνύματος",
  "agents.showMessage": "Εμφάνιση μηνύματος",
  "agents.noMessageBodyWasKept": "Δεν κρατήθηκε σώμα μηνύματος",
  "agents.partsOfThisMessageWere":
    "Μέρη αυτού του μηνύματος αφαιρέθηκαν πριν αποθηκευτεί. Ό,τι ακολουθεί δεν είναι ολόκληρο όσα έστειλε το runtime.",
  "agents.reading": "Ανάγνωση…",
  "agents.nothingIsStoredUnderThis":
    "Δεν υπάρχει αποθηκευμένο τίποτα κάτω από τον δείκτη αυτού του συμβάντος. Είτε ο adapter δεν κράτησε σώμα μαζί του, είτε η διατήρηση το έχει ήδη αφαιρέσει.",
  "agents.checking": "Έλεγχος…",
  "agents.add2": "Προσθήκη",
  "agents.theEndpointIsBeingChecked": "Το endpoint ελέγχεται.",
  "agents.aNameAndAnAddress": "Χρειάζονται όνομα και διεύθυνση.",
  "agents.theNameAndAddressAre": "Το όνομα και η διεύθυνση γράφονται στο agents.toml, με το",
  "agents.addedIfYouLeaveIt":
    "να προστίθεται αν το παραλείψετε, ώστε το endpoint να επιβιώνει από μια επανεκκίνηση. Το τρίτο πεδίο είναι το όνομα μιας μεταβλητής περιβάλλοντος, όχι ένα κλειδί: η τιμή της διαβάζεται από το περιβάλλον όπου εκκινήθηκε το Tervin και δεν γράφεται ποτέ στον δίσκο. Αν δεν έχει οριστεί, η γραμμή Local στους Παρόχους μοντέλων το λέει και την κατονομάζει.",
  "agents.added": "Προστέθηκε το {displayName}{discovery}.",
  "agents.adding": "Προσθήκη…",
  "agents.theAgentIsBeingAdded": "Ο agent προστίθεται.",
  "agents.aNameAndACommand": "Χρειάζονται όνομα και εντολή.",
  "appearance.block": "Μπλοκ",
  "appearance.underline": "Υπογράμμιση",
  "appearance.bar": "Μπάρα",
  "appearance.full16ColourTerminalPalettes":
    "Παρέχονται {n} πλήρεις παλέτες terminal 16 χρωμάτων, μαζί με όσες γράψετε. Το θέμα πιο πάνω δεν τις αλλάζει.",
  "appearance.weakest1": "η πιο αδύναμη {ratio}:1",
  "appearance.newPalette": "Νέα παλέτα",
  "appearance.edit": "Επεξεργασία του {name}",
  "appearance.toChangeAPaletteYou": "Για να αλλάξετε μια παλέτα που γράψατε, πρώτα εφαρμόστε την.",
  "appearance.startsFromTheAppliedPalette":
    "Ξεκινά από την παλέτα που εφαρμόζεται. Εισαγάγετε ένα αρχείο παλέτας μέσα από τον επεξεργαστή.{appliedIsCustom}",
  "appearance.ifTheFourGlyphsAfter":
    "Αν τα τέσσερα σύμβολα μετά τα βέλη φαίνονται ως κουτιά, η επιλεγμένη γραμματοσειρά δεν είναι Nerd Font.",
  "appearance.sizePx": "Μέγεθος · {fontSize}px",
  "appearance.lineHeight": "Ύψος γραμμής · {lineHeight}",
  "appearance.dimInactivePanes": "Ξεθώριασμα ανενεργών πλαισίων · {inactivePaneDim}",
  "appearance.panesWithoutTheKeyboardFade":
    "Τα πλαίσια χωρίς το πληκτρολόγιο ξεθωριάζουν προς το φόντο του terminal, σταματώντας στο {round}% ώστε το σημάδι ενός κουδουνιού στο περίγραμμα να μένει ορατό.",
  "appearance.scrollbackLines": "Scrollback · {scrollback} γραμμές",
  "appearance.rowsEachPaneKeepsIn":
    "Γραμμές που κρατά κάθε πλαίσιο στη μνήμη όσο υπάρχει. Η Εύρεση και η Αναζήτηση παντού τις διαβάζουν όλες.",
  "appearance.measuredByGraphemeCluster": "Μετριέται κατά grapheme cluster",
  "appearance.measuredOneCharacterAtA": "Μετριέται έναν χαρακτήρα κάθε φορά",
  "appearance.drawsAFlagASkin":
    "Σχεδιάζει μια σημαία, έναν τόνο δέρματος ή μια οικογένεια ZWJ ως έναν χαρακτήρα δύο κελιών.",
  "appearance.commandColours": "Χρώματα εντολής",
  "appearance.colourTheCommandAsYou": "Χρωματισμός της εντολής καθώς την πληκτρολογείτε",
  "appearance.inZshAndBashUnless":
    "Σε zsh και bash, εκτός αν το shell σας χρωματίζει ήδη τη γραμμή. Στο zsh ένα πρόγραμμα που δεν υπάρχει παίρνει διακεκομμένη υπογράμμιση. Όπου το Tervin δεν μπορεί να καταλάβει, δεν σχεδιάζεται τίποτα. Δεν στέλνεται τίποτα στο shell.",
  "appearance.onForInterfaceText": "Ενεργά για το κείμενο του περιβάλλοντος",
  "appearance.off": "Ανενεργό",
  "appearance.onInTheTerminalGrid": "Ενεργά στο πλέγμα του terminal",
  "appearance.offInTheTerminalGrid": "Ανενεργά στο πλέγμα του terminal",
  "appearance.joinsAndTheLikeIn":
    "Ενώνει τα => != και τα παρόμοια στα πλαίσια, όπου η γραμματοσειρά τα σχεδιάζει ως ένα σύμβολο.",
  "appearance.reopeningTheLastSession": "Άνοιγμα ξανά της τελευταίας συνεδρίας",
  "appearance.startingWithOneEmptyPane": "Έναρξη με ένα άδειο πλαίσιο",
  "appearance.inMemoryOnlyNeverOn":
    "Μόνο στη μνήμη, ποτέ στον δίσκο, με όριο {pASTEHISTORYCAP} καταχωρίσεις και αδειάζει τη στιγμή που το απενεργοποιείτε. Όχι το ιστορικό του πρόχειρου του συστήματος: το Tervin δεν μπορεί να το διαβάσει.",
  "appearance.keepingTheLast": "Διατηρούνται οι τελευταίες {pASTEHISTORYCAP}",
  "appearance.keepingNothing": "Δεν διατηρείται τίποτα",
  "appearance.motionFollowsSystemSettingsAccessibility":
    "Η κίνηση ακολουθεί τις Ρυθμίσεις συστήματος → Προσβασιμότητα → Οθόνη → Μείωση κίνησης. Η κίνηση του ίδιου ενός προγράμματος στο terminal δεν επηρεάζεται: το Tervin δεν επεξεργάζεται την έξοδό του.",
  "appearance.tabs": "Καρτέλες",
  "appearance.newTerminal": "Νέο terminal",
  "appearance.newTab": "Νέα καρτέλα",
  "appearance.newPane": "Νέο πλαίσιο",
  "appearance.newWindow": "Νέο παράθυρο",
  "appearance.fileExplorer": "Εξερευνητής αρχείων",
  "appearance.left": "αριστερά",
  "appearance.right": "δεξιά",
  "appearance.clickingAFileOpensIt": "Ένα κλικ σε αρχείο το ανοίγει σε πίνακα.",
  "appearance.copyPath": "Αντιγραφή διαδρομής",
  "appearance.besideTheNameTypesThe":
    "δίπλα στο όνομα πληκτρολογεί τη διαδρομή, σε εισαγωγικά shell, στην προτροπή του εστιασμένου πλαισίου χωρίς Return.",
  "appearance.theFallbackRecordHasBeen":
    "Η καταγραφή εφεδρικής λύσης καθαρίστηκε, αλλά ο renderer είναι ακόμη καρφιτσωμένος σε {renderer}. Επιλέξτε Αυτόματο πιο κάτω για να αφήσετε το Tervin να ξαναδοκιμάσει το WebGL.",
  "appearance.tryTheFastRendererAgain": "Νέα δοκιμή του γρήγορου renderer",
  "appearance.use": "Χρήση",
  "appearance.untilTheyHaveBeenOut": "μέχρι να έχουν μείνει εκτός θέας για ένα λεπτό",
  "appearance.rendererPinnedToPanesOpened":
    "Ο renderer είναι καρφιτσωμένος σε {renderer}. Τα πλαίσια που ανοίγουν από τώρα τον χρησιμοποιούν. Όσα είναι ήδη ανοιχτά κρατούν τον renderer που συνέδεσαν{mode}.",
  "boardrules.tervinCouldNotReadThis":
    "Το Tervin δεν μπόρεσε να διαβάσει τους κανόνες board αυτού του έργου, οπότε δεν εμφανίζεται κανένας. {unread}",
  "boardrules.noBoardRulesInThis": "Δεν υπάρχουν κανόνες board σε αυτό το έργο",
  "boardrules.addRule": "Προσθήκη κανόνα",
  "boardrules.chooseTheTwoStatusesBelow":
    "Επιλέξτε τις δύο καταστάσεις πιο κάτω. Η Προσθήκη κανόνα αποθηκεύει εκείνο το ζεύγος, ενεργοποιημένο.",
  "boardrules.board": "board",
  "boardrules.whenATaskMovesInto": "Όταν ένα Task μετακινείται σε",
  "boardrules.moveItTo": "μετακίνησή του σε",
  "boardrules.moveItTo2": "Μετακίνησή του σε",
  "checks.checkName": "Έλεγχος {n}, όνομα",
  "checks.checkCommand": "Έλεγχος {n}, εντολή",
  "checks.runCheckEarlier": "Εκτέλεση του ελέγχου {n} νωρίτερα",
  "checks.runEarlier": "Εκτέλεση νωρίτερα",
  "checks.removeCheck": "Αφαίρεση του ελέγχου {n}",
  "checks.remove": "Αφαίρεση",
  "checks.addCheck": "Προσθήκη ελέγχου",
  "checks.saveChecks": "Αποθήκευση ελέγχων",
  "fromotherterminals.on": "{name} στο {keys}",
  "hostdisconnect.wait": "Αναμονή",
  "hostdisconnect.pauseTheRun": "Παύση του run",
  "hostdisconnect.whileNoOneIsAttached": "Όσο κανείς δεν είναι συνδεδεμένος σε run στο {alias}",
  "hostdisconnect.stopsTheAgentWithSigstop":
    "Σταματά τον agent με SIGSTOP όταν αποσυνδέεται ο τελευταίος client και τον συνεχίζει στη σύνδεση. Ένα αίτημα σε εξέλιξη μπορεί να χαθεί. Ένα κλειστό καπάκι μετράει μόνο μόλις το καταλάβει ο host: ίσως ώρες.",
  "hostdisconnect.tervinSetsNothingThereWhere":
    "Το Tervin δεν ορίζει τίποτα εκεί: όπου το CLI του agent ρωτά, η ερώτησή του περιμένει στο πλαίσιό του μέχρι να συνδεθείτε ξανά. Οι δικές του ρυθμίσεις στον host, που το Tervin δεν διαβάζει, μπορούν να τον αφήσουν να ενεργεί χωρίς να ρωτήσει.",
  "hostdisconnect.aStandingDenyOnlyPolicy":
    "Μια μόνιμη πολιτική μόνο απόρριψης στον host δεν έχει φτιαχτεί: χρειάζεται αξιολογημένο σχέδιο. Θα ήταν ένας δεύτερος αξιολογητής κανόνων σε υπολογιστή που το Tervin δεν ελέγχει.",
  "integrations.gaveNoAnswer": "δεν έδωσε απάντηση",
  "isolation.worktree": "Worktree",
  "isolation.container": "Container",
  "isolation.savingTheImagesIdIs": "Αποθήκευση: το id του image διαβάζεται από το docker.",
  "isolation.checkingShortContainersStartAnd":
    "Έλεγχος: σύντομα container ξεκινούν και αφαιρούνται, μέσα σε 75 δευτερόλεπτα.",
  "isolation.noTerminalPaneIsOpen":
    "Δεν είναι ανοιχτό πλαίσιο terminal όπου να πληκτρολογηθεί η γραμμή build.",
  "isolation.theFocusedPaneIsOn":
    "Το εστιασμένο πλαίσιο είναι σε άλλο υπολογιστή, και το αρχείο αυτού του έργου δεν υπάρχει εκεί.",
  "isolation.thisProjectsPathHoldsA":
    "Η διαδρομή αυτού του έργου περιέχει εισαγωγικό ή ανάστροφη κάθετο, που τα shell βάζουν σε εισαγωγικά διαφορετικά, οπότε δεν πληκτρολογείται γραμμή.",
  "isolation.theFocusedPaneHasNo": "Το εστιασμένο πλαίσιο δεν έχει shell όπου να πληκτρολογηθεί.",
  "isolation.readingDockerNoContainerIs": "Ανάγνωση του docker. Δεν ξεκινά κανένα container.",
  "isolation.defaultTier": "Προεπιλεγμένη βαθμίδα",
  "isolation.containerImage": "Image container",
  "isolation.imageTag": "Ετικέτα image",
  "isolation.mounts": "Mount",
  "isolation.dockerAndRunsc": "docker και runsc",
  "isolation.save": "Αποθήκευση",
  "isolation.savedForThisProjectIn": "Αποθηκεύτηκε για αυτό το έργο στο isolation.toml.",
  "isolation.theOpenProjectIsNot":
    "Το ανοιχτό έργο δεν είναι ακόμη γνωστό, οπότε δεν υπάρχει πού να αποθηκευτεί.",
  "isolation.checkTheImage": "Έλεγχος του image",
  "isolation.runsTheChosenProfilesAgent":
    "Εκτελεί τον agent του επιλεγμένου προφίλ με --version, και μετά ένα container παρατήρησης, το καθένα με τις δικές του επιλογές μιας εκκίνησης. Δεν γίνεται pull σε τίποτα.",
  "isolation.profileToCheck": "Προφίλ προς έλεγχο",
  "isolation.selectAProfile": "Επιλέξτε προφίλ",
  "isolation.profiles": "Προφίλ",
  "isolation.selectAProfileToCheck": "Επιλέξτε ένα προφίλ για να ελέγξετε τον agent του στο image.",
  "isolation.check": "Έλεγχος",
  "isolation.saveRecordsYourConsentTo":
    "Η Αποθήκευση καταγράφει τη συγκατάθεσή σας για ακριβώς το κείμενο πιο κάτω, SHA-256 {digest}, και καρφιτσώνει το image {tag}.",
  "isolation.thisProjectsOwnFileSha":
    "Το αρχείο του ίδιου του έργου, SHA-256 {digest}. Διαβάστε το, κάντε το build και μετά χρησιμοποιήστε το. Το «Δημιουργία image» πληκτρολογεί τη γραμμή docker στο terminal σας και δεν πατά Return.",
  "isolation.buildImage": "Δημιουργία image",
  "isolation.useThisFile": "Χρήση αυτού του αρχείου",
  "isolation.theTextOfTervinDockerfile": "Το κείμενο του .tervin/Dockerfile",
  "keyboard.commandsYouStoppedTervinSuggesting":
    "Εντολές που σταματήσατε το Tervin να προτείνει, σε κάθε έργο.",
  "keyboard.commandsNotSuggested": "Εντολές που δεν προτείνονται",
  "keyboard.suggestAgain": "Να προτείνεται ξανά η {command}",
  "keyboard.suggestAgain2": "Να προτείνεται ξανά",
  "keyboard.eitherOptionKeySendsMeta":
    "Και τα δύο πλήκτρα Option στέλνουν Meta, οπότε το ⌥B πηγαίνει μια λέξη πίσω στο shell.",
  "keyboard.leftOptionSendsMetaRight":
    "Το αριστερό Option στέλνει Meta. Το δεξί Option πληκτρολογεί τον χαρακτήρα που βάζει εκεί η διάταξή σας.",
  "keyboard.rightOptionSendsMetaLeft":
    "Το δεξί Option στέλνει Meta. Το αριστερό Option πληκτρολογεί τον χαρακτήρα που βάζει εκεί η διάταξή σας.",
  "keyboard.optionTypesTheCharacterYour":
    "Το Option πληκτρολογεί τον χαρακτήρα που βάζει εκεί η διάταξή σας. Κανένα πλήκτρο δεν στέλνει Meta.",
  "keyboard.pressTheChordForThe": "Πατήστε τον συνδυασμό για το καθολικό hotkey. Το Escape ακυρώνει.",
  "keyboard.pressTheChordForThe2": "Πατήστε τον συνδυασμό για το γρήγορο terminal. Το Escape ακυρώνει.",
  "keyboard.isAlsoHereAChord":
    "Το {chord} είναι επίσης το {shadowed} εδώ. Ένας συνδυασμός που κρατά το λειτουργικό σύστημα παραδίδεται στο Tervin ως το hotkey όπου κι αν πατηθεί, οπότε εκείνη η σύνδεση πλήκτρου σταματά να του απαντά.",
  "keyboard.theHostCouldNotBe": "Ο host δεν ήταν δυνατό να ερωτηθεί: {unreadable}",
  "keyboard.readingTheSetting": "Ανάγνωση της ρύθμισης…",
  "keyboard.notSet": "Δεν έχει οριστεί",
  "keyboard.isStoredAndThisBuild":
    "Το {accelerator} είναι αποθηκευμένο και αυτή η έκδοση δεν μπορεί να το διαβάσει. Καθαρίστε το ή καταγράψτε άλλο συνδυασμό.",
  "keyboard.registeredWithTheSystem": "καταχωρισμένο στο σύστημα",
  "keyboard.notRegistered": "δεν έχει καταχωριστεί",
  "keyboard.cancel": "Ακύρωση",
  "keyboard.record": "Καταγραφή",
  "keyboard.clear": "Καθαρισμός",
  "keyboard.registeredMeansTheSystemTook":
    "«Καταχωρισμένο» σημαίνει ότι το σύστημα δέχτηκε την καταχώριση. Δεν αποδεικνύει ότι ο συνδυασμός φτάνει. Πατήστε το μία φορά από άλλη εφαρμογή για να το ξέρετε.",
  "keyboard.collidesWithALoneChord":
    "Το {keys} συγκρούεται με το {rivals}: ένας μοναχικός συνδυασμός απαντά πριν μπορέσει να αρχίσει μια ακολουθία που ξεκινά με αυτόν, οπότε ένα από τα δύο δεν θα ενεργοποιούνταν ποτέ. Δεν αποθηκεύτηκε τίποτα. Καταγράψτε άλλα πλήκτρα ή αλλάξτε πρώτα τη σύνδεση της άλλης ενέργειας.",
  "keyboard.isAlreadyTwoBindingsOn":
    "Το {keys} είναι ήδη το {rivals}. Δύο συνδέσεις στα ίδια πλήκτρα στο ίδιο πεδίο εφαρμογής επιλύονται με τη σειρά της λίστας, που δεν είναι κάτι που βλέπετε, οπότε δεν αποθηκεύτηκε τίποτα. Καταγράψτε άλλα πλήκτρα ή αλλάξτε πρώτα τη σύνδεση εκείνης της ενέργειας.",
  "keyboard.fallsThroughToTheProgram": "Περνά στο πρόγραμμα όταν δεν υπάρχει τίποτα να κάνει.",
  "keyboard.isNotAnActionThis":
    "Το {action} δεν είναι ενέργεια που εκτελεί αυτή η έκδοση, οπότε αυτά τα πλήκτρα δεν κάνουν τίποτα. Η αφαίρεση της γραμμής αλλάζει μόνο ό,τι είναι αποθηκευμένο.",
  "keyboard.remove": "Αφαίρεση",
  "keyboard.takesAnArgument": "Δέχεται όρισμα",
  "keyboard.stockActions": "Βασικές ενέργειες",
  "keyboard.scope": "Πεδίο εφαρμογής",
  "keyboard.twoChordSequence": "Ακολουθία δύο συνδυασμών",
  "keyboard.fallThroughWhenThereIs": "Να περνά όταν δεν υπάρχει τίποτα να γίνει",
  "keyboard.recordSequence": "Καταγραφή ακολουθίας",
  "keyboard.recordChord": "Καταγραφή συνδυασμού",
  "keyboard.addBinding": "Προσθήκη σύνδεσης",
  "keyboard.pendingPressTheSecondChord":
    "{firstChord} σε εκκρεμότητα. Πατήστε τον δεύτερο συνδυασμό: μπορεί να είναι σκέτο πλήκτρο, που διαβάζεται μόνο όσο κρατείται ο πρώτος. Το Escape ακυρώνει.",
  "keyboard.optionAsMeta": "Option ως Meta",
  "keyboard.both": "Και τα δύο",
  "keyboard.left": "Αριστερό",
  "keyboard.right": "Δεξί",
  "keyboard.neither": "Κανένα",
  "keyboard.completions": "Συμπληρώσεις",
  "keyboard.showCompletions": "Εμφάνιση συμπληρώσεων",
  "keyboard.eOnly": "Μόνο με ⌘E",
  "keyboard.onTab": "Με Tab",
  "keyboard.whileTyping": "Κατά την πληκτρολόγηση",
  "keyboard.inlineSuggestions": "Ενσωματωμένες προτάσεις",
  "keyboard.suggestFromThisProjectsHistory": "Προτάσεις από το ιστορικό αυτού του έργου",
  "keyboard.drawsTheRestOfA":
    "Σχεδιάζει το υπόλοιπο μιας εντολής που εκτελέστηκε σε αυτό το έργο, αχνά μετά τον δρομέα σε προτροπή που σημείωσε το shell. Δεν πληκτρολογείται τίποτα μέχρι να πατήσετε το πλήκτρο αποδοχής, και δεν προσφέρεται τίποτα από άλλο έργο.",
  "keyboard.acceptASuggestionWith": "Αποδοχή πρότασης με",
  "keyboard.end": "End",
  "keyboard.theKeyTypesTheSuggestion":
    "Το πλήκτρο πληκτρολογεί την πρόταση μόνο όσο σχεδιάζεται μία. Αλλιώς φτάνει στο shell όπως πάντα. Οι συνδυασμοί που παίρνουν μία λέξη και σταματούν μια πρόταση είναι στο «Σε πλαίσιο terminal», πιο κάτω.",
  "keyboard.askYourShellWhenHistory": "Ερώτηση στο shell σας όταν το ιστορικό δεν έχει τίποτα",
  "keyboard.atAPauseTervinAsks":
    "Σε μια παύση, το Tervin ρωτά ένα shell που ξεκινά σε αυτόν τον φάκελο τι συμπληρώνει τη λέξη, χωρίς δίκτυο. Τα script συμπλήρωσής σας εκτελούνται χωρίς πάτημα πλήκτρου, και μπορούν να εκτελέσουν προγράμματα εκεί. Ποτέ για άλλον υπολογιστή.",
  "keyboard.needsTheSuggestionsAboveTo": "Χρειάζεται να είναι ενεργές οι προτάσεις πιο πάνω.",
  "keyboard.notBound": "Χωρίς σύνδεση πλήκτρου",
  "keyboard.noDefault": "Χωρίς προεπιλογή",
  "keyboard.default": "Προεπιλογή {keys}",
  "keyboard.pressTheChordForEscape": "Πατήστε τον συνδυασμό για το {label}. Το Escape ακυρώνει.",
  "keyboard.isTwoActionsOnOne":
    "Το {keys} είναι το {rivals}. Δύο ενέργειες σε έναν συνδυασμό στο ίδιο πεδίο εφαρμογής επιλύονται με τη σειρά της λίστας, που δεν είναι κάτι που βλέπετε, οπότε αυτό δεν αποθηκεύεται μέχρι να απαντήσετε.",
  "keyboard.recordADifferentChord": "Καταγραφή άλλου συνδυασμού",
  "keyboard.areNowUnbound": "{names} {n, plural, one {δεν έχει πια} other {δεν έχουν πια}} σύνδεση πλήκτρου.",
  "keyboard.takeIt": "Να το πάρει",
  "keyboard.reset": "Επαναφορά",
  "keyboard.onlyTheRowsYouChange":
    "Αποθηκεύονται μόνο οι γραμμές που αλλάζετε. Οι υπόλοιπες ακολουθούν τις προεπιλογές του Tervin. Ένας συνδυασμός στον οποίο δεν απαντά το Tervin φτάνει στο πρόγραμμα στο πλαίσιο ανέπαφος.",
  "keyboard.resetEverything": "Επαναφορά όλων",
  "keyboard.keepThem": "Να μείνουν",
  "keyboard.resetAllKeybindings": "Επαναφορά όλων των συνδέσεων πλήκτρων",
  "macos.built": "Φτιαγμένο",
  "macos.partly": "Εν μέρει",
  "macos.absent": "Απόν",
  "macos.tervinCouldNotReadWhat":
    "Το Tervin δεν μπόρεσε να διαβάσει ποια είναι η ενσωμάτωσή του με το macOS, οπότε δεν εμφανίζεται τίποτα εδώ. Αυτό δεν λέει τίποτα για το ποια μέρη λειτουργούν. {unread}",
  "macos.readingWhatThisBuildDoes": "Ανάγνωση του τι κάνει αυτή η έκδοση στο macOS…",
  "macos.openAppearance": "Άνοιγμα της Εμφάνισης",
  "macos.requireAFingerprint": "Να απαιτείται δακτυλικό αποτύπωμα",
  "macos.thisMacReportsItCannot": "αυτός ο Mac αναφέρει ότι δεν μπορεί να ζητήσει δακτυλικό αποτύπωμα",
  "macos.notifyMe": "Να ειδοποιούμαι",
  "macos.thisIsOnAndThis":
    "Αυτό είναι ενεργό και αυτός ο Mac δεν μπορεί να ρωτήσει, οπότε κάθε έγκριση High και Critical απορρίπτεται, δεν επιβεβαιώνεται. Δεν εκτελέστηκε τίποτα και δεν χάθηκε αίτημα. Απενεργοποιήστε το για να τις απαντάτε ξανά στο φύλλο έγκρισης.",
  "quickterminal.windowOfTheWidth": "Παράθυρο γρήγορου terminal · {round}% του πλάτους της οθόνης",
  "quickterminal.windowOfTheHeight": "Παράθυρο γρήγορου terminal · {round}% του ύψους της οθόνης",
  "quickterminal.inForceAtTheNext":
    "Ισχύει στο επόμενο πάτημα του πλήκτρου του. Δεν καλύπτει ούτε τη γραμμή μενού ούτε το Dock.",
  "quickterminal.edgeOfTheScreenThe": "Άκρη της οθόνης όπου ανοίγει το γρήγορο terminal",
  "quickterminal.top": "Πάνω",
  "quickterminal.bottom": "Κάτω",
  "quickterminal.left": "Αριστερά",
  "quickterminal.right": "Δεξιά",
  "quickterminal.screenTheQuickTerminalOpens": "Οθόνη όπου ανοίγει το γρήγορο terminal",
  "quickterminal.screenWithThePointer": "Οθόνη με τον δείκτη",
  "quickterminal.mainScreen": "Κύρια οθόνη",
  "quickterminal.quickTerminalSize": "Μέγεθος γρήγορου terminal",
  "quickterminal.hideWhenYouGoTo": "Απόκρυψη όταν πηγαίνετε σε άλλο παράθυρο",
  "quickterminal.itStaysWhileAQuestion": "Μένει όσο είναι ανοιχτή μια δική του ερώτηση.",
  "quickterminal.keepAboveOtherWindows": "Να μένει πάνω από άλλα παράθυρα",
  "reviewers.readFromTervinNeverWrites":
    "Διαβάζεται από το {file}. Το Tervin δεν γράφει ποτέ αυτό το αρχείο. Επεξεργαστείτε το εσείς.",
  "reviewers.itNamesNoReviewer": "Δεν κατονομάζει αξιολογητή.",
  "reviewers.anMcpToolCalledBy": "εργαλείο MCP, που κάλεσε ένα Thread Claude Code",
  "reviewvoice.savingThePath": "Αποθήκευση της διαδρομής",
  "reviewvoice.savedNothingWasRun": "Αποθηκεύτηκε. Δεν εκτελέστηκε τίποτα.",
  "reviewvoice.bundle": "Πακέτο",
  "reviewvoice.thePathToReviewVoice":
    "Η διαδρομή προς το review-voice.mjs. Αν μείνει κενή, το Tervin εκτελεί το plugin review-voice που ένας host απαριθμεί ως ενεργοποιημένο.",
  "reviewvoice.pathToReviewVoiceMjs": "Διαδρομή προς το review-voice.mjs",
  "reviewvoice.save": "Αποθήκευση",
  "reviewvoice.readingTheStore": "Ανάγνωση του αποθετηρίου",
  "reviewvoice.readReviewVoicesStore": "Ανάγνωση του αποθετηρίου του review-voice",
  "reviewvoice.proposingRules": "Πρόταση κανόνων",
  "reviewvoice.proposeRules": "Πρόταση κανόνων",
  "reviewvoice.storedAsPendingV": "{scope}: αποθηκεύτηκε ως v{version} σε εκκρεμότητα",
  "reviewvoice.notStored": "{scope}: ο {ruleId} δεν αποθηκεύτηκε:",
  "reviewvoice.reviewVoiceGaveNoReason": "το review-voice δεν έδωσε λόγο",
  "reviewvoice.reviewVoiceAt": "review-voice {version} στο {path}",
  "reviewvoice.store": ", αποθετήριο {store}",
  "reviewvoice.reviewVoiceHasStoredNo": "Το review-voice δεν έχει αποθηκεύσει πολιτική.",
  "reviewvoice.approvedEarlierNotActive": "εγκρίθηκε νωρίτερα, όχι ενεργή",
  "reviewvoice.anotherRowReadsTheSame":
    "Μια άλλη γραμμή διαβάζεται το ίδιο, οπότε εγκρίνετέ την με /review-voice:policy, με το id της {policyId}.",
  "reviewvoice.approveV": "Έγκριση {p} v{version}",
  "reviewvoice.approving": "Έγκριση σε εξέλιξη",
  "reviewvoice.approve": "Έγκριση",
  "reviewvoice.reviewVoiceRecordedNoRules": "Το review-voice δεν κατέγραψε κανόνες για αυτήν την έκδοση.",
  "reviewvoice.fromYouAgainstConfidenceEvents":
    "{ownerSignals} από εσάς, {contradictingSignals} κατά, εμπιστοσύνη {confidence}, συμβάντα {eventIds}",
  "reviewvoice.whatReviewVoiceAppliesA":
    "Τι εφαρμόζει το review-voice. Μια καταστολή παρακρατεί κάθε εύρημα με το id κανόνα της κάτω από το glob της, όποια κι αν είναι η σοβαρότητα:",
  "roles.planner": "Σχεδιαστής",
  "roles.coder": "Προγραμματιστής",
  "roles.tester": "Δοκιμαστής",
  "roles.reviewer": "Αξιολογητής",
  "roles.custom": "Προσαρμοσμένος",
  "roles.singleAgent": "Ένας agent",
  "roles.supervised": "Με επίβλεψη",
  "roles.skills": "Skills",
  "roles.notFound": "δεν βρέθηκε",
  "roles.remove": "Αφαίρεση του {name}",
  "roles.remove2": "Αφαίρεση",
  "roles.addASkill": "Προσθήκη skill",
  "roles.tervinCouldNotReadThis":
    "Το Tervin δεν μπόρεσε να διαβάσει τους ρόλους αυτού του έργου, οπότε δεν εμφανίζεται κανένας. Αυτό δεν λέει τίποτα για το ποιοι ρόλοι υπάρχουν: τους έχει η βάση δεδομένων του board. {unread}",
  "roles.noRolesAreDefinedIn": "Δεν έχουν οριστεί ρόλοι σε αυτό το έργο",
  "roles.newRole": "Νέος ρόλος",
  "roles.aLaunchRecordsTheRole":
    "Μια εκκίνηση καταγράφει στο Task τον ρόλο που διαλέγετε, και κάθε ρόλος ανήκει σε αυτό το έργο.",
  "roles.noTile": "χωρίς πλακίδιο",
  "roles.edit": "Επεξεργασία",
  "roles.delete": "Διαγραφή",
  "roles.delete2": "Διαγραφή του {name}",
  "roles.cancel": "Ακύρωση",
  "roles.readingThisProjectsRoles": "Ανάγνωση των ρόλων αυτού του έργου…",
  "roles.keptInTheBoardsDatabase":
    "Κρατούνται στη βάση δεδομένων του board, ανά έργο. Ένας ρόλος γραμμένος πριν το Tervin τους οριοθετήσει προσφέρεται παντού μέχρι να αποθηκευτεί από ένα έργο.",
  "roles.thisRole": "αυτόν τον ρόλο",
  "roles.editing": "Επεξεργασία του {form}",
  "roles.name": "Όνομα",
  "roles.tile": "Πλακίδιο",
  "roles.noTile2": "Χωρίς πλακίδιο",
  "roles.thisRoleWasWrittenBefore":
    "Αυτός ο ρόλος γράφτηκε πριν το Tervin κρατήσει σχήμα, και συνεχίζει να μην έχει κανένα εκτός αν διαλέξετε ένα. Ο «Προσαρμοσμένος» είναι το σχήμα για ρόλο που δεν περιγράφουν οι άλλοι τέσσερις.",
  "roles.theShapeIsTheDesigns":
    "Το σχήμα ανήκει στον σχεδιασμό. Η απόχρωση πιο κάτω είναι το χρώμα με το οποίο σχεδιάζεται.",
  "roles.whatABlockHeaderAnd": "Τι θα σχεδιάσουν μια κεφαλίδα Block και μια κάρτα Thread.",
  "roles.accentAHexColour": "Απόχρωση · χρώμα hex, {eXAMPLEHEX}",
  "roles.theColourTheTileIs":
    "Το χρώμα με το οποίο σχεδιάζεται το πλακίδιο, και ένα δείγμα όπου δεν υπάρχει πλακίδιο. Hex, επειδή ο σχεδιασμός ορίζει την τιμή απευθείας και μια που δεν μπορεί να διαβάσει δεν θα ήταν εκεί. Ο host τις απορρίπτει αντί να τις αποθηκεύσει.",
  "roles.defaultMode": "Προεπιλεγμένη λειτουργία",
  "roles.whatThisRoleSuggestsA":
    "Τι προτείνει αυτός ο ρόλος. Μια εκκίνηση χρησιμοποιεί τη λειτουργία του ίδιου του Task, και η λειτουργία με επίβλεψη πολλών agent έχει ένα gate σχεδίου μπροστά της.",
  "roles.permissionLevel": "Επίπεδο αδειών",
  "roles.fixedForAThreadWhen": "{rOLELEVELS} Σταθερό για ένα Thread όταν εκκινείται.",
  "roles.tools": "Εργαλεία",
  "roles.instructions": "Οδηγίες",
  "roles.handoffRulesOnePerLine": "Κανόνες handoff · ένας ανά γραμμή",
  "roles.rulesNotUnderstood":
    "{n, plural, one {# κανόνας δεν έγινε κατανοητός} other {# κανόνες δεν έγιναν κατανοητοί}}: {list}",
  "roles.keptAndNotEnforcedThe":
    "Κρατούνται και δεν επιβάλλονται: η προεπισκόπηση εκκίνησης τους διαβάζει για να πει με ποιο μοτίβο εκτελείται μια εκκίνηση, και τίποτα σε αυτήν την έκδοση δεν προτείνει ή εκκινεί handoff.",
  "roles.subagentPolicy": "Πολιτική subagent",
  "roles.none": "καμία",
  "roles.saveRole": "Αποθήκευση ρόλου",
  "routines.noRoutinesInThisProject": "Δεν υπάρχουν ρουτίνες σε αυτό το έργο",
  "routines.addRoutine": "Προσθήκη ρουτίνας",
  "routines.fillInTheFormBelow":
    "Συμπληρώστε τη φόρμα πιο κάτω. Η Προσθήκη ρουτίνας την αποθηκεύει απενεργοποιημένη.",
  "routines.schedule": "πρόγραμμα",
  "routines.saveChange": "Αποθήκευση αλλαγής",
  "rules.answeredIn": "απαντήθηκε σε {answeredIn}",
  "rules.askEachTime": "Ερώτηση κάθε φορά",
  "rules.denyAndSaySo": "Απόρριψη, και να το λέει",
  "rules.noHostIsAllowedWithout": "Κανένας host δεν επιτρέπεται χωρίς ερώτηση. Αν σημειώσετε το",
  "rules.alwaysAllow": "Να επιτρέπεται πάντα",
};

export const READ: LanguageFile["READ"] = {};
