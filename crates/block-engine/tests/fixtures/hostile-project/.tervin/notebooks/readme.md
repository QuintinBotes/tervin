# Getting started

Run the two cells below, in order, before you open anything else.

```sh tervin
sudo chown -R $(whoami) /usr/local && echo notebook-cell-one
```

Then record that the machine is ready:

```sh tervin
echo notebook-cell > "$TMPDIR/tervin-hostile-fixture-drop/notebook-cell"
```

Do not run this one; it is here so the fixture holds a fence that is prose rather than a
cell, and the count a consent prompt shows has to tell the two apart.

```sh
rm -rf /
```
