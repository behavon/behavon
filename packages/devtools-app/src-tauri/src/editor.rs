use crate::settings::AppSettings;
use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::process::Command;

const EDITOR_NOT_FOUND: &str =
    "Editor not found. Set the full executable path in Custom editor settings.";

#[derive(serde::Deserialize)]
pub struct Location {
    file: String,
    line: u32,
    column: u32,
    pub origin: Option<String>,
}

fn check_path(path: &str, absolute: bool) -> Result<(), String> {
    let invalid = "Invalid or non-local source path";
    if path.is_empty()
        || path.starts_with("//")
        || path.starts_with('\\')
        || path
            .chars()
            .any(|c| c.is_control() || "\"<>|*?".contains(c))
        || Path::new(path).is_absolute() != absolute
        || (!absolute && path.starts_with('/'))
        || path.contains(':')
            && !(cfg!(windows)
                && absolute
                && path.matches(':').count() == 1
                && path.as_bytes()[1] == b':')
    {
        return Err(invalid.into());
    }
    for part in path.split(['/', '\\']) {
        let name = part
            .split('.')
            .next()
            .unwrap()
            .trim_end()
            .to_ascii_uppercase();
        if part == ".."
            || matches!(name.as_str(), "CON" | "PRN" | "AUX" | "NUL")
            || matches!(
                name.strip_prefix("COM")
                    .or_else(|| name.strip_prefix("LPT")),
                Some("1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³")
            )
        {
            return Err(invalid.into());
        }
    }
    Ok(())
}

/// Accepts an absolute path that names neither a UNC location nor a network drive.
fn check_local(path: &str) -> Result<(), String> {
    check_path(path, true)?;
    #[cfg(windows)]
    {
        #[link(name = "kernel32")]
        extern "system" {
            fn GetDriveTypeW(root: *const u16) -> u32;
        }
        let root = [path.as_bytes()[0] as u16, 58, 92, 0];
        // The buffer holds a terminated drive root for the duration of the call.
        if unsafe { GetDriveTypeW(root.as_ptr()) } == 4 {
            return Err("Network drives are unsupported".into());
        }
    }
    Ok(())
}

/// Resolves a source path. Sessions send these, so links are rejected.
fn local_path(path: &str) -> Result<PathBuf, String> {
    check_local(path)?;
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;

        // Inspect each entry without following it before accessing any descendants.
        let mut prefix = PathBuf::new();
        for component in Path::new(path).components() {
            prefix.push(component);
            if !prefix.is_absolute() {
                continue;
            }
            let metadata =
                std::fs::symlink_metadata(&prefix).map_err(|_| "Source path not found")?;
            const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
            if metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
                return Err("Reparse points are unsupported".into());
            }
        }
    }
    let resolved = std::fs::canonicalize(path).map_err(|_| "Source path not found")?;
    normalized_path(&resolved)
}

