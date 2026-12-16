using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;

namespace SecureDataProfileViewer.Services;

public static class EmployeeProfilePackageV2
{
    private const int Version = 2;
    private const int AesKeyBytes = 32;
    private const int AesNonceBytes = 12;
    private const int AesTagBytes = 16;
    private const int HpkeEncBytes = 65;
    private const int HpkeCiphertextBytes = AesKeyBytes + AesTagBytes;
    private const string Kem = "DHKEM(P-256,HKDF-SHA256)";
    private const string Kdf = "HKDF-SHA256";
    private const string Aead = "AES-256-GCM";
    private static readonly byte[] HpkeLabelPrefix = Encoding.ASCII.GetBytes("HPKE-v1");
    private static readonly byte[] KemSuiteId = [0x4b, 0x45, 0x4d, 0x00, 0x10];
    private static readonly byte[] HpkeSuiteId = [0x48, 0x50, 0x4b, 0x45, 0x00, 0x10, 0x00, 0x01, 0x00, 0x02];
    private static readonly JsonSerializerOptions MetadataJsonOptions = new()
    {
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    public static JsonDocument Decrypt(
        JsonElement package,
        byte[] recipientPrivateKey,
        string expectedEmployeeId,
        string expectedDeviceId,
        string expectedKeyId,
        int expectedKeyVersion)
    {
        Require(package.GetProperty("version").GetInt32() == Version, "Unsupported package version.");
        Require(package.GetProperty("protocolVersion").GetInt32() == Version, "Unsupported protocol version.");
        Require(package.GetProperty("payloadType").GetString() == "employee-profile-json", "Unsupported payload type.");
        Require(package.GetProperty("payloadContentType").GetString() == "application/json", "Unsupported payload content type.");
        Require(package.GetProperty("contentType").GetString() == "application/pdf", "Unsupported output content type.");
        Require(package.GetProperty("keyEnvelope").GetProperty("algorithm").GetString() == "HPKE", "Unsupported key envelope.");
        Require(package.GetProperty("keyEnvelope").GetProperty("mode").GetString() == "base", "Unsupported HPKE mode.");
        Require(package.GetProperty("keyEnvelope").GetProperty("kem").GetString() == Kem, "Unsupported HPKE KEM.");
        Require(package.GetProperty("keyEnvelope").GetProperty("kdf").GetString() == Kdf, "Unsupported HPKE KDF.");
        Require(package.GetProperty("keyEnvelope").GetProperty("aead").GetString() == Aead, "Unsupported HPKE AEAD.");
        Require(package.GetProperty("encryption").GetProperty("algorithm").GetString() == Aead, "Unsupported payload encryption.");
        Require(package.GetProperty("integrity").GetProperty("algorithm").GetString() == "SHA-256", "Unsupported integrity algorithm.");

        var metadata = new
        {
            protocolVersion = Version,
            documentId = package.GetProperty("documentId").GetString(),
            employeeId = package.GetProperty("employeeId").GetString(),
            recipientDeviceId = package.GetProperty("recipientDeviceId").GetString(),
            recipientKeyId = package.GetProperty("recipientKeyId").GetString(),
            recipientKeyVersion = package.GetProperty("recipientKeyVersion").GetInt32(),
            fileName = package.GetProperty("fileName").GetString(),
            contentType = package.GetProperty("contentType").GetString(),
            createdAt = package.GetProperty("createdAt").GetString(),
            payloadType = package.GetProperty("payloadType").GetString(),
            payloadContentType = package.GetProperty("payloadContentType").GetString(),
            payloadAadContext = package.GetProperty("payloadAadContext").GetString(),
        };

        Require(metadata.employeeId == expectedEmployeeId, "Package employee does not match the signed-in user.");
        Require(metadata.recipientDeviceId == expectedDeviceId, "Package device does not match this installation.");
        Require(metadata.recipientKeyId == expectedKeyId, "Package key does not match this installation.");
        Require(metadata.recipientKeyVersion == expectedKeyVersion, "Package key version does not match this installation.");
        Require(metadata.fileName is not null && metadata.fileName.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase), "Invalid package filename.");
        Require(metadata.payloadAadContext is not null, "Missing payload AAD context.");
        Require(package.GetProperty("encryption").GetProperty("aadContext").GetString() == metadata.payloadAadContext, "Payload AAD context mismatch.");
        Require(recipientPrivateKey.Length is > 0 and <= 4096, "Invalid P-256 private key.");

        var encryption = package.GetProperty("encryption");
        var keyEnvelope = package.GetProperty("keyEnvelope");
        var integrity = package.GetProperty("integrity");
        var nonce = DecodeBase64(encryption.GetProperty("nonce").GetString(), "nonce");
        var ciphertext = DecodeBase64(encryption.GetProperty("ciphertext").GetString(), "ciphertext");
        var tag = DecodeBase64(encryption.GetProperty("tag").GetString(), "tag");
        var enc = DecodeBase64(keyEnvelope.GetProperty("enc").GetString(), "enc");
        var keyCiphertext = DecodeBase64(keyEnvelope.GetProperty("ciphertext").GetString(), "keyEnvelope.ciphertext");
        var expectedHash = DecodeBase64(integrity.GetProperty("ciphertextSha256").GetString(), "ciphertextSha256");
        Require(nonce.Length == AesNonceBytes && ciphertext.Length > 0 && tag.Length == AesTagBytes, "Invalid AES-GCM parameters.");
        Require(enc.Length == HpkeEncBytes && keyCiphertext.Length == HpkeCiphertextBytes, "Invalid HPKE parameters.");
        Require(expectedHash.Length == 32, "Invalid ciphertext digest.");

        var digestInput = new byte[nonce.Length + ciphertext.Length + tag.Length];
        Buffer.BlockCopy(nonce, 0, digestInput, 0, nonce.Length);
        Buffer.BlockCopy(ciphertext, 0, digestInput, nonce.Length, ciphertext.Length);
        Buffer.BlockCopy(tag, 0, digestInput, nonce.Length + ciphertext.Length, tag.Length);
        var actualHash = SHA256.HashData(digestInput);
        Require(CryptographicOperations.FixedTimeEquals(actualHash, expectedHash), "Profile ciphertext integrity check failed.");
        CryptographicOperations.ZeroMemory(digestInput);

        var metadataBytes = JsonSerializer.SerializeToUtf8Bytes(metadata, MetadataJsonOptions);
        var hpkeInfo = SHA256.HashData(metadataBytes);
        byte[] dataDek = Array.Empty<byte>();
        try
        {
            dataDek = DecryptHpke(
                recipientPrivateKey,
                enc,
                keyCiphertext,
                metadataBytes,
                hpkeInfo);
            Require(dataDek.Length == AesKeyBytes, "Recovered profile key has an invalid length.");
            var plaintext = new byte[ciphertext.Length];
            try
            {
                using var aes = new AesGcm(dataDek, AesTagBytes);
                aes.Decrypt(
                    nonce,
                    ciphertext,
                    tag,
                    plaintext,
                    Encoding.UTF8.GetBytes(metadata.payloadAadContext!));
                return JsonDocument.Parse(plaintext.ToArray());
            }
            finally
            {
                CryptographicOperations.ZeroMemory(plaintext);
            }
        }
        finally
        {
            CryptographicOperations.ZeroMemory(dataDek);
            CryptographicOperations.ZeroMemory(metadataBytes);
            CryptographicOperations.ZeroMemory(hpkeInfo);
        }
    }

