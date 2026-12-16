using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using SecureDataProfileViewer.Services;
using UglyToad.PdfPig;
using UglyToad.PdfPig.Content;

namespace SecureDataProfileViewer;

public partial class MainPage : ContentPage
{
    private const long MaximumPdfBytes = 100_000_000;
    private const string PackageFileName = "secure-document-package.json";
    private const string PrivateKeyStorageName = "profile-device-private-key";
    private const string DeviceIdPreferenceName = "profile-device-id";
    private const string PublicKeyPreferenceName = "profile-device-public-key";
    private const string KeyIdPreferenceName = "profile-device-key-id";
    private const string KeyVersionPreferenceName = "profile-device-key-version";

    private readonly HttpClient _httpClient = new() { Timeout = TimeSpan.FromSeconds(30) };
    private string? _accessToken;
    private string? _employeeId;
    private string? _deviceId;
    private string? _keyId;
    private int _keyVersion;
    private string? _generatedPdfPath;

    public MainPage()
    {
        InitializeComponent();
        ApiBaseUrlEntry.Text = Preferences.Get("profile-api-base-url", "");
    }

    private async void OnSignInClicked(object sender, EventArgs e)
    {
        ClearSession();
        ClearLocalProfile();
        SetBusy(true);
        try
        {
            var baseUri = ParseApiBaseUri(ApiBaseUrlEntry.Text);
            _httpClient.BaseAddress = baseUri;
            Preferences.Set("profile-api-base-url", baseUri.ToString());
            using var response = await _httpClient.PostAsJsonAsync(
                "api/auth/login",
                new { email = EmailEntry.Text?.Trim(), password = PasswordEntry.Text });
            using var body = await JsonDocument.ParseAsync(
                await response.Content.ReadAsStreamAsync());
            if (!response.IsSuccessStatusCode)
            {
                throw new InvalidOperationException(ReadApiError(body.RootElement));
            }

            var data = body.RootElement.GetProperty("data");
            if (data.TryGetProperty("mfaRequired", out _) ||
                data.TryGetProperty("mfaSetupRequired", out _))
            {
                throw new InvalidOperationException(
                    "This viewer requires an employee account. Admin MFA is not supported here.");
            }

            var user = data.GetProperty("user");
            if (user.GetProperty("role").GetString() != "employee" ||
                !user.TryGetProperty("employeeId", out var employeeId))
            {
                throw new InvalidOperationException(
                    "Sign in with an active employee account linked to an employee record.");
            }

            _accessToken = data.GetProperty("accessToken").GetString();
            _employeeId = employeeId.GetString();
            if (string.IsNullOrWhiteSpace(_accessToken) ||
                string.IsNullOrWhiteSpace(_employeeId))
            {
                throw new InvalidOperationException("The backend returned an incomplete employee session.");
            }

            PasswordEntry.Text = string.Empty;
            await EnsureDeviceRegisteredAsync();
            DownloadPackageButton.IsEnabled = true;
            OpenPackageButton.IsEnabled = true;
            SignOutButton.IsVisible = true;
            StatusLabel.Text = "Signed in. This device is registered and ready to open a PROFILE package.";
        }
        catch (Exception exception)
        {
            PasswordEntry.Text = string.Empty;
            ClearSession();
            StatusLabel.Text = exception.Message;
        }
        finally
        {
            SetBusy(false);
        }
    }

    private async void OnOpenPackageClicked(object sender, EventArgs e)
    {
        SetBusy(true);
        try
        {
            var selected = await FilePicker.Default.PickAsync(new PickOptions
            {
                PickerTitle = "Select the encrypted PROFILE PDF from WhatsApp",
            });
            if (selected is null)
            {
                return;
            }

            await using var input = await selected.OpenReadAsync();
            await OpenProfilePackageAsync(input, "the selected WhatsApp PDF");
        }
        catch (Exception exception)
        {
            StatusLabel.Text = exception.Message;
        }
        finally
        {
            SetBusy(false);
        }
    }

