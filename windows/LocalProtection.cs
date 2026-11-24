using System;
using System.IO;
using System.Security.Cryptography;
using System.Text;

namespace Kritado {
    internal static class LocalProtection {
        private static readonly byte[] Context=Encoding.UTF8.GetBytes("Kritado workspace v1");

        internal static string Encrypt(string value){
            if(value==null)return null;
            try{
                return Convert.ToBase64String(ProtectedData.Protect(Encoding.UTF8.GetBytes(value),Context,DataProtectionScope.CurrentUser));
            }catch(CryptographicException error){
                throw new IOException("Kritado could not protect data for this Windows account.",error);
            }
        }

        internal static string Decrypt(string value){
            if(value==null)return null;
            try{
                return Encoding.UTF8.GetString(ProtectedData.Unprotect(Convert.FromBase64String(value),Context,DataProtectionScope.CurrentUser));
            }catch(CryptographicException error){
                throw new IOException("This data could not be unlocked by the current Windows account. Use a workspace backup to transfer it.",error);
            }catch(FormatException error){
                throw new IOException("The protected workspace record is damaged.",error);
            }
        }
    }
}
