// LOQ Monitor | OnDemandReadings (the readings the sensor service offers)
// Author: cahyata
// Copyright (c) 2026 cahyata

sealed partial class OnDemandReadings
{
    /// <summary>
    /// The five readings a client can ask for. The full program list shares <c>processes</c> with the ranking: it
    /// only keeps the sampler scanning so the list appears in the same field. The reader fills <c>limits</c> itself,
    /// from the firmware, no more often than every five seconds.
    /// </summary>
    public static OnDemandReadings ForService(FpsMeter fps, ProcessSampler procs, NetProbe net, SensorReader reader) =>
        new([
            new("fps", fps, snap => snap with { Fps = fps.Current() }, fps.Tick),
            new("procs", procs, snap => snap with { Processes = procs.Current }),
            new("programs", procs.ListDemand),
            new("net", net, snap => snap with { Network = net.Current }),
            new("limits", reader.LimitsDemand),
        ], fps, procs, net, reader);
}
