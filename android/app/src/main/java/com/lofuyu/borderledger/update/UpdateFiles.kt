package com.lofuyu.borderledger.update

import java.io.File
import java.io.IOException
import java.io.InputStream
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.security.MessageDigest

internal data class ApkIdentity(val packageName: String, val versionCode: Long, val versionName: String, val signer: String)

internal fun matchesUpdate(candidate: AndroidReleaseCandidate, installed: ApkIdentity, archive: ApkIdentity) =
    installed.packageName == archive.packageName && archive.versionCode > installed.versionCode &&
        archive.versionCode == candidate.versionCode && archive.versionName == candidate.versionName &&
        archive.signer == installed.signer && archive.signer.equals(candidate.signingCertificateSha256, ignoreCase = true)

internal fun ByteArray.hexDigest() = joinToString("") { "%02x".format(it) }

internal fun AndroidReleaseCandidate.verifyBytes(size: Long, digest: MessageDigest) {
    if (size != apkSize || !digest.digest().hexDigest().equals(apkSha256, true)) {
        throw IOException("Update download failed verification.")
    }
}

internal class UpdateFiles(directory: File) {
    val partial = File(directory, "download.part")
    val apk = File(directory, "update.apk")

    fun download(candidate: AndroidReleaseCandidate, input: InputStream, progress: (Long) -> Unit) {
        try {
            input.use { copyVerified(candidate, it, progress) }
            Files.move(partial.toPath(), apk.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
        } finally {
            partial.delete()
        }
    }

    private fun copyVerified(candidate: AndroidReleaseCandidate, input: InputStream, progress: (Long) -> Unit) {
        val digest = MessageDigest.getInstance("SHA-256")
        var total = 0L
        partial.parentFile?.mkdirs()
        partial.outputStream().use { output ->
            val buffer = ByteArray(64 * 1024)
            while (true) {
                val read = input.read(buffer)
                if (read == -1) break
                total += read
                if (total > candidate.apkSize) throw IOException("Update exceeds its published size.")
                output.write(buffer, 0, read)
                digest.update(buffer, 0, read)
                progress(total)
            }
            output.fd.sync()
        }
        candidate.verifyBytes(total, digest)
    }

    fun clear() {
        partial.delete()
        apk.delete()
    }
}
