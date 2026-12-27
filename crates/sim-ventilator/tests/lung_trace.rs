//! 観察用の肺容積と、通常の 7 チャンネルの独立性。
use sim_ventilator::Sim;

#[test]
fn observing_volume_does_not_change_simulation() {
    let scenario = include_str!("fixtures/linear.json");
    let mut observed = Sim::new(scenario, 1).unwrap();
    let mut normal = Sim::new(scenario, 1).unwrap();
    observed.start_lung_trace();
    for ticks in [123, 4_877, 5_000] {
        observed.step(ticks).unwrap();
        normal.step(ticks).unwrap();
    }
    let wave = observed.take_samples();
    let volumes = observed.take_lung_trace_ml();
    assert_eq!(volumes.len(), 1000);
    assert_eq!(wave.len(), volumes.len() * 7);
    assert!(volumes.iter().all(|v| v.is_finite()));
    assert!(volumes.iter().copied().reduce(f32::min).unwrap() > 0.0);
    assert!(volumes.iter().copied().reduce(f32::max).unwrap() > 500.0);
    assert_eq!(normal.take_samples(), wave);
    assert_eq!(normal.state_hash(), observed.state_hash());
    assert!(normal.take_lung_trace_ml().is_empty());
    observed.step(100).unwrap();
    assert!(observed.take_lung_trace_ml().is_empty());
}
