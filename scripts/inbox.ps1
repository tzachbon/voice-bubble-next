param([string]$Folder)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms,System.Speech
$voice=New-Object System.Speech.Synthesis.SpeechSynthesizer
$voice.SetOutputToWaveFile("$Folder\request.wav")
$voice.Speak('Look at the conversation and tell me what changed.')
$voice.Dispose()
Add-Type 'using System; using System.Runtime.InteropServices; public class BackgroundForm : System.Windows.Forms.Form {protected override bool ShowWithoutActivation {get{return true;}}}' -ReferencedAssemblies System.Windows.Forms -WarningAction SilentlyContinue
$form=New-Object BackgroundForm
$form.Text=[guid]::NewGuid().ToString()
$form.ShowInTaskbar=$false
$form.StartPosition='Manual'
$form.Location=New-Object Drawing.Point(-9000,-9000)
$form.ClientSize=New-Object Drawing.Size(540,240)
$nav=New-Object Windows.Forms.ListBox
$nav.Dock='Left'
$nav.Width=160
$nav.AccessibleName='Navigation'
$nav.Name=[guid]::NewGuid().ToString()
$nav.Items.AddRange(@('Preferences','Team conversation','Other thread'))
$body=New-Object Windows.Forms.Label
$body.Dock='Fill'
$form.Controls.Add($body)
$form.Controls.Add($nav)
$poll=New-Object Windows.Forms.Timer
$poll.Interval=25
$script:shown=-1
$poll.Add_Tick({
  if($script:shown -eq $nav.SelectedIndex){return}
  $script:shown=$nav.SelectedIndex
  $body.Text=@('Display and sound options','Mira moved the review to Sunday. The meeting starts at noon.','The launch was postponed until next week.')[$nav.SelectedIndex]
  [Console]::WriteLine((@{index=$nav.SelectedIndex;body=$body.Text;at=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()} | ConvertTo-Json -Compress))
})
$nav.SelectedIndex=0
$poll.Start()
$form.Add_Shown({
  $body.Text="Display and sound options"
  $script:shown=0
  [Console]::WriteLine((@{index=$nav.SelectedIndex;body=$body.Text;at=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()} | ConvertTo-Json -Compress))
  [Console]::WriteLine((@{handle=$form.Handle.ToInt64();pid=$PID} | ConvertTo-Json -Compress))
})
[Windows.Forms.Application]::Run($form)
