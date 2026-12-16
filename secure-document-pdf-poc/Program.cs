using System;
using System.Collections.Generic;
using System.IO;
using System.Security.Cryptography;
using System.Text.Json;
using SecureDataProfileViewer.Services;
using UglyToad.PdfPig;
using UglyToad.PdfPig.Content;

internal static class Program
{
    private const long MaximumPdfBytes = 100_000_000;
    private const string PackageFileName = "secure-document-package.json";

    private static async Task<int> Main(string[] args)
    {
        if (args.Length is < 2 or > 3)
        {
            Console.Error.WriteLine(
                "Usage: SecureDocumentPdfPoc <container.pdf> <expected-package.json> [recipient-private-key.bin]");
            return 2;
        }

        var pdfPath = Path.GetFullPath(args[0]);
        var expectedPackagePath = Path.GetFullPath(args[1]);
        EnsureFileWithinLimit(pdfPath, "PDF container");
        EnsureFileWithinLimit(expectedPackagePath, "Expected package");

        var expectedBytes = File.ReadAllBytes(expectedPackagePath);
        using var document = PdfDocument.Open(pdfPath);
        if (!document.Advanced.TryGetEmbeddedFiles(
                out IReadOnlyList<EmbeddedFile>? embeddedFiles) ||
            embeddedFiles is null)
        {
            throw new InvalidDataException("The PDF has no embedded files.");
        }

        if (embeddedFiles.Count != 1 ||
            !string.Equals(
                embeddedFiles[0].Name,
                PackageFileName,
                StringComparison.Ordinal))
        {
            throw new InvalidDataException(
                "The PDF must contain exactly one secure document package attachment.");
        }

        var extractedBytes = embeddedFiles[0].Bytes.ToArray();
        if (extractedBytes.Length > MaximumPdfBytes)
        {
            throw new InvalidDataException(
                "The embedded package exceeds the PDF transport size limit.");
        }

        if (!extractedBytes.SequenceEqual(expectedBytes))
        {
            throw new InvalidDataException(
                "The extracted package does not match the expected package bytes.");
        }

        if (args.Length == 3)
        {
            var privateKeyPath = Path.GetFullPath(args[2]);
            EnsureFileWithinLimit(privateKeyPath, "Recipient private key");
            var recipientPrivateKey = File.ReadAllBytes(privateKeyPath);
            try
            {
                using var package = JsonDocument.Parse(extractedBytes);
                var root = package.RootElement;
                using var profile = EmployeeProfilePackageV2.Decrypt(
                    root,
                    recipientPrivateKey,
                    root.GetProperty("employeeId").GetString()!,
                    root.GetProperty("recipientDeviceId").GetString()!,
                    root.GetProperty("recipientKeyId").GetString()!,
                    root.GetProperty("recipientKeyVersion").GetInt32());
                var localPdfPath = await LocalProfilePdfGenerator.CreateAsync(
                    profile.RootElement,
                    Path.GetDirectoryName(pdfPath)!);
                using var localPdf = PdfDocument.Open(localPdfPath);
                var renderedText = string.Join(
                    Environment.NewLine,
                    localPdf.GetPages().Select(page => page.Text));
                var normalizedRenderedText = string.Concat(
                    renderedText.Where(character => !char.IsWhiteSpace(character)));
                if (!normalizedRenderedText.Contains(
                        "SampleDevelopmentEmployee",
                        StringComparison.Ordinal) ||
                    !normalizedRenderedText.Contains(
                        "DevelopmentDepartment",
                        StringComparison.Ordinal) ||
                    normalizedRenderedText.Contains("Salary", StringComparison.OrdinalIgnoreCase) ||
                    normalizedRenderedText.Contains("BankAccount", StringComparison.OrdinalIgnoreCase) ||
                    normalizedRenderedText.Contains("PANNumber", StringComparison.OrdinalIgnoreCase))
                {
                    throw new InvalidDataException(
                        "The locally generated PDF did not contain the safe profile subset.");
                }
                Console.WriteLine(
                    $"The .NET profile decryptor validated package v2 for employee {root.GetProperty("employeeId").GetString()}.");
                Console.WriteLine("The profile was rendered locally without financial fields.");
                Console.WriteLine($"Local profile PDF: {localPdfPath}");
            }
            finally
            {
                CryptographicOperations.ZeroMemory(recipientPrivateKey);
            }
        }

        Console.WriteLine(
            $"PdfPig extracted and verified {extractedBytes.Length} package bytes.");
        return 0;
    }

    private static void EnsureFileWithinLimit(string path, string description)
    {
        var fileInfo = new FileInfo(path);
        if (!fileInfo.Exists)
        {
            throw new FileNotFoundException($"{description} was not found.", path);
        }

        if (fileInfo.Length > MaximumPdfBytes)
        {
            throw new InvalidDataException(
                $"{description} exceeds the 100 MB proof-of-concept limit.");
        }
    }
}
