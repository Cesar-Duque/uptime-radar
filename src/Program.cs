using System.Diagnostics;
using Npgsql;

var builder = WebApplication.CreateBuilder(args);
var config = builder.Configuration;
var sites = config.GetSection("Sites").Get<Dictionary<string, string>>() ?? [];
if (sites.Count == 0 || sites.Values.Any(url => !Uri.TryCreate(url, UriKind.Absolute, out var uri)
    || uri.Scheme != Uri.UriSchemeHttps || uri.UserInfo.Length > 0 || !string.IsNullOrEmpty(uri.Query)))
    throw new InvalidOperationException("Configure public HTTPS endpoints without credentials or query strings.");
var interval = Math.Clamp(config.GetValue("IntervalSeconds", 60), 30, 3600);
builder.Services.AddSingleton(new Settings(sites, interval));
builder.Services.AddSingleton(_ => NpgsqlDataSource.Create(config.GetConnectionString("Radar")
    ?? throw new InvalidOperationException("Missing ConnectionStrings__Radar")));
builder.Services.AddSingleton<History>();
builder.Services.AddHttpClient("probe", client =>
{
    client.Timeout = TimeSpan.FromSeconds(8);
    client.DefaultRequestHeaders.UserAgent.ParseAdd("UptimeRadar/2.0");
}).ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false });
builder.Services.AddSingleton(_ => new HttpClient(new HttpClientHandler
{
    AllowAutoRedirect = false, UseCookies = false
}) { Timeout = TimeSpan.FromSeconds(5) });
builder.Services.AddSingleton(sp => new Alerts(sp.GetRequiredService<HttpClient>(),
    config["Alerts:TelegramToken"]?.Trim() ?? "", config["Alerts:TelegramChat"]?.Trim() ?? "",
    config["Alerts:DiscordWebhook"]?.Trim() ?? ""));
builder.Services.AddHostedService<MonitorWorker>();
var app = builder.Build();
await app.Services.GetRequiredService<History>().Initialize();
app.UseDefaultFiles();
app.UseStaticFiles();
app.MapGet("/health", async (NpgsqlDataSource db, CancellationToken ct) =>
{
    await using var cmd = db.CreateCommand("SELECT 1");
    await cmd.ExecuteScalarAsync(ct);
    return Results.Ok(new { status = "ready" });
});
app.MapGet("/api/status", async (History history, Alerts channels, CancellationToken ct) =>
    new { interval, alerts = new { channels.Telegram, channels.Discord }, services = await history.Read(ct) });
await app.RunAsync();

record Settings(Dictionary<string, string> Sites, int Interval);
record Sample(DateTime At, int Code, int Ms, string? Error);
record Service(string Name, string Url, List<Sample> Samples);

sealed class History(NpgsqlDataSource db, Settings config)
{
    public async Task Initialize()
    {
        await using var cmd = db.CreateCommand("""
            CREATE TABLE IF NOT EXISTS probes (
              url text NOT NULL, at timestamptz NOT NULL, code integer NOT NULL,
              ms integer NOT NULL, error text, PRIMARY KEY (url,at)
            );
            CREATE INDEX IF NOT EXISTS probes_at ON probes(at);
            """);
        await cmd.ExecuteNonQueryAsync();
    }

    public async Task Save(string url, Sample sample, CancellationToken ct)
    {
        await using var cmd = db.CreateCommand("INSERT INTO probes(url,at,code,ms,error) VALUES ($1,$2,$3,$4,$5)");
        cmd.Parameters.AddWithValue(url);
        cmd.Parameters.AddWithValue(sample.At);
        cmd.Parameters.AddWithValue(sample.Code);
        cmd.Parameters.AddWithValue(sample.Ms);
        cmd.Parameters.AddWithValue(NpgsqlTypes.NpgsqlDbType.Text, (object?)sample.Error ?? DBNull.Value);
        await cmd.ExecuteNonQueryAsync(ct);
    }

    public async Task<List<Observation>> Recent(string url, CancellationToken ct)
    {
        await using var cmd = db.CreateCommand("SELECT at,code FROM probes WHERE url=$1 ORDER BY at DESC LIMIT 3");
        cmd.Parameters.AddWithValue(url);
        await using var reader = await cmd.ExecuteReaderAsync(ct);
        var result = new List<Observation>();
        while (await reader.ReadAsync(ct))
            result.Add(new Observation(reader.GetDateTime(0), reader.GetInt32(1)));
        return result;
    }

    public async Task Prune(CancellationToken ct)
    {
        await using var cmd = db.CreateCommand("DELETE FROM probes WHERE at < now() - interval '24 hours'");
        await cmd.ExecuteNonQueryAsync(ct);
    }

    public async Task<Service[]> Read(CancellationToken ct)
    {
        var services = config.Sites.Select(s => new Service(s.Key, s.Value, [])).ToArray();
        await using var cmd = db.CreateCommand("""
            SELECT url,at,code,ms,error FROM probes
            WHERE at >= now() - interval '24 hours' ORDER BY at
            """);
        await using var rows = await cmd.ExecuteReaderAsync(ct);
        while (await rows.ReadAsync(ct))
            foreach (var service in services.Where(s => s.Url == rows.GetString(0)))
                service.Samples.Add(new Sample(rows.GetDateTime(1), rows.GetInt32(2),
                    rows.GetInt32(3), rows.IsDBNull(4) ? null : rows.GetString(4)));
        return services;
    }
}

sealed class MonitorWorker(History history, Alerts alerts, Settings settings, IHttpClientFactory factory,
    ILogger<MonitorWorker> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(settings.Interval));
        do
        {
            try
            {
                await Parallel.ForEachAsync(settings.Sites.Values.Distinct(),
                    new ParallelOptions { MaxDegreeOfParallelism = 4, CancellationToken = ct }, Probe);
                await history.Prune(ct);
            }
            catch (Exception ex) when (!ct.IsCancellationRequested)
            {
                log.LogError(ex, "Probe cycle failed. Retrying next interval.");
            }
        } while (await timer.WaitForNextTickAsync(ct));
    }

    private async ValueTask Probe(string url, CancellationToken ct)
    {
        using var client = factory.CreateClient("probe");
        var watch = Stopwatch.StartNew();
        int code = 0;
        string? error = null;
        try
        {
            using var response = await client.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, ct);
            code = (int)response.StatusCode;
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested) { error = "Timeout"; }
        catch (HttpRequestException ex) { error = ex.HttpRequestError.ToString(); }
        await history.Save(url, new Sample(DateTime.UtcNow, code, (int)watch.ElapsedMilliseconds, error), ct);
        if (alerts.Enabled)
        {
            var name = settings.Sites.First(pair => pair.Value == url).Key;
            await alerts.Notify(name, await history.Recent(url, ct), settings.Interval, ct);
        }
    }
}