    private static byte[] DecryptHpke(
        byte[] recipientPrivateKey,
        byte[] enc,
        byte[] ciphertext,
        byte[] aad,
        byte[] info)
    {
        Require(enc.Length == HpkeEncBytes && enc[0] == 0x04, "Invalid P-256 encapsulated key.");
        using var recipient = ECDiffieHellman.Create();
        recipient.ImportPkcs8PrivateKey(recipientPrivateKey, out var privateKeyBytesRead);
        Require(privateKeyBytesRead == recipientPrivateKey.Length, "Invalid P-256 private key.");

        var recipientParameters = recipient.ExportParameters(false);
        var recipientPublicKey = EncodeUncompressedPoint(
            recipientParameters.Q.X!,
            recipientParameters.Q.Y!);
        var peerParameters = new ECParameters
        {
            Curve = ECCurve.NamedCurves.nistP256,
            Q = new ECPoint
            {
                X = enc.AsSpan(1, 32).ToArray(),
                Y = enc.AsSpan(33, 32).ToArray(),
            },
        };
        using var peer = ECDiffieHellman.Create(peerParameters);
        var dh = Array.Empty<byte>();
        var kemContext = Array.Empty<byte>();
        var eaePrk = Array.Empty<byte>();
        var sharedSecret = Array.Empty<byte>();
        var pskIdHash = Array.Empty<byte>();
        var infoHash = Array.Empty<byte>();
        var keyScheduleContext = Array.Empty<byte>();
        var secret = Array.Empty<byte>();
        var key = Array.Empty<byte>();
        var nonce = Array.Empty<byte>();
        var tag = Array.Empty<byte>();
        var encryptedDek = Array.Empty<byte>();
        try
        {
            dh = recipient.DeriveRawSecretAgreement(peer.PublicKey);
            kemContext = Concat(enc, recipientPublicKey);
            eaePrk = LabeledExtract(KemSuiteId, Array.Empty<byte>(), "eae_prk", dh);
            sharedSecret = LabeledExpand(
                KemSuiteId,
                eaePrk,
                "shared_secret",
                kemContext,
                32);
            pskIdHash = LabeledExtract(HpkeSuiteId, Array.Empty<byte>(), "psk_id_hash", Array.Empty<byte>());
            infoHash = LabeledExtract(HpkeSuiteId, Array.Empty<byte>(), "info_hash", info);
            keyScheduleContext = Concat([0x00], pskIdHash, infoHash);
            secret = LabeledExtract(HpkeSuiteId, sharedSecret, "secret", Array.Empty<byte>());
            key = LabeledExpand(HpkeSuiteId, secret, "key", keyScheduleContext, AesKeyBytes);
            nonce = LabeledExpand(HpkeSuiteId, secret, "base_nonce", keyScheduleContext, AesNonceBytes);
            tag = ciphertext.AsSpan(ciphertext.Length - AesTagBytes, AesTagBytes).ToArray();
            encryptedDek = ciphertext.AsSpan(0, ciphertext.Length - AesTagBytes).ToArray();
            var dataDek = new byte[encryptedDek.Length];
            using (var aes = new AesGcm(key, AesTagBytes))
            {
                aes.Decrypt(nonce, encryptedDek, tag, dataDek, aad);
            }
            return dataDek;
        }
        finally
        {
            CryptographicOperations.ZeroMemory(dh);
            CryptographicOperations.ZeroMemory(kemContext);
            CryptographicOperations.ZeroMemory(eaePrk);
            CryptographicOperations.ZeroMemory(sharedSecret);
            CryptographicOperations.ZeroMemory(pskIdHash);
            CryptographicOperations.ZeroMemory(infoHash);
            CryptographicOperations.ZeroMemory(keyScheduleContext);
            CryptographicOperations.ZeroMemory(secret);
            CryptographicOperations.ZeroMemory(key);
            CryptographicOperations.ZeroMemory(nonce);
            CryptographicOperations.ZeroMemory(tag);
            CryptographicOperations.ZeroMemory(encryptedDek);
        }
    }

