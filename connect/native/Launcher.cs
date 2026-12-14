using System;
using System.Windows.Forms;
class Launcher {
  [STAThread] static int Main(string[] args){
    if(args.Length!=0)return 64;
    try{
      using(var instance=new Instance("PinHive.Connect.Native")){
        if(!instance.Acquire())return 0;
        Application.EnableVisualStyles();
        using(var window=new LocalWindow()){
          instance.Listen(window);Application.Run(window);
        }
      }
      return Environment.ExitCode;
    }catch{
      MessageBox.Show("PinHive Connect could not start safely. Check for an existing window before trying again.","PinHive Connect",MessageBoxButtons.OK,MessageBoxIcon.Warning);
      return 1;
    }
  }
}