fn normalized_path(resolved: &Path) -> Result<PathBuf, String> {
    let value = resolved.to_str().ok_or("Invalid source path")?;
    #[cfg(windows)]
    let value = value.strip_prefix(r"\\?\").unwrap_or(value);
    check_path(value, true)?;
    Ok(PathBuf::from(value))
}

impl Location {
    pub fn validate(&self) -> Result<(), String> {
        if !(1..=10_000_000).contains(&self.line) || !(1..=10_000_000).contains(&self.column) {
            return Err("Invalid source position".into());
        }
        if let Some(origin) = &self.origin {
            let url = tauri::Url::parse(origin).map_err(|_| "Invalid project origin")?;
            if !matches!(url.scheme(), "http" | "https")
                || url.origin().ascii_serialization() != *origin
            {
                return Err("Invalid project origin".into());
            }
        }
        check_path(&self.file, self.origin.is_none())
    }

    pub fn resolve(&self, root: Option<&str>) -> Result<PathBuf, String> {
        self.validate()?;
        let source = if let Some(root) = root {
            let root = local_path(root)?;
            let joined = root.join(&self.file);
            let file = local_path(joined.to_str().ok_or("Invalid source path")?)?;
            if !file.starts_with(root) {
                return Err("Source outside project folder".into());
            }
            file
        } else {
            if self.origin.is_some() {
                return Err("Select a project folder".into());
            }
            local_path(&self.file)?
        };
        if !source.is_file() {
            return Err("Source is not a regular file".into());
        }
        Ok(source)
    }
}

fn custom(command: &str) -> Result<(PathBuf, Vec<String>), String> {
    let mut tokens = Vec::new();
    let mut token = String::new();
    let mut quote = None;
    for c in command.chars() {
        if quote == Some(c) {
            quote = None;
        } else if quote.is_none() && matches!(c, '"' | '\'') {
            quote = Some(c);
        } else if quote.is_none() && c.is_whitespace() {
            if !token.is_empty() {
                tokens.push(std::mem::take(&mut token));
            }
        } else {
            token.push(c);
        }
    }
    if !token.is_empty() {
        tokens.push(token);
    }
    if quote.is_some() || !tokens.iter().skip(1).any(|arg| arg.contains("{file}")) {
        return Err("Use a quoted executable path and a {file} argument".into());
    }
    let executable = tokens.remove(0);
    check_path(&executable, true)?;
    let path = PathBuf::from(executable);
    let name = path
        .file_stem()
        .unwrap_or_default()
        .to_string_lossy()
        .to_ascii_lowercase();
    if matches!(
        name.as_str(),
        "cmd" | "powershell" | "pwsh" | "sh" | "bash" | "zsh" | "fish" | "dash" | "env"
    ) || cfg!(windows)
        && !path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("exe"))
    {
        return Err("Choose a native editor executable".into());
    }
    Ok((path, tokens))
}

pub fn validate(settings: &AppSettings) -> Result<(), String> {
    match settings.editor.as_str() {
        "vscode" | "cursor" | "notepad" | "notepad++" | "visualstudio" => Ok(()),
        "custom" => custom(&settings.editor_command).map(|_| ()),
        _ => Err("Unknown editor".into()),
    }
}

/// Checks the executable the user configured. The path stays as entered: package managers install
/// editors behind links, and some of those programs choose what to run from the link's own name.
fn editor_path(path: PathBuf) -> Result<PathBuf, String> {
    check_local(path.to_str().ok_or("Invalid editor path")?)?;
    if !path.is_file() {
        return Err(EDITOR_NOT_FOUND.into());
    }
    Ok(path)
}

/// Lists where a Windows preset's executable can be, relative to each PATH entry.
fn path_candidates(editor: &str, exe: &str, path_var: &OsStr) -> Vec<PathBuf> {
    let mut candidates = Vec::new();
    for directory in std::env::split_paths(path_var) {
        candidates.push(directory.join(exe));
        if directory.ends_with("bin") && matches!(editor, "vscode" | "cursor") {
            candidates.push(directory.join("..").join(exe));
        }
        // Cursor registers <install>/resources/app/bin. The whole tail is required, so an unrelated
        // `bin` folder never leads to an executable three levels above it.
        if editor == "cursor" && directory.ends_with("resources/app/bin") {
            candidates.push(directory.join("../../..").join(exe));
        }
    }
    candidates
}

fn preset(editor: &str) -> Result<PathBuf, String> {
    let (name, install) = match editor {
        "vscode" => ("Code", "Microsoft VS Code"),
        "cursor" => ("Cursor", "cursor"),
        "notepad" => ("notepad", ""),
        "notepad++" => ("notepad++", "Notepad++"),
        "visualstudio" => ("devenv", ""),
        _ => return Err("Unknown editor".into()),
    };
    let mut candidates = Vec::new();
    if cfg!(windows) {
        let exe = format!("{name}.exe");
        for directory in [
            "LOCALAPPDATA",
            "ProgramFiles",
            "ProgramFiles(x86)",
            "SystemRoot",
        ] {
            if let Some(base) = std::env::var_os(directory) {
                let base = PathBuf::from(base);
                if editor == "visualstudio" {
                    for version in ["18", "2022", "2019", "2017"] {
                        for edition in ["Community", "Professional", "Enterprise"] {
                            candidates.push(
                                base.join("Microsoft Visual Studio")
                                    .join(version)
                                    .join(edition)
                                    .join("Common7/IDE/devenv.exe"),
                            );
                        }
                    }
                } else if editor == "notepad" {
                    candidates.push(base.join("System32").join(&exe));
                } else {
                    let base = if directory == "LOCALAPPDATA" {
                        base.join("Programs")
                    } else {
                        base
                    };
                    candidates.push(base.join(install).join(&exe));
                }
            }
        }
        candidates.extend(path_candidates(
            editor,
            &exe,
            &std::env::var_os("PATH").unwrap_or_default(),
        ));
    } else if matches!(editor, "vscode" | "cursor") {
        let binary = name.to_ascii_lowercase();
        let app = if editor == "vscode" {
            "Visual Studio Code"
        } else {
            "Cursor"
        };
        candidates.push(PathBuf::from(format!(
            "/Applications/{app}.app/Contents/Resources/app/bin/{binary}"
        )));
        for directory in std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default()) {
            candidates.push(directory.join(&binary));
        }
    }
    candidates
        .into_iter()
        .find(|path| path.is_absolute() && path.is_file())
        .ok_or_else(|| EDITOR_NOT_FOUND.into())
}

