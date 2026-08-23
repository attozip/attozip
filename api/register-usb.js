export default async function handler(req, res) {
    if (req.method !== "POST") {
        return res.status(405).json({
            error: "Method not allowed"
        });
    }

    try {
        const { action, usb_id } = req.body ?? {};

        // =========================================================
        // Validate USB ID
        // No trimming
        // No upper/lower case conversion
        // No normalization
        // =========================================================

        if (
            typeof usb_id !== "string" ||
            usb_id.length < 1 ||
            usb_id.length > 500
        ) {
            return res.status(400).json({
                error: "Invalid usb_id"
            });
        }

        // =========================================================
        // Supabase configuration
        // =========================================================

        const supabaseUrl =
            process.env.SUPABASE_URL;

        const supabaseKey =
            process.env.SUPABASE_SERVICE_ROLE_KEY;

        if (!supabaseUrl || !supabaseKey) {
            return res.status(500).json({
                error: "Server configuration error"
            });
        }

        const headers = {
            "apikey": supabaseKey,
            "Authorization": `Bearer ${supabaseKey}`,
            "Content-Type": "application/json"
        };

        // =========================================================
        // CHECK
        // =========================================================

        if (action === "check") {
            const url =
                `${supabaseUrl}/rest/v1/usb_drives` +
                `?select=usb_id` +
                `&usb_id=eq.${encodeURIComponent(usb_id)}`;

            const response = await fetch(url, {
                method: "GET",
                headers
            });

            const body =
                await response.text();

            if (!response.ok) {
                return res.status(
                    response.status
                ).json({
                    error:
                        "Supabase request failed",
                    details: body
                });
            }

            let data;

            try {
                data = JSON.parse(body);
            }
            catch {
                return res.status(500).json({
                    error:
                        "Invalid Supabase response"
                });
            }

            return res.status(200).json({
                registered:
                    Array.isArray(data) &&
                    data.length > 0
            });
        }

        // =========================================================
        // REGISTER
        // =========================================================

        if (action === "register") {
            const response =
                await fetch(
                    `${supabaseUrl}/rest/v1/usb_drives`,
                    {
                        method: "POST",

                        headers: {
                            ...headers,
                            "Prefer":
                                "resolution=ignore-duplicates,return=minimal"
                        },

                        body: JSON.stringify({
                            usb_id: usb_id
                        })
                    }
                );

            const body =
                await response.text();

            if (!response.ok) {
                return res.status(
                    response.status
                ).json({
                    error:
                        "Supabase request failed",
                    details: body
                });
            }

            return res.status(200).json({
                success: true
            });
        }

        // =========================================================
        // Invalid action
        // =========================================================

        return res.status(400).json({
            error: "Invalid action"
        });
    }
    catch (error) {
        console.error(error);

        return res.status(500).json({
            error: "Internal server error"
        });
    }
}
