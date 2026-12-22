using System.Net.Http.Json;
using System.Text.RegularExpressions;

record Observation(DateTime At, int Code);
record Delivery(string State, DateTime? AttemptedAt = null);

sealed class Alerts(HttpClient client, string telegram, string chat, string discord)
{
    private readonly bool telegramReady = Regex.IsMatch(telegram, @"\A[0-9]+:[a-zA-Z0-9_-]+\z")
        && Regex.IsMatch(chat, @"\A(-?[0-9]+|@[a-zA-Z0-9_]+)\z");
    private readonly bool discordReady = Regex.IsMatch(discord,
        @"\Ahttps://discord\.com/api(?:/v[0-9]+)?/webhooks/[0-9]+/[a-zA-Z0-9_.-]+\z");

    private volatile Delivery? telegramLast;
    private volatile Delivery? discordLast;
    public bool Enabled => telegramReady || discordReady;
    public Delivery Telegram => telegramLast ?? new Delivery(telegramReady ? "ready" :
        telegram.Length + chat.Length == 0 ? "off" : "invalid");
    public Delivery Discord => discordLast ?? new Delivery(discordReady ? "ready" :
        discord.Length == 0 ? "off" : "invalid");

    // Newest first. The last three persisted probes also cover short restarts.
    public static string? Transition(IReadOnlyList<Observation> recent, int interval)
    {
        static bool Up(Observation p) => p.Code is >= 200 and < 400;
        bool Adjacent(int i) => recent.Count > i &&
            (recent[i-1].At - recent[i].At).TotalSeconds <= interval * 2.5;
        if (!Adjacent(1) || Up(recent[1])) return null;
        var confirmed = Adjacent(2) && !Up(recent[2]);
        if (Up(recent[0])) return confirmed ? "Recuperado" : null;
        return confirmed ? null : "Indisponível";
    }

    public async Task Notify(string name, IReadOnlyList<Observation> recent, int interval, CancellationToken ct)
    {
        var change = Transition(recent, interval);
        if (change is null) return;
        var last = recent[0];
        var result = last.Code == 0 ? "Falha de conexão" : $"HTTP {last.Code}";
        var text = $"Uptime Radar · {change}\n{name[..Math.Min(name.Length, 150)]}\n{result} · {last.At:dd/MM/yyyy HH:mm:ss} UTC";
        var jobs = new List<Task>();
        if (telegramReady)
            jobs.Add(Send($"https://api.telegram.org/bot{telegram}/sendMessage",
                new { chat_id = chat, text, link_preview_options = new { is_disabled = true } },
                d => telegramLast = d, ct));
        if (discordReady)
            jobs.Add(Send(discord + "?wait=true",
                new { content = text, allowed_mentions = new { parse = Array.Empty<string>() } },
                d => discordLast = d, ct));
        await Task.WhenAll(jobs);
    }

    private async Task Send(string endpoint, object body, Action<Delivery> record, CancellationToken ct)
    {
        // Never log the request URI or exceptions containing channel credentials.
        var success = false;
        try
        {
            using var res = await client.PostAsJsonAsync(endpoint, body, ct);
            success = res.IsSuccessStatusCode;
        }
        catch (HttpRequestException) { }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested) { }
        record(new Delivery(success ? "sent" : "failed", DateTime.UtcNow));
    }
}
