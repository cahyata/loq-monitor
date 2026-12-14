// LOQ Monitor | EventLogSource (the Windows Event Log reader behind EventHistory)
// Author: cahyata
// Copyright (c) 2026 cahyata
using System.Diagnostics.Eventing.Reader;
using System.Globalization;

static partial class EventHistory
{
    /// <summary>
    /// The real source of rows: it runs one described read through EventLogReader and records a log
    /// that could not be read. It only reads; all deciding happens in the other half of EventHistory.
    /// </summary>
    sealed class WindowsEventSource : ISource
    {
        public void Read(Query query, string xpath, Action<Row> take, Action<string> failed)
        {
            try
            {
                using var reader = new EventLogReader(new EventLogQuery(query.Log, PathType.LogName, xpath) { ReverseDirection = true });
                for (var n = 0; n < query.Limit; n++)
                {
                    using var e = reader.ReadEvent();
                    if (e is null) break;
                    Row row;
                    try { row = ToRow(e, query.IncludeXml); } catch { continue; /* skip an entry that cannot be read */ }
                    take(row);
                }
            }
            catch { failed(query.Log); }
        }

        static Row ToRow(EventRecord e, bool includeXml)
        {
            var properties = new string?[e.Properties.Count];
            for (var i = 0; i < properties.Length; i++)
            {
                var v = Convert.ToString(e.Properties[i].Value, CultureInfo.InvariantCulture)?.Trim();
                properties[i] = string.IsNullOrEmpty(v) ? null : v;
            }
            var at = new DateTimeOffset(e.TimeCreated ?? DateTime.Now).ToUnixTimeMilliseconds();
            return new Row(at, e.Id, e.ProviderName ?? "", e.Level, properties, includeXml ? e.ToXml() : null);
        }
    }

    public static Result Collect(int days) => Collect(days, new WindowsEventSource(),
        since => ChangeHistory.Drivers(
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), "DriverStore", "FileRepository"), since));
}
