---
name: dosi-upgrade
description: Check or update the dosi engine this plugin runs, and move a project's files out of the dosi/ folder an earlier version of the plugin kept them in. Use when the user asks which dosi version is installed, whether there is a newer one, or to upgrade or update dosi, or when a project has models only in dosi/.
---

# Check and update dosi

Write to the user in the language they write in, every progress line
included.

The plugin installs the newest dosi release on first use and keeps it until
the user asks for a newer one. `dosi-upgrade` is on PATH in Claude Code; in
other agents it is in the plugin's `bin/` folder, two levels above this
file.

- Which version, or is there a newer one → `dosi-upgrade --check` prints
  `current`, `latest`, `newer`. Answer in one line.
- Upgrade → `dosi-upgrade`, without asking first. It prints `from`, `to`,
  `changed`. Say what changed in one line, then when it takes effect:
  - Claude Code: dosi commands now; the query tools after reconnecting dosi
    in `/mcp`, or in a new session.
  - Codex: in a new session.
  - Agents that run dosi only as a command: now.

  When `models` is not null, or the code is `models_need_fixes`, go on with
  "Model files in an older format" below.
- Never upgrade unless the user asked. When the session context says a newer
  release is out, mention it once, in one line at the end of an answer.
- `install_failed` / `latest_unknown`: the release list or the download
  could not be reached. Say so in three lines (what happened / why / next
  step): check the network; in mainland China set `DOSI_SOURCE=oss`.
- `dev_build`: this machine runs a development build on purpose
  (`DOSI_DEV_BIN_DIR`). Say so and change nothing.

## Files in the old folder

Earlier versions of this plugin kept a project's files in `dosi/`. Now they are
where Datus keeps them too, with a folder for each data source, and nothing
reads the old folder.

1. `dosi-upgrade --layout` says what would go where, and changes nothing:
   `moves` (each `from` and `to`), `stays` (what no longer has a place, such as
   scratch files), and `errors` (what dosi would find wrong afterwards).
2. Settle what its `code` asks for:
   - `choose_data_source`: which connection the models in
     `choose_data_source_for` belong to. `data_sources` has the names; ask the
     user, then add `--to <file>=<name>` for each, or `--to <name>` for all.
     Without a connection, take the name the connection will get.
   - `both_have_files`: the new folders have files already (`there_already`).
     Let the user choose: leave the old ones where they are, which changes
     nothing; or add them to the new ones (`--add`). Tell them first what
     `errors` says the two would disagree on, such as a metric both define.
   - `target_exists`: a file named in `conflicts` is there already and differs.
     Nothing is overwritten. Ask which one the user wants to keep, and let them
     rename or remove the other.
   - `nothing_to_move`: say so.
3. Show the user the list, as "from → to", and ask whether to go on. Then run
   `dosi-upgrade --move` with the same options.
4. Say in two lines what moved. The originals are still in `dosi/`: offer to
   remove them once the user has seen that everything works, and to commit the
   new files. Do either only when they agree. A script, a schedule or an MCP
   configuration of theirs that names an old path has to change. This lists the
   files that may, by name only, and leaves out those that hold connections or
   passwords and the records of runs:

   ```bash
   grep -rl --exclude-dir=.git --exclude-dir=.dosi --exclude='dosi-connections.y*ml' --exclude=profiles.yml --exclude='.env*' --exclude='secrets*' "dosi/" .
   ```

   Look into the scripts, schedules and configurations among them, and say
   which name an old path.
5. Mend what `errors` names, as after any edit, and go back to what the user
   asked.

Models pulled from Semantic Hub keep their bytes, and the Hub lock follows them.

## Model files in an older format

A newer dosi can use a newer Apache Ossie format (dosi 0.2.2 and older write
0.2, later ones 0.3). It rewrites an old file the first time it loads it, and
the older dosi cannot read the result. So `dosi-upgrade` takes the project's
files through it before it switches: check without changing anything, back
up, rewrite. Do not run those steps by hand. A single file that came later in
the older format is read as it is; before you edit it, rewrite it with `dosi
validate --model <file>`, except one the Semantic Hub lock names.

**`models_need_fixes`**: nothing changed, the old dosi still runs. Fix what
`models.errors` names in the model files, keeping what each metric means;
ask when a fix would change a number. Then run `dosi-upgrade` again, until
it passes. `dosi-upgrade --force` switches despite the errors: only when the
user chooses that.

**`models.rewritten` is true**: the files in `models.files` are in the new
format.

1. Compare each with its original under `models.backup` (same relative path;
   `diff -u`). Expect layout, version and renamed keys only. Tell the user in
   a line or two what changed, and point out anything that changes a
   metric's definition.
2. If `models.errors` is not empty (a forced or automatic upgrade), fix
   those now, as above.
3. Offer to commit the rewritten files on their own, with nothing else in
   the commit; commit only when the user agrees. Files in
   `models.uncommitted_before` had changes of the user's, or were not in git,
   before the upgrade: say so, since that commit would include them.
4. Everyone else who loads these files (teammates, CI, a server) needs the
   new dosi before they get that commit. Say so once.

To go back, copy the originals from `models.backup`; the older dosi is
needed to keep them in the old format.

Other projects on this machine use the same dosi. Their files are rewritten
when dosi first loads them there, without this check or a backup: tell the
user to commit those first. Files the Semantic Hub lock names are not touched
by the upgrade either.
