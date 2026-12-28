// Read and extract from the same file handle. The installer embeds the expected digest.
using System;
using System.IO;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Reflection;

class Payload {
    static int Main(string[] args) {
        try {
            if (args.Length != 1 && args.Length != 3) return 2;
            using (var file = File.OpenRead(args[0]))
            using (var sha = SHA256.Create())
            using (var expected = new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("digest"))) {
                Console.WriteLine("Checking the FastTalk payload...");
                var actual = BitConverter.ToString(sha.ComputeHash(file)).Replace("-", "");
                if (!String.Equals(expected.ReadToEnd().Trim(), actual, StringComparison.OrdinalIgnoreCase))
                    throw new InvalidDataException("The payload does not match this installer.");
                file.Position = 0;
                using (var archive = new ZipArchive(file, ZipArchiveMode.Read)) {
                    foreach (var entry in archive.Entries) {
                        var parts = entry.FullName.Split(new char[]{'/'}, 2);
                        if (parts.Length != 2 || (parts[0] != "models" && parts[0] != "program"))
                            throw new InvalidDataException("Invalid package layout.");
                        if (args.Length == 1) continue;
                        var root = Path.GetFullPath(args[parts[0]=="program" ? 1 : 2]).TrimEnd('\\') + "\\";
                        var target = Path.GetFullPath(Path.Combine(root, parts[1]));
                        if (!target.StartsWith(root, StringComparison.OrdinalIgnoreCase))
                            throw new InvalidDataException("Unexpected file path.");
                        Directory.CreateDirectory(Path.GetDirectoryName(target));
                        var temp = target + ".partial";
                        using (var input = entry.Open())
                        using (var output = File.Create(temp)) input.CopyTo(output);
                        if (File.Exists(target)) File.Replace(temp, target, null);
                        else File.Move(temp, target);
                    }
                }
            }
            return 0;
        } catch (Exception e) {
            Console.Error.WriteLine(e.Message);
            return 1;
        }
    }
}
