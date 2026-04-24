// Supabase Init
const sb = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

// Signup
async function signup() {
  const email = document.getElementById("email").value;
  const password = document.getElementById("password").value;

  const { error } = await sb.auth.signUp({ email, password });

  if (error) {
    alert(error.message);
  } else {
    alert("Signup successful");
  }
}

// Login
async function login() {
  const email = document.getElementById("email").value;
  const password = document.getElementById("password").value;

  const { error } = await sb.auth.signInWithPassword({ email, password });

  if (error) {
    alert(error.message);
  } else {
    alert("Login successful");
  }
}

// Logout
async function logout() {
  await sb.auth.signOut();
  alert("Logged out");
}