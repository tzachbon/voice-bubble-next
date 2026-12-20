param([string]$Folder,[string]$Layout)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName PresentationFramework,System.Speech
$voice=New-Object System.Speech.Synthesis.SpeechSynthesizer
$voice.SetOutputToWaveFile("$Folder\request.wav")
$voice.Speak('Look at the conversation and tell me what changed.')
if($Layout -in 'steer','combined'){
  $voice.SpeakSsml('<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="en-US"><break time="5300ms"/>Actually, read the other discussion instead.</speak>')
}
if($Layout -in 'overlap','combined'){
  # Leave room for the initial transcription. The observer still rejects a
  # question that starts before selection or an answer heard after it settles.
  $gap=if($Layout -eq 'overlap'){5500}else{3800}
  $voice.SpeakSsml(('<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="en-US"><break time="{0}ms"/>What is the capital of France?</speak>' -f $gap))
}
$voice.Dispose()
$window=New-Object Windows.Window
$window.Title=[guid]::NewGuid().ToString()
$window.ShowInTaskbar=$false
$window.ShowActivated=$false
$window.Left=-12000
$window.Top=-12000
$window.Width=640
$window.Height=360
$panel=New-Object Windows.Controls.StackPanel
$window.Content=$panel
$nav=New-Object Windows.Controls.TabControl
[Windows.Automation.AutomationProperties]::SetName($nav,'Navigation')
$panel.Children.Add($nav) | Out-Null
$body=New-Object Windows.Controls.TextBlock
if($Layout -ne 'nested'){$panel.Children.Add($body) | Out-Null}
$items=@('Settings','Conversation','Other discussion')
$facts=@('Appearance and notifications','Alex moved the launch to Thursday. The budget is now forty dollars.','Mira moved the review to Sunday. The meeting starts at noon.')
foreach($label in $items){
  $item=New-Object Windows.Controls.TabItem;$item.Header=$label
  if($Layout -eq 'nested'){$item.Content=New-Object Windows.Controls.TextBlock}
  $item.Name="item"+[guid]::NewGuid().ToString('N')
  $nav.Items.Add($item) | Out-Null
}
$nav.Add_SelectionChanged({
  $started=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  if($Layout -eq 'mute' -and $nav.SelectedIndex -eq 1){Start-Sleep -Seconds 3}
  if($Layout -eq 'steer' -and $nav.SelectedIndex -eq 1){Start-Sleep -Seconds 11}
  if($Layout -eq 'overlap' -and $nav.SelectedIndex -eq 1){Start-Sleep -Seconds 13}
  if($Layout -eq 'combined' -and $nav.SelectedIndex -eq 1){Start-Sleep -Seconds 19}
  if($Layout -eq 'nested'){$body=$nav.SelectedItem.Content}
  $body.Text=$facts[$nav.SelectedIndex]
  if($Layout -eq 'lost' -and $nav.SelectedIndex -gt 0){$window.Dispatcher.BeginInvoke([action]{$window.Hide()}) | Out-Null}
  [Console]::WriteLine((@{index=$nav.SelectedIndex;started=$started;body=$body.Text;at=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()} | ConvertTo-Json -Compress))
})
$nav.SelectedIndex=0
$window.Add_ContentRendered({
  [Console]::WriteLine((@{handle=(New-Object Windows.Interop.WindowInteropHelper $window).Handle.ToInt64();pid=$PID} | ConvertTo-Json -Compress))
})
$window.Show()
[Windows.Threading.Dispatcher]::Run()