    private static byte[] LabeledExtract(
        byte[] suiteId,
        byte[] salt,
        string label,
        byte[] input)
    {
        var labeledInput = Concat(HpkeLabelPrefix, suiteId, Encoding.ASCII.GetBytes(label), input);
        var effectiveSalt = salt.Length == 0 ? new byte[32] : salt;
        using var hmac = new HMACSHA256(effectiveSalt);
        var result = hmac.ComputeHash(labeledInput);
        CryptographicOperations.ZeroMemory(labeledInput);
        return result;
    }

    private static byte[] LabeledExpand(
        byte[] suiteId,
        byte[] prk,
        string label,
        byte[] info,
        int length)
    {
        var lengthBytes = new[] { (byte)(length >> 8), (byte)length };
        var labeledInfo = Concat(
            lengthBytes,
            HpkeLabelPrefix,
            suiteId,
            Encoding.ASCII.GetBytes(label),
            info);
        var output = new byte[length];
        var previousBlock = Array.Empty<byte>();
        var offset = 0;
        byte counter = 1;
        while (offset < length)
        {
            var input = Concat(previousBlock, labeledInfo, [counter]);
            using var hmac = new HMACSHA256(prk);
            var block = hmac.ComputeHash(input);
            CryptographicOperations.ZeroMemory(input);
            if (previousBlock.Length > 0)
            {
                CryptographicOperations.ZeroMemory(previousBlock);
            }

            previousBlock = block;
            var copyLength = Math.Min(block.Length, length - offset);
            Buffer.BlockCopy(block, 0, output, offset, copyLength);
            offset += copyLength;
            counter++;
        }

        CryptographicOperations.ZeroMemory(previousBlock);
        CryptographicOperations.ZeroMemory(labeledInfo);
        return output;
    }

    private static byte[] EncodeUncompressedPoint(byte[] x, byte[] y)
    {
        Require(x.Length == 32 && y.Length == 32, "Invalid P-256 public key.");
        return Concat([0x04], x, y);
    }

    private static byte[] Concat(params byte[][] arrays)
    {
        var result = new byte[arrays.Sum(array => array.Length)];
        var offset = 0;
        foreach (var array in arrays)
        {
            Buffer.BlockCopy(array, 0, result, offset, array.Length);
            offset += array.Length;
        }
        return result;
    }

    private static byte[] DecodeBase64(string? value, string field)
    {
        Require(!string.IsNullOrEmpty(value), $"{field} is missing.");
        byte[] decoded;
        try
        {
            decoded = Convert.FromBase64String(value!);
        }
        catch (FormatException)
        {
            throw new InvalidDataException($"{field} must be base64.");
        }

        Require(Convert.ToBase64String(decoded) == value, $"{field} must be canonical base64.");
        return decoded;
    }

    private static void Require(bool condition, string message)
    {
        if (!condition)
        {
            throw new InvalidDataException(message);
        }
    }
}
