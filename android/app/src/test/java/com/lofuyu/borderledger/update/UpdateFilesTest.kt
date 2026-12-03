package com.lofuyu.borderledger.update

import java.io.IOException
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class UpdateFilesTest {
    @get:Rule val temp = TemporaryFolder()
    private val bytes = "abc".toByteArray()
    private val digest = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    private val target = AndroidReleaseCandidate(11L, "1.1", "unused", 3L, digest, "signer")

    @Test fun onlyCompleteMatchingBytesArePublished() {
        val files = UpdateFiles(temp.root)
        listOf("ab", "abcd", "xyz").forEach {
            assertThrows(IOException::class.java) { files.download(target, it.byteInputStream()) {} }
            assertFalse(files.apk.exists())
            assertFalse(files.partial.exists())
        }
        files.download(target, bytes.inputStream()) { assertEquals(3L, it) }
        assertArrayEquals(bytes, files.apk.readBytes())
    }

    @Test fun interruptionOrDiskFailureDoesNotPublishAnApk() {
        val files = UpdateFiles(temp.root)
        assertThrows(IOException::class.java) {
            files.download(target, bytes.inputStream()) { throw IOException("canceled") }
        }
        assertFalse(files.apk.exists())
        assertFalse(files.partial.exists())
        files.partial.mkdir()
        assertThrows(IOException::class.java) { files.download(target, bytes.inputStream()) {} }
        assertFalse(files.apk.exists())
    }

    @Test fun restartedDownloadReplacesInterruptedBytesAndCleanupKeepsOtherFiles() {
        val files = UpdateFiles(temp.root)
        val unrelated = temp.newFile("statement.pdf").apply { writeText("keep") }
        files.partial.writeText("interrupted previous process")
        files.download(target, bytes.inputStream()) {}
        assertArrayEquals(bytes, files.apk.readBytes())
        assertFalse(files.partial.exists())
        files.clear()
        assertFalse(files.apk.exists())
        assertEquals("keep", unrelated.readText())
    }

    @Test fun allIdentityFieldsMustMatchAndInstalledVersionMustBeOlder() {
        val installed = ApkIdentity("pkg", 10, "1.0", "signer")
        val archive = ApkIdentity("pkg", 11, "1.1", "signer")
        assertTrue(matchesUpdate(target, installed, archive))
        listOf(archive.copy(packageName = "other"), archive.copy(signer = "other"),
            archive.copy(versionCode = 12), archive.copy(versionName = "wrong")).forEach {
            assertFalse(matchesUpdate(target, installed, it))
        }
        assertFalse(matchesUpdate(target, archive, archive))
        assertFalse(matchesUpdate(target.copy(signingCertificateSha256 = "other"), installed, archive))
    }
}