    private async void OnDownloadPackageClicked(object sender, EventArgs e)
    {
        SetBusy(true);
        try
        {
            if (string.IsNullOrWhiteSpace(_accessToken) ||
                string.IsNullOrWhiteSpace(_deviceId))
            {
                throw new InvalidOperationException("Sign in again to download your profile.");
            }

            using var request = new HttpRequestMessage(
                HttpMethod.Post,
                "api/employees/profile-package")
            {
                Content = JsonContent.Create(new { deviceId = _deviceId }),
            };
            request.Headers.Authorization = new AuthenticationHeaderValue(
                "Bearer",
                _accessToken);
            using var response = await _httpClient.SendAsync(request);
            if (!response.IsSuccessStatusCode)
            {
                using var errorBody = await JsonDocument.ParseAsync(
                    await response.Content.ReadAsStreamAsync());
                throw new InvalidOperationException(ReadApiError(errorBody.RootElement));
            }

            await using var input = await response.Content.ReadAsStreamAsync();
            await OpenProfilePackageAsync(input, "the secure server download");
        }
        catch (Exception exception)
        {
            StatusLabel.Text = exception.Message;
        }
        finally
        {
            SetBusy(false);
        }
    }

    private async Task OpenProfilePackageAsync(Stream input, string source)
    {
        var pdfBytes = await ReadLimitedAsync(input);
        using var pdfStream = new MemoryStream(pdfBytes, writable: false);
        using var pdf = PdfDocument.Open(pdfStream);
        if (!pdf.Advanced.TryGetEmbeddedFiles(
                out IReadOnlyList<EmbeddedFile>? embeddedFiles) ||
            embeddedFiles is null ||
            embeddedFiles.Count != 1 ||
            !string.Equals(
                embeddedFiles[0].Name,
                PackageFileName,
                StringComparison.Ordinal))
        {
            throw new InvalidDataException(
                "The selected PDF does not contain exactly one secure profile package.");
        }

        var packageBytes = embeddedFiles[0].Bytes.ToArray();
        if (packageBytes.Length > MaximumPdfBytes)
        {
            throw new InvalidDataException("The embedded profile package is too large.");
        }

        using var package = JsonDocument.Parse(packageBytes);
        var privateKeyBase64 = await SecureStorage.Default.GetAsync(
            PrivateKeyStorageName);
        if (string.IsNullOrWhiteSpace(privateKeyBase64) ||
            string.IsNullOrWhiteSpace(_employeeId) ||
            string.IsNullOrWhiteSpace(_deviceId) ||
            string.IsNullOrWhiteSpace(_keyId))
        {
            throw new InvalidOperationException("Sign in again to restore the registered device key.");
        }

        var privateKey = Convert.FromBase64String(privateKeyBase64);
        try
        {
            using var profile = EmployeeProfilePackageV2.Decrypt(
                package.RootElement,
                privateKey,
                _employeeId,
                _deviceId,
                _keyId,
                _keyVersion);
            RenderProfile(profile.RootElement);
            _generatedPdfPath = await LocalProfilePdfGenerator.CreateAsync(
                profile.RootElement,
                FileSystem.CacheDirectory);
        }
        finally
        {
            CryptographicOperations.ZeroMemory(privateKey);
        }

        OpenPdfButton.IsVisible = true;
        StatusLabel.Text = $"Profile decrypted and rendered locally from {source}. The generated PDF is in the app's temporary cache.";
    }

    private async void OnOpenPdfClicked(object sender, EventArgs e)
    {
        if (string.IsNullOrWhiteSpace(_generatedPdfPath) ||
            !File.Exists(_generatedPdfPath))
        {
            StatusLabel.Text = "Generate the local profile PDF again; the temporary file is unavailable.";
            return;
        }

        try
        {
            await Launcher.Default.OpenAsync(
                new OpenFileRequest(
                    "Employee profile",
                    new ReadOnlyFile(_generatedPdfPath)));
        }
        catch (Exception exception)
        {
            StatusLabel.Text = $"Could not open the local PDF: {exception.Message}";
        }
    }

    private async void OnSignOutClicked(object sender, EventArgs e)
    {
        if (!string.IsNullOrWhiteSpace(_generatedPdfPath) &&
            File.Exists(_generatedPdfPath))
        {
            File.Delete(_generatedPdfPath);
        }

        _generatedPdfPath = null;
        ProfileFields.Children.Clear();
        ProfileFields.IsVisible = false;
        OpenPdfButton.IsVisible = false;
        ClearSession();
        StatusLabel.Text = "Signed out. The current temporary profile PDF was removed.";
        await Task.CompletedTask;
    }

