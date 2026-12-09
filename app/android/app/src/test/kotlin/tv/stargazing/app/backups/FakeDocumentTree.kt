/*
 * A picked folder in memory for the JVM tests of TreeBackupFolder: documents by id, a provider
 * that may or may not rename, may name documents otherwise than asked (as providers do beside a
 * file of the same name), and fails a write on demand.
 */
package tv.stargazing.app.backups

import java.io.IOException

class FakeDocumentTree(
    private val renames: Boolean = true,
) : DocumentTree {
    val contents = linkedMapOf<String, ByteArray>()
    val documents = linkedMapOf<String, DocumentTree.Document>()
    var available = true
    var failWrites = false

    /** How the provider names a document asked as a name: as asked, unless told otherwise. */
    var nameAs: (String) -> String = { it }
    private var nextId = 0

    fun add(name: String, text: String = "{}", isDirectory: Boolean = false) {
        val document = DocumentTree.Document("document-${nextId++}", name, isDirectory)
        documents[document.id] = document
        if (!isDirectory) contents[document.id] = text.toByteArray()
    }

    fun names(): List<String> = documents.values.map { it.name }.sorted()

    fun text(name: String): String? = documents.values.firstOrNull { it.name == name }?.let { contents[it.id]?.decodeToString() }

    override fun isAvailable(): Boolean = available

    override fun children(): List<DocumentTree.Document> = documents.values.toList()

    override fun create(name: String, mimeType: String): DocumentTree.Document {
        val document = DocumentTree.Document("document-${nextId++}", nameAs(name), false)
        documents[document.id] = document
        contents[document.id] = ByteArray(0)
        return document
    }

    override fun write(document: DocumentTree.Document, bytes: ByteArray) {
        if (failWrites) throw IOException("write failed: ENOSPC (No space left on device)")
        contents[document.id] = bytes
    }

    override fun read(document: DocumentTree.Document): ByteArray? = contents[document.id]

    override fun canRename(document: DocumentTree.Document): Boolean = renames

    override fun rename(document: DocumentTree.Document, name: String): DocumentTree.Document {
        val renamed = document.copy(name = nameAs(name))
        documents[document.id] = renamed
        return renamed
    }

    override fun delete(document: DocumentTree.Document) {
        documents.remove(document.id) ?: throw IOException("no such document")
        contents.remove(document.id)
    }
}
