package expo.modules.monthwiseauth

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import javax.crypto.Mac
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec

private const val iterations = 600_000

class MonthwiseAuthModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("MonthwiseAuth")
    AsyncFunction("derivePassword") { password: String, saltHex: String ->
      val salt = saltHex.chunked(2).map { it.toInt(16).toByte() }.toByteArray()
      val key = if (android.os.Build.VERSION.SDK_INT >= 26) {
        val spec = PBEKeySpec(password.toCharArray(), salt, iterations, 256)
        try {
          SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded
        } finally {
          spec.clearPassword()
        }
      } else {
        deriveLegacy(password, salt)
      }
      key.joinToString("") { "%02x".format(it.toInt() and 0xff) }
    }
  }
}

private fun deriveLegacy(password: String, salt: ByteArray): ByteArray {
  // PBKDF2 uses one HMAC block for a 32-byte SHA-256 verifier.
  val mac = Mac.getInstance("HmacSHA256")
  mac.init(SecretKeySpec(password.toByteArray(Charsets.UTF_8), "HmacSHA256"))
  var block = mac.doFinal(salt + byteArrayOf(0, 0, 0, 1))
  val result = block.copyOf()
  repeat(iterations - 1) {
    block = mac.doFinal(block)
    for (index in result.indices) {
      result[index] = (result[index].toInt() xor block[index].toInt()).toByte()
    }
  }
  return result
}