    private async Task EnsureDeviceRegisteredAsync()
    {
        var privateKeyBase64 = await SecureStorage.Default.GetAsync(
            PrivateKeyStorageName);
        var publicKeyPem = Preferences.Get(PublicKeyPreferenceName, null);
        _deviceId = Preferences.Get(DeviceIdPreferenceName, null);
        if (string.IsNullOrWhiteSpace(privateKeyBase64) ||
            string.IsNullOrWhiteSpace(publicKeyPem) ||
            string.IsNullOrWhiteSpace(_deviceId))
        {
            using var keyPair = ECDiffieHellman.Create(ECCurve.NamedCurves.nistP256);
            var privateKey = keyPair.ExportPkcs8PrivateKey();
            try
            {
                publicKeyPem = ToPem(keyPair.ExportSubjectPublicKeyInfo());
                _deviceId = $"maui-{Guid.NewGuid():N}";
                await SecureStorage.Default.SetAsync(
                    PrivateKeyStorageName,
                    Convert.ToBase64String(privateKey));
                Preferences.Set(PublicKeyPreferenceName, publicKeyPem);
                Preferences.Set(DeviceIdPreferenceName, _deviceId);
            }
            finally
            {
                CryptographicOperations.ZeroMemory(privateKey);
            }
        }

        _keyId = Preferences.Get(KeyIdPreferenceName, null);
        _keyVersion = Preferences.Get(KeyVersionPreferenceName, 0);
        if (!string.IsNullOrWhiteSpace(_keyId) && _keyVersion > 0)
        {
            await ReadRegisteredDeviceAsync(publicKeyPem);
            return;
        }

        using var request = new HttpRequestMessage(
            HttpMethod.Post,
            "api/devices/register")
        {
            Content = JsonContent.Create(new { deviceId = _deviceId, publicKeyPem }),
        };
        request.Headers.Authorization = new AuthenticationHeaderValue(
            "Bearer",
            _accessToken);
        using var response = await _httpClient.SendAsync(request);
        if (response.StatusCode == HttpStatusCode.Conflict)
        {
            await ReadRegisteredDeviceAsync(publicKeyPem!);
            return;
        }

        using var body = await JsonDocument.ParseAsync(
            await response.Content.ReadAsStreamAsync());
        if (!response.IsSuccessStatusCode)
        {
            throw new InvalidOperationException(ReadApiError(body.RootElement));
        }

        SaveActiveKey(body.RootElement.GetProperty("data").GetProperty("device"));
    }

    private async Task ReadRegisteredDeviceAsync(string publicKeyPem)
    {
        using var request = new HttpRequestMessage(
            HttpMethod.Get,
            $"api/devices/{Uri.EscapeDataString(_deviceId!)}");
        request.Headers.Authorization = new AuthenticationHeaderValue(
            "Bearer",
            _accessToken);
        using var response = await _httpClient.SendAsync(request);
        using var body = await JsonDocument.ParseAsync(
            await response.Content.ReadAsStreamAsync());
        if (!response.IsSuccessStatusCode)
        {
            throw new InvalidOperationException(ReadApiError(body.RootElement));
        }

        var device = body.RootElement.GetProperty("data").GetProperty("device");
        var activeKey = device.GetProperty("keyVersions")
            .EnumerateArray()
            .SingleOrDefault(key => key.GetProperty("status").GetString() == "active");
        if (activeKey.ValueKind == JsonValueKind.Undefined ||
            activeKey.GetProperty("publicKeyPem").GetString() != publicKeyPem)
        {
            throw new InvalidOperationException(
                "The registered key does not match this installation. Ask an administrator to revoke the old device.");
        }

        SaveActiveKey(device);
    }