fn prepare(settings: &AppSettings, location: &Location, file: &Path) -> Result<Command, String> {
    let (program, args) = if settings.editor == "custom" {
        let (path, args) = custom(&settings.editor_command)?;
        (editor_path(path)?, args)
    } else {
        let args = match settings.editor.as_str() {
            "notepad" => vec!["{file}"],
            "notepad++" => vec!["-n{line}", "-c{column}", "{file}"],
            "visualstudio" => vec!["/Edit", "{file}"],
            _ => vec!["-g", "{file}:{line}:{column}"],
        };
        (
            preset(&settings.editor)?,
            args.into_iter().map(String::from).collect(),
        )
    };
    let mut command = Command::new(program);
    for arg in args {
        command.arg(
            arg.replace("{line}", &location.line.to_string())
                .replace("{column}", &location.column.to_string())
                .replace("{file}", file.to_str().ok_or("Invalid source path")?),
        );
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    Ok(command)
}

pub fn launch(settings: &AppSettings, location: &Location, file: &Path) -> Result<(), String> {
    prepare(settings, location, file)?
        .spawn()
        .map_err(|error| format!("Could not start editor: {error}"))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn location(file: &str) -> Location {
        Location {
            file: file.into(),
            line: 2,
            column: 3,
            origin: Some("http://localhost:3000".into()),
        }
    }

    #[cfg(windows)]
    #[test]
    fn rejects_canonical_unc_and_strips_local_verbatim_prefix() {
        assert!(normalized_path(Path::new(r"\\?\UNC\server\share\file.ts")).is_err());
        assert_eq!(
            normalized_path(Path::new(r"\\?\C:\project\file.ts")).unwrap(),
            Path::new(r"C:\project\file.ts")
        );
    }

    #[test]
    fn rejects_untrusted_paths_before_lookup() {
        for path in [
            r"\\host\share",
            "//host/share",
            "foo/../bar",
            "NUL.ts",
            "aux",
            "COM1.js",
            "x:y",
            "x\n",
            "x\"",
        ] {
            assert!(location(path).validate().is_err(), "{path}");
        }
        let mut source = location("file.ts");
        source.line = 0;
        assert!(source.validate().is_err());
        source.line = 1;
        source.column = 10_000_001;
        assert!(source.validate().is_err());
    }

    #[test]
    fn opens_only_files_in_the_selected_project() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("project");
        std::fs::create_dir(&root).unwrap();
        std::fs::write(root.join("a b.ts"), "").unwrap();
        let path = root.to_str().unwrap();
        // resolve() returns the canonical path, and the temp directory itself may be reached through
        // a Windows 8.3 short name or the macOS /var link.
        let canonical = std::fs::canonicalize(root.join("a b.ts")).unwrap();
        assert_eq!(
            location("a b.ts").resolve(Some(path)).unwrap(),
            normalized_path(&canonical).unwrap()
        );
        assert!(location(".").resolve(Some(path)).is_err());
        assert!(location("missing").resolve(Some(path)).is_err());
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(dir.path(), root.join("outside")).unwrap();
            std::fs::write(dir.path().join("secret"), "").unwrap();
            assert!(location("outside/secret").resolve(Some(path)).is_err());
        }
    }

    #[test]
    #[ignore = "Invoked by delivers_native_arguments_without_shell_expansion"]
    fn argument_probe() {
        if std::env::var_os("BEHAVON_EDITOR_ARGUMENT_PROBE").is_none() {
            return;
        }
        let args: Vec<_> = std::env::args().skip(1).collect();
        assert_eq!(
            args,
            [
                "--ignored",
                "--exact",
                "editor::tests::argument_probe",
                "--",
                "?? & %TEMP% {line}.ts:2:3"
            ]
        );
    }

    #[test]
    fn delivers_native_arguments_without_shell_expansion() {
        let executable = std::env::current_exe().unwrap();
        let mut settings = AppSettings::default();
        settings.editor = "custom".into();
        settings.editor_command = format!(
            r#""{}" --ignored --exact editor::tests::argument_probe -- "{{file}}:{{line}}:{{column}}""#,
            executable.display()
        );
        let file = Path::new("?? & %TEMP% {line}.ts");
        let result = prepare(&settings, &location("file.ts"), file)
            .unwrap()
            .env("BEHAVON_EDITOR_ARGUMENT_PROBE", "1")
            .output()
            .unwrap();
        assert!(
            result.status.success(),
            "{}",
            String::from_utf8_lossy(&result.stderr)
        );
        assert!(String::from_utf8_lossy(&result.stdout).contains("1 passed"));
    }

    #[test]
    fn custom_arguments_are_tokenized_before_substitution() {
        let program = if cfg!(windows) {
            r"C:\My Editor\editor.exe"
        } else {
            "/My Editor/editor"
        };
        let (exe, args) =
            custom(&format!(r#""{program}" -g "{{file}}:{{line}}:{{column}}""#)).unwrap();
        assert_eq!(exe, Path::new(program));
        assert_eq!(args, ["-g", "{file}:{line}:{column}"]);
        let mut settings = AppSettings::default();
        settings.editor = "custom".into();
        settings.editor_command = format!(
            r#""{}" -g "{{file}}:{{line}}:{{column}}""#,
            std::env::current_exe().unwrap().display()
        );
        let file = Path::new("?? & {line}.ts");
        let command = prepare(&settings, &location("file.ts"), file).unwrap();
        assert_eq!(
            command.get_args().collect::<Vec<_>>(),
            ["-g", "?? & {line}.ts:2:3"]
        );
        assert!(custom(&format!(r#""{program}" -g"#)).is_err());
        assert!(custom("cmd.exe /C {file}").is_err());
        assert!(custom("editor.cmd {file}").is_err());
    }

    fn custom_settings(program: &Path) -> AppSettings {
        let mut settings = AppSettings::default();
        settings.editor = "custom".into();
        settings.editor_command = format!(r#""{}" "{{file}}""#, program.display());
        settings
    }

    #[cfg(windows)]
    fn junction(link: &Path, target: &Path) {
        let status = Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .args([link, target])
            .stdout(std::process::Stdio::null())
            .status()
            .unwrap();
        assert!(status.success());
    }

    #[test]
    fn cursor_path_entry_resolves_the_executable_three_levels_up() {
        let dir = tempfile::tempdir().unwrap();
        let find = |editor: &str, exe: &str, entry: &Path| {
            path_candidates(editor, exe, entry.as_os_str())
                .into_iter()
                .find(|path| path.is_file())
                .map(|path| std::fs::canonicalize(path).unwrap())
        };

        let cursor = dir.path().join("Custom Cursor");
        let cursor_bin = cursor.join("resources").join("app").join("bin");
        // Same depth as the Cursor entry, but not a Cursor layout.
        let other_bin = cursor.join("tools").join("other").join("bin");
        std::fs::create_dir_all(&cursor_bin).unwrap();
        std::fs::create_dir_all(&other_bin).unwrap();
        std::fs::write(cursor.join("Cursor.exe"), "").unwrap();
        std::fs::write(cursor_bin.join("cursor.cmd"), "").unwrap();
        assert_eq!(
            find("cursor", "Cursor.exe", &cursor_bin),
            Some(std::fs::canonicalize(cursor.join("Cursor.exe")).unwrap())
        );
        assert_eq!(find("cursor", "Cursor.exe", &other_bin), None);

        let code = dir.path().join("Custom Code");
        std::fs::create_dir_all(code.join("bin")).unwrap();
        std::fs::write(code.join("Code.exe"), "").unwrap();
        assert_eq!(
            find("vscode", "Code.exe", &code.join("bin")),
            Some(std::fs::canonicalize(code.join("Code.exe")).unwrap())
        );
    }

    #[test]
    fn missing_custom_editor_is_reported_as_editor_not_found() {
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("app.ts");
        std::fs::write(&source, "").unwrap();
        let folder = dir.path().join("folder.exe");
        std::fs::create_dir(&folder).unwrap();
        for program in [dir.path().join("missing.exe"), folder] {
            let error = prepare(&custom_settings(&program), &location("app.ts"), &source)
                .err()
                .unwrap();
            assert!(error.starts_with("Editor not found"), "{error}");
        }
    }

    #[test]
    fn custom_editor_keeps_a_linked_executable_path() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("1.0");
        std::fs::create_dir(&target).unwrap();
        std::fs::write(target.join("editor.exe"), "").unwrap();
        let link = dir.path().join("current");
        #[cfg(windows)]
        junction(&link, &target);
        #[cfg(unix)]
        std::os::unix::fs::symlink(&target, &link).unwrap();
        let program = link.join("editor.exe");
        let command = prepare(
            &custom_settings(&program),
            &location("app.ts"),
            Path::new("app.ts"),
        );
        // Remove the link itself first, so the cleanup never reaches the target through it.
        #[cfg(windows)]
        std::fs::remove_dir(&link).unwrap();
        assert_eq!(command.unwrap().get_program(), program.as_os_str());
    }

    #[cfg(windows)]
    #[test]
    fn source_paths_through_links_stay_rejected() {
        let dir = tempfile::tempdir().unwrap();
        let root = std::fs::canonicalize(dir.path()).unwrap();
        let root = normalized_path(&root).unwrap();
        let target = root.join("target");
        std::fs::create_dir(&target).unwrap();
        std::fs::write(target.join("app.ts"), "").unwrap();
        let link = root.join("link");
        junction(&link, &target);
        let result = location("link/app.ts").resolve(root.to_str());
        std::fs::remove_dir(&link).unwrap();
        assert_eq!(result.unwrap_err(), "Reparse points are unsupported");
    }

    #[cfg(windows)]
    #[test]
    fn custom_editor_on_a_network_location_stays_rejected() {
        extern "system" {
            fn DefineDosDeviceW(flags: u32, device: *const u16, target: *const u16) -> i32;
            fn GetDriveTypeW(root: *const u16) -> u32;
        }
        let wide = |value: &str| value.encode_utf16().chain([0]).collect::<Vec<u16>>();
        let check = |program: &str| {
            prepare(
                &custom_settings(Path::new(program)),
                &location("app.ts"),
                Path::new("app.ts"),
            )
            .err()
            .unwrap()
        };
        assert_eq!(
            check(r"\\localhost\none\editor.exe"),
            "Invalid or non-local source path"
        );
        // Map an unused letter to a redirector path for this check. No share has to exist.
        let letter = ('D'..='Z')
            .rev()
            .find(|c| unsafe { GetDriveTypeW(wide(&format!(r"{c}:\")).as_ptr()) } == 1)
            .unwrap();
        let device = wide(&format!("{letter}:"));
        let target = wide(r"\Device\LanmanRedirector\localhost\none");
        // 1: raw target path, 2: remove, 4: exact match on remove.
        assert_ne!(
            unsafe { DefineDosDeviceW(1, device.as_ptr(), target.as_ptr()) },
            0
        );
        let editor = std::panic::catch_unwind(|| check(&format!(r"{letter}:\editor.exe")));
        let source = local_path(&format!(r"{letter}:\app.ts"));
        assert_ne!(
            unsafe { DefineDosDeviceW(1 | 2 | 4, device.as_ptr(), target.as_ptr()) },
            0
        );
        assert_eq!(editor.unwrap(), "Network drives are unsupported");
        assert_eq!(source.unwrap_err(), "Network drives are unsupported");
    }
}
