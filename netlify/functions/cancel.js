const { createClient } = require("@supabase/supabase-js");

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: JSON.stringify({ error: "Method Not Allowed" }) };
  }

  let payload = {};
  try {
    payload = JSON.parse(event.body || "{}");
  } catch {
    return { statusCode: 400, body: JSON.stringify({ error: "Invalid JSON" }) };
  }

  const token = payload.token;
  if (!token) return { statusCode: 400, body: JSON.stringify({ error: "Missing token" }) };

  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return { statusCode: 500, body: JSON.stringify({ error: "Server misconfigured" }) };
  }

  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

  try {
    const { data, error } = await supabase
      .from("reservations")
      .update({ status: "cancelled", cancelled_by: "client" })
      .eq("cancel_token", token)
      .eq("status", "reserved")
      .select("firstName")
      .maybeSingle();

    if (error) throw error;
    if (!data) {
      return { statusCode: 404, body: JSON.stringify({ error: "This reservation can no longer be cancelled." }) };
    }

    return {
      statusCode: 200,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ success: true, firstName: data.firstName }),
    };
  } catch (err) {
    console.error("Cancel error:", err);
    return { statusCode: 500, body: JSON.stringify({ error: "Something went wrong." }) };
  }
};