    private void SaveActiveKey(JsonElement device)
    {
        var activeKey = device.GetProperty("keyVersions")
            .EnumerateArray()
            .Single(key => key.GetProperty("status").GetString() == "active");
        _keyId = activeKey.GetProperty("keyId").GetString();
        _keyVersion = activeKey.GetProperty("keyVersion").GetInt32();
        if (string.IsNullOrWhiteSpace(_keyId) || _keyVersion < 1)
        {
            throw new InvalidDataException("The backend returned invalid device key metadata.");
        }

        Preferences.Set(KeyIdPreferenceName, _keyId);
        Preferences.Set(KeyVersionPreferenceName, _keyVersion);
    }

    private void RenderProfile(JsonElement profile)
    {
        ProfileFields.Children.Clear();
        ProfileFields.Children.Add(new Label
        {
            Text = "Decrypted profile",
            FontSize = 18,
            FontAttributes = FontAttributes.Bold,
        });
        foreach (var (label, key) in new[]
        {
            ("Employee ID", "Employee_ID"),
            ("Name", "Full_Name"),
            ("Work email", "Work_Email"),
            ("Phone", "Phone_Number"),
            ("Department", "Department"),
            ("Designation", "Designation"),
            ("Date of joining", "Date_of_Joining"),
            ("Employment type", "Employment_Type"),
            ("Employment status", "Employment_Status"),
        })
        {
            var value = profile.TryGetProperty(key, out var property)
                ? property.ToString()
                : "";
            if (string.IsNullOrWhiteSpace(value))
            {
                continue;
            }

            ProfileFields.Children.Add(new Label
            {
                Text = $"{label}: {value}",
                LineBreakMode = LineBreakMode.WordWrap,
            });
        }

        ProfileFields.IsVisible = true;
    }

    private void ClearSession()
    {
        _accessToken = null;
        _employeeId = null;
        _deviceId = null;
        _keyId = null;
        _keyVersion = 0;
        DownloadPackageButton.IsEnabled = false;
        OpenPackageButton.IsEnabled = false;
        SignOutButton.IsVisible = false;
    }

    private void ClearLocalProfile()
    {
        if (!string.IsNullOrWhiteSpace(_generatedPdfPath) &&
            File.Exists(_generatedPdfPath))
        {
            File.Delete(_generatedPdfPath);
        }

        _generatedPdfPath = null;
        ProfileFields.Children.Clear();
        ProfileFields.IsVisible = false;
        OpenPdfButton.IsVisible = false;
    }

    private void SetBusy(bool busy)
    {
        SignInButton.IsEnabled = !busy;
        DownloadPackageButton.IsEnabled = !busy && !string.IsNullOrWhiteSpace(_accessToken);
        OpenPackageButton.IsEnabled = !busy && !string.IsNullOrWhiteSpace(_accessToken);
    }

    private static Uri ParseApiBaseUri(string? value)
    {
        var trimmed = value?.Trim();
        if (!Uri.TryCreate(trimmed, UriKind.Absolute, out var uri) ||
            uri.Scheme != Uri.UriSchemeHttps)
        {
            throw new InvalidOperationException("Enter the HTTPS base URL for the Secure Data Platform API.");
        }

        return new Uri(uri.ToString().TrimEnd('/') + "/");
    }

    private static string ToPem(byte[] spki)
    {
        var body = Convert.ToBase64String(spki);
        var lines = Enumerable.Range(0, (body.Length + 63) / 64)
            .Select(index => body.Substring(index * 64, Math.Min(64, body.Length - index * 64)));
        return $"-----BEGIN PUBLIC KEY-----\n{string.Join('\n', lines)}\n-----END PUBLIC KEY-----\n";
    }

    private static string ReadApiError(JsonElement root)
    {
        return root.TryGetProperty("message", out var message)
            ? message.GetString() ?? "The API request failed."
            : "The API request failed.";
    }

    private static async Task<byte[]> ReadLimitedAsync(Stream input)
    {
        using var output = new MemoryStream();
        var buffer = new byte[81920];
        while (true)
        {
            var read = await input.ReadAsync(buffer);
            if (read == 0)
            {
                break;
            }

            if (output.Length + read > MaximumPdfBytes)
            {
                throw new InvalidDataException("The selected PDF exceeds the 100 MB size limit.");
            }
            await output.WriteAsync(buffer.AsMemory(0, read));
        }

        return output.ToArray();
    }
}
