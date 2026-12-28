Review the built diff of branch `catalogue-961` for correctness and security: `git diff origin/batch-4...HEAD` (issue #961). Read
`specs/catalogue-961/plan.md` first, then `crates/tervin-app/src/extension_listing.rs`, the changes in `extension_cli.rs`,
`extension_git.rs` and `extension_catalogue.rs`, and everything in `catalogue/` with its hidden `.github` folder.

What it is: the contents of a repository the owner will create, which lists extensions for Tervin. Strangers open pull
requests there. The owner signs `index.json` on their own Mac with a key kept offline. The shipped reader is
`extension_catalogue.rs`, which existed before this change.

Please answer with a verdict, GO or NO-GO, and findings, each P1, P2 or P3 with file and line and a concrete input: the file or
pull request that produces the bad result, and the result. Questions worth your time:

1. Can a submitted entry end up in the signed list while breaking a rule in `catalogue/README.md`: an id given to somebody else,
   also after a removal; another account under a publisher; a look-alike; other files under the same version; less than seven
   days; files or a repository number that are not the entry's?
2. Can one broken or hostile entry, or an unusual file in `entries/`, stop the owner from publishing a revocation, or make the
   command read or write a file outside the folder?
3. Does the workflow run anything submitted beside a secret or with more than a read-only token, or place submitted text in a shell?
4. Is anything in `catalogue/OWNER.md` wrong, or unsafe for the key, for somebody who follows it to the letter?
5. Does a document claim something the code does not do?

You may read anything in the repository. Do not change files. Do not run the test suite; it is run separately.
