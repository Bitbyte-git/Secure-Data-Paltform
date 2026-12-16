using System.Text.Json;
using PdfSharpCore.Drawing;
using PdfSharpCore.Drawing.Layout;
using PdfSharpCore.Pdf;

namespace SecureDataProfileViewer.Services;

public static class LocalProfilePdfGenerator
{
    private static readonly (string Label, string Key)[] VisibleFields =
    [
        ("Employee ID", "Employee_ID"),
        ("Name", "Full_Name"),
        ("Work email", "Work_Email"),
        ("Phone", "Phone_Number"),
        ("Department", "Department"),
        ("Designation", "Designation"),
        ("Date of joining", "Date_of_Joining"),
        ("Employment type", "Employment_Type"),
        ("Employment status", "Employment_Status"),
    ];

    public static Task<string> CreateAsync(
        JsonElement profile,
        string cacheDirectory)
    {
        Directory.CreateDirectory(cacheDirectory);
        foreach (var oldPdf in Directory.EnumerateFiles(
                     cacheDirectory,
                     "secure-profile-*.pdf",
                     SearchOption.TopDirectoryOnly))
        {
            File.Delete(oldPdf);
        }

        var path = Path.Combine(
            cacheDirectory,
            $"secure-profile-{Guid.NewGuid():N}.pdf");
        using var document = new PdfDocument();
        document.Info.Title = "Secure employee profile";
        document.Info.Subject = "Generated locally by Secure Data Profile Viewer";
        var page = document.AddPage();
        page.Size = PdfSharpCore.PageSize.A4;
        using var graphics = XGraphics.FromPdfPage(page);
        var headingFont = new XFont("Arial", 18, XFontStyle.Bold);
        var labelFont = new XFont("Arial", 10, XFontStyle.Bold);
        var valueFont = new XFont("Arial", 10, XFontStyle.Regular);
        graphics.DrawString(
            "Secure Employee Profile",
            headingFont,
            XBrushes.Black,
            new XRect(42, 42, page.Width - 84, 28),
            XStringFormats.TopLeft);
        graphics.DrawString(
            $"Generated locally: {DateTimeOffset.UtcNow:yyyy-MM-dd HH:mm} UTC",
            new XFont("Arial", 8, XFontStyle.Regular),
            XBrushes.Gray,
            new XRect(42, 73, page.Width - 84, 16),
            XStringFormats.TopLeft);

        var formatter = new XTextFormatter(graphics);
        var y = 112d;
        foreach (var (label, key) in VisibleFields)
        {
            if (!profile.TryGetProperty(key, out var property))
            {
                continue;
            }

            var value = property.ToString().Trim();
            if (value.Length == 0)
            {
                continue;
            }

            graphics.DrawString(
                label,
                labelFont,
                XBrushes.Black,
                new XRect(42, y, 140, 16),
                XStringFormats.TopLeft);
            formatter.DrawString(
                value,
                valueFont,
                XBrushes.Black,
                new XRect(185, y, page.Width - 227, 34));
            y += 42;
        }

        graphics.DrawString(
            "This PDF was generated on-device from an encrypted package.",
            new XFont("Arial", 8, XFontStyle.Regular),
            XBrushes.Gray,
            new XRect(42, page.Height - 54, page.Width - 84, 14),
            XStringFormats.TopLeft);
        document.Save(path);
        return Task.FromResult(path);
    }
}
