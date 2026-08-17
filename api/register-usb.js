export default async function handler(req, res) {
    if (req.method !== "POST") {
        return res.status(405).json({
            error: "Method not allowed"
        });
    }

    try {
        const { usb_id } = req.body ?? {};

        if (
            typeof usb_id !== "string" ||
            usb_id.length < 1 ||
            usb_id.length > 500
        ) {
            return res.status(400).json({
                error: "Invalid usb_id"
            });
        }

        const supabaseUrl = process.env.SUPABASE_URL;
        const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

        if (!supabaseUrl || !supabaseKey) {
            return res.status(500).json({
                error: "Server configuration error"
            });
        }

        const response = await fetch(
            `${supabaseUrl}/rest/v1/usb_drives`,
            {
                method: "POST",
                headers: {
                    "apikey": supabaseKey,
                    "Authorization": `Bearer ${supabaseKey}`,
                    "Content-Type": "application/json",
                    "Prefer":
                        "resolution=ignore-duplicates,return=minimal"
                },
                body: JSON.stringify({
                    usb_id
                })
            }
        );

        const body = await response.text();

        if (!response.ok) {
            return res.status(response.status).json({
                error: "Supabase request failed",
                details: body
            });
        }

        return res.status(200).json({
            success: true
        });
    }
    catch (error) {
        return res.status(500).json({
            error: "Internal server error"
        });
    }
}
