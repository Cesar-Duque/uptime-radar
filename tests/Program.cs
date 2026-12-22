using System.Net;
using System.Text.Json;
static void Assert(bool value) { if (!value) throw new Exception("Alert assertion failed"); }
static Observation[] Probes(params int[] codes) => codes.Select((code,i) =>
    new Observation(DateTime.UnixEpoch.AddMinutes(-i), code)).ToArray();
var fake = new Fake();
using var http = new HttpClient(fake);
var alerts = new Alerts(http, "123:fake_token", "-987", "https://discord.com/api/webhooks/123/fixture");
foreach (var rows in new[]{Probes(500),Probes(500,200),Probes(200,500,200),Probes(0,503,500),Probes(200,200,500)})
    await alerts.Notify("demo", rows, 60, default);
Assert(fake.Requests == 0);
Assert(Alerts.Transition(Probes(500,500), 60) == "Indisponível");
Assert(Alerts.Transition(Probes(500,500), 20) is null);
Assert(Alerts.Transition(Probes(301,500,0),60) == "Recuperado");
await alerts.Notify("demo", Probes(0,500,200),60,default);
Assert(fake.Requests == 2 && alerts.Telegram.State == "sent" && alerts.Discord.State == "failed");
await alerts.Notify("demo", Probes(200,0,500),60,default);
Assert(fake.Requests == 4);
var invalid = new Alerts(http, "123:fake_token", "", "https://example.org/api/webhooks/123/fixture");
Assert(!invalid.Enabled && invalid.Discord.State == "invalid" && invalid.Telegram.State == "invalid");
var off = new Alerts(http,"","","");
Assert(!off.Enabled && off.Discord.State == "off");
Console.WriteLine("Transitions, isolation and payloads passed with fake transports.");

sealed class Fake : HttpMessageHandler
{
    public int Requests;
    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request,CancellationToken ct)
    {
        Requests++;
        var telegram = request.RequestUri!.Host == "api.telegram.org";
        var payload = JsonDocument.Parse(await request.Content!.ReadAsStringAsync(ct)).RootElement;
        var text = payload.GetProperty(telegram ? "text" : "content").GetString()!;
        if (!text.Contains(Requests <= 2 ? "Indisponível" : "Recuperado") ||
            (!telegram && payload.GetProperty("allowed_mentions").GetProperty("parse").GetArrayLength() != 0))
            throw new Exception("Invalid payload");
        if (!telegram) throw new HttpRequestException("simulated");
        return new HttpResponseMessage(HttpStatusCode.OK);
    }
}
