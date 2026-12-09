export function AuthError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p className="authError" role="alert">
      {message}
    </p>
  );
}

export function AuthNotice({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p className="authNotice" role="status">
      {message}
    </p>
  );
}
