/*
 * The documents of a folder picked through the Storage Access Framework, through
 * DocumentsContract: its direct children only, by the tree URI the picker granted (and whose
 * permission the app keeps, see BackupFolders.kt). Every document is addressed through that tree,
 * so the provider refuses anything outside it.
 */
package tv.stargazing.app.backups

import android.content.ContentResolver
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document as Columns
import java.io.FileOutputStream
import java.io.IOException
import java.io.SyncFailedException

/** The picked folder [treeUri]. */
class ContentDocumentTree(private val resolver: ContentResolver, private val treeUri: Uri) : DocumentTree {
    private val rootId: String = DocumentsContract.getTreeDocumentId(treeUri)
    private val rootUri: Uri = DocumentsContract.buildDocumentUriUsingTree(treeUri, rootId)

    override fun isAvailable(): Boolean =
        try {
            resolver.query(rootUri, arrayOf(Columns.COLUMN_MIME_TYPE), null, null, null)?.use { cursor ->
                cursor.moveToFirst() && cursor.getString(0) == Columns.MIME_TYPE_DIR
            } ?: false
        } catch (_: RuntimeException) {
            // A provider throws for a folder that is gone, or whose permission was withdrawn.
            false
        }

    /** The folder's name, as the provider shows it. */
    fun name(): String? =
        resolver.query(rootUri, arrayOf(Columns.COLUMN_DISPLAY_NAME), null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) cursor.getString(0) else null
        }

    override fun children(): List<DocumentTree.Document> {
        val children = mutableListOf<DocumentTree.Document>()
        val uri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, rootId)
        val columns = arrayOf(Columns.COLUMN_DOCUMENT_ID, Columns.COLUMN_DISPLAY_NAME, Columns.COLUMN_MIME_TYPE)
        resolver.query(uri, columns, null, null, null)?.use { cursor ->
            while (cursor.moveToNext()) {
                val id = cursor.getString(0) ?: continue
                val name = cursor.getString(1) ?: continue
                children += DocumentTree.Document(id, name, cursor.getString(2) == Columns.MIME_TYPE_DIR)
            }
        } ?: throw IOException("the folder can't be listed")
        return children
    }

    override fun create(name: String, mimeType: String): DocumentTree.Document {
        val uri = DocumentsContract.createDocument(resolver, rootUri, mimeType, name) ?: throw IOException("not created")
        return documentAt(uri)
    }

    override fun write(document: DocumentTree.Document, bytes: ByteArray) {
        val descriptor = resolver.openFileDescriptor(uriOf(document), "wt") ?: throw IOException("can't be written")
        descriptor.use {
            FileOutputStream(it.fileDescriptor).use { stream ->
                stream.write(bytes)
                try {
                    stream.fd.sync()
                } catch (_: SyncFailedException) {
                    // A provider whose files aren't on this device's disk (a cloud drive) can't
                    // sync them; it stores the file once the descriptor is closed.
                }
            }
        }
    }

    override fun read(document: DocumentTree.Document): ByteArray? =
        (resolver.openInputStream(uriOf(document)) ?: throw IOException("can't be read")).use(::readAtMost)

    override fun canRename(document: DocumentTree.Document): Boolean =
        resolver.query(uriOf(document), arrayOf(Columns.COLUMN_FLAGS), null, null, null)?.use { cursor ->
            cursor.moveToFirst() && cursor.getInt(0) and Columns.FLAG_SUPPORTS_RENAME != 0
        } ?: false

    override fun rename(document: DocumentTree.Document, name: String): DocumentTree.Document {
        val uri = DocumentsContract.renameDocument(resolver, uriOf(document), name) ?: throw IOException("not renamed")
        return documentAt(uri)
    }

    override fun delete(document: DocumentTree.Document) {
        if (!DocumentsContract.deleteDocument(resolver, uriOf(document))) throw IOException("not deleted")
    }

    private fun uriOf(document: DocumentTree.Document): Uri = DocumentsContract.buildDocumentUriUsingTree(treeUri, document.id)

    private fun documentAt(uri: Uri): DocumentTree.Document {
        val columns = arrayOf(Columns.COLUMN_DOCUMENT_ID, Columns.COLUMN_DISPLAY_NAME, Columns.COLUMN_MIME_TYPE)
        return resolver.query(uri, columns, null, null, null)?.use { cursor ->
            if (!cursor.moveToFirst()) return@use null
            DocumentTree.Document(
                cursor.getString(0) ?: return@use null,
                cursor.getString(1) ?: return@use null,
                cursor.getString(2) == Columns.MIME_TYPE_DIR,
            )
        } ?: throw IOException("no document at $uri")
    }
}
