export default async function handler(req, res) {
    if (req.method !== "POST") {
        return res.status(405).json({
            error: "Method not allowed"
        });
    }

    try {
        const { action, usb_id } = req.body ?? {};

        // =========================================================
        // Normalize USB ID
        // =========================================================

        const normalizedUsbId =
            typeof usb_id === "string"
                ? usb_id.trim().toUpperCase()
                : "";

        if (
            normalizedUsbId.length < 1 ||
            normalizedUsbId.length > 500
        ) {
            return res.status(400).json({
                error: "Invalid usb_id"
            });
        }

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
                `&usb_id=eq.${encodeURIComponent(
                    normalizedUsbId
                )}`;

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
                            usb_id: normalizedUsbId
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
        // INVALID ACTION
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
